import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser, CreateInboxMessage } from '@one-inbox/shared';
import { desc, eq } from 'drizzle-orm';
import { AgentService } from '../agent/agent.service';
import { db } from '../db';
import { drafts, messages } from '../db/schema';

@Injectable()
export class InboxService {
  constructor(@Inject(AgentService) private readonly agentService: AgentService) {}

  async createMessageAndDrafts(input: CreateInboxMessage, user: AuthUser) {
    const sender = input.sender?.trim() || user.email;

    const [insertedMessage] = await db
      .insert(messages)
      .values({
        channel: input.channel,
        text: input.text,
        sender,
        status: 'processing',
      })
      .returning();

    let processed;
    try {
      processed = await this.agentService.analyzeMessage({
        channel: insertedMessage.channel,
        text: input.text,
        sender: insertedMessage.sender,
        receivedAt: insertedMessage.received_at,
      });
    } catch (err) {
      await db
        .update(messages)
        .set({ status: 'failed' })
        .where(eq(messages.id, insertedMessage.id));
      throw err;
    }

    const insertedDrafts =
      processed.length > 0
        ? await db
            .insert(drafts)
            .values(
              processed.map((item) => ({
                message_id: insertedMessage.id,
                department: item.department,
                fields: item.fields as unknown as Record<string, unknown>,
                questions: item.questions,
                flags: item.flags,
                lookups: item.lookups as unknown as Record<string, unknown>,
                status:
                  item.questions.length > 0
                    ? ('needs_answer' as const)
                    : ('pending' as const),
              })),
            )
            .returning()
        : [];

    const [updatedMessage] = await db
      .update(messages)
      .set({ status: 'processed' })
      .where(eq(messages.id, insertedMessage.id))
      .returning();

    return {
      message: {
        id: updatedMessage.id,
        channel: updatedMessage.channel,
        text: updatedMessage.text,
        sender: updatedMessage.sender,
        received_at: updatedMessage.received_at,
        status: updatedMessage.status,
      },
      drafts: insertedDrafts,
    };
  }

  async listDrafts(user: AuthUser) {
    if (user.role === 'admin') {
      return db
        .select()
        .from(drafts)
        .orderBy(desc(drafts.created_at));
    }

    if (!user.department) {
      return [];
    }

    return db
      .select()
      .from(drafts)
      .where(eq(drafts.department, user.department))
      .orderBy(desc(drafts.created_at));
  }

  async getDraftById(id: number, user: AuthUser) {
    const [row] = await db
      .select({
        draft: drafts,
        message: {
          id: messages.id,
          channel: messages.channel,
          text: messages.text,
          media_type: messages.media_type,
          transcript: messages.transcript,
          sender: messages.sender,
          received_at: messages.received_at,
          status: messages.status,
        },
      })
      .from(drafts)
      .innerJoin(messages, eq(drafts.message_id, messages.id))
      .where(eq(drafts.id, id))
      .limit(1);

    if (!row) {
      throw new NotFoundException('Draft not found');
    }

    if (user.role !== 'admin' && row.draft.department !== user.department) {
      throw new ForbiddenException('Department access denied');
    }

    return row;
  }
}
