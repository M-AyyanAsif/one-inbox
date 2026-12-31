import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  imageExtractionSchema,
  type AnswerDraft,
  type ApproveDraft,
  type AuthUser,
  type CreateInboxMessage,
  type DraftAmount,
  type ImageExtraction,
  type PatchDraft,
  type ReassignDraft,
  type RejectDraft,
} from '@one-inbox/shared';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import { AgentService } from '../agent/agent.service';
import {
  recomputeDraftChecks,
  type CapturedToolCall,
  type StoredDraftFields,
} from '../agent/post-process';
import { db } from '../db';
import { audit_log, drafts, messages, records } from '../db/schema';
import { detectMediaTypeFromBytes, MAX_MEDIA_BYTES } from './media-type';

function assertDepartmentAccess(
  user: AuthUser,
  department: string,
): void {
  if (user.role !== 'admin' && user.department !== department) {
    throw new ForbiddenException('Department access denied');
  }
}

function assertEditableStatus(status: string): void {
  if (status !== 'pending' && status !== 'needs_answer') {
    throw new ConflictException(
      `Draft cannot be modified while status is "${status}"`,
    );
  }
}

function parseStoredFields(raw: Record<string, unknown>): StoredDraftFields {
  const amounts = Array.isArray(raw.amounts)
    ? (raw.amounts as StoredDraftFields['amounts'])
    : [];
  const dates = Array.isArray(raw.dates)
    ? (raw.dates as StoredDraftFields['dates'])
    : [];
  const details =
    raw.details && typeof raw.details === 'object' && !Array.isArray(raw.details)
      ? (raw.details as StoredDraftFields['details'])
      : {};

  return {
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    plot: typeof raw.plot === 'string' ? raw.plot : null,
    personName: typeof raw.personName === 'string' ? raw.personName : null,
    phone: typeof raw.phone === 'string' ? raw.phone : null,
    amounts,
    dates,
    dealer: typeof raw.dealer === 'string' ? raw.dealer : null,
    installmentsMentioned:
      typeof raw.installmentsMentioned === 'number'
        ? raw.installmentsMentioned
        : null,
    details,
  };
}

function extractToolCalls(lookups: Record<string, unknown>): CapturedToolCall[] {
  const rawCalls = lookups.toolCalls;
  return Array.isArray(rawCalls) ? (rawCalls as CapturedToolCall[]) : [];
}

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
      .set({
        status: insertedDrafts.length === 0 ? 'no_action' : 'processed',
      })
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

  private buildImageAnalysisText(
    caption: string | null,
    extracted: ImageExtraction,
  ): string {
    const lines = [
      caption ? `Caption: ${caption}` : null,
      `Document type: ${extracted.documentType}`,
      extracted.plotOrAccount
        ? `Plot or account: ${extracted.plotOrAccount}`
        : null,
      extracted.amount !== null ? `Amount: ${extracted.amount} PKR` : null,
      extracted.date ? `Date: ${extracted.date}` : null,
      extracted.bank ? `Bank: ${extracted.bank}` : null,
      extracted.referenceNo ? `Reference No: ${extracted.referenceNo}` : null,
      extracted.depositorName
        ? `Depositor Name: ${extracted.depositorName}`
        : null,
      extracted.text ? `Extracted image text:\n${extracted.text}` : null,
    ].filter(Boolean);

    return lines.join('\n');
  }

  private async runMediaPipeline(
    messageRow: typeof messages.$inferSelect,
    mediaBuffer: Buffer,
    mimeType: string,
  ) {
    let transcriptText = messageRow.transcript;
    let analysisText = '';
    let imageExtraction: ImageExtraction | null = null;

    if (messageRow.channel === 'voice') {
      if (!transcriptText) {
        transcriptText = await this.agentService.transcribeAudio(
          mediaBuffer,
          mimeType,
        );
        await db
          .update(messages)
          .set({ transcript: transcriptText })
          .where(eq(messages.id, messageRow.id));
      }
      analysisText = messageRow.text
        ? `${messageRow.text}\n\nTranscript:\n${transcriptText}`
        : transcriptText;
    } else if (messageRow.channel === 'image') {
      if (transcriptText) {
        try {
          imageExtraction = imageExtractionSchema.parse(
            JSON.parse(transcriptText),
          );
        } catch {
          imageExtraction = null;
        }
      }
      if (!imageExtraction) {
        imageExtraction = await this.agentService.extractImage(
          mediaBuffer,
          mimeType,
        );
        transcriptText = JSON.stringify(imageExtraction);
        await db
          .update(messages)
          .set({ transcript: transcriptText })
          .where(eq(messages.id, messageRow.id));
      }
      analysisText = this.buildImageAnalysisText(
        messageRow.text,
        imageExtraction,
      );
    } else {
      throw new BadRequestException(
        `Unsupported media channel: ${messageRow.channel}`,
      );
    }

    const processed = await this.agentService.analyzeMessage({
      channel: messageRow.channel,
      text: analysisText,
      sender: messageRow.sender,
      receivedAt: messageRow.received_at,
      imageDocumentType: imageExtraction?.documentType,
      referenceNo: imageExtraction?.referenceNo ?? null,
    });

    const insertedDrafts =
      processed.length > 0
        ? await db
            .insert(drafts)
            .values(
              processed.map((item) => ({
                message_id: messageRow.id,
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
      .set({
        status: insertedDrafts.length === 0 ? 'no_action' : 'processed',
        error: null,
      })
      .where(eq(messages.id, messageRow.id))
      .returning();

    return {
      message: {
        id: updatedMessage.id,
        channel: updatedMessage.channel,
        text: updatedMessage.text,
        media_type: updatedMessage.media_type,
        transcript: updatedMessage.transcript,
        sender: updatedMessage.sender,
        received_at: updatedMessage.received_at,
        status: updatedMessage.status,
      },
      drafts: insertedDrafts,
    };
  }

  async createMediaMessageAndDrafts(
    file:
      | { buffer: Buffer; mimetype: string; originalname: string; size: number }
      | undefined,
    body: { sender?: string; caption?: string },
    user: AuthUser,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('A file upload is required');
    }
    if (file.buffer.length > MAX_MEDIA_BYTES) {
      throw new BadRequestException('File exceeds maximum size of 4 MB');
    }

    const detected = detectMediaTypeFromBytes(file.buffer);
    const sender = body.sender?.trim() || user.email;
    const caption = body.caption?.trim() || null;

    const [insertedMessage] = await db
      .insert(messages)
      .values({
        channel: detected.channel,
        text: caption,
        media: file.buffer,
        media_type: detected.mimeType,
        sender,
        status: 'processing',
        error: null,
      })
      .returning();

    try {
      return await this.runMediaPipeline(
        insertedMessage,
        file.buffer,
        detected.mimeType,
      );
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Media processing failed';
      await db
        .update(messages)
        .set({ status: 'processing_failed', error: errorMessage })
        .where(eq(messages.id, insertedMessage.id));
      throw err;
    }
  }

  async retryMessage(id: number, user: AuthUser) {
    const [messageRow] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, id))
      .limit(1);

    if (!messageRow) {
      throw new NotFoundException('Message not found');
    }

    const existingDrafts = await db
      .select({ id: drafts.id, department: drafts.department })
      .from(drafts)
      .where(eq(drafts.message_id, id));

    if (user.role !== 'admin' && existingDrafts.length > 0) {
      const hasAccess = existingDrafts.some(
        (d) => d.department === user.department,
      );
      if (!hasAccess) {
        throw new ForbiddenException('Department access denied');
      }
    }

    if (
      existingDrafts.length > 0 ||
      messageRow.status === 'processed' ||
      messageRow.status === 'no_action'
    ) {
      throw new ConflictException('Message has already been processed');
    }

    if (
      messageRow.status !== 'processing_failed' &&
      messageRow.status !== 'failed'
    ) {
      throw new ConflictException(
        `Message cannot be retried while status is "${messageRow.status}"`,
      );
    }

    await db
      .update(messages)
      .set({ status: 'processing', error: null })
      .where(eq(messages.id, id));

    try {
      if (messageRow.channel === 'voice' || messageRow.channel === 'image') {
        if (!messageRow.media || !messageRow.media_type) {
          throw new BadRequestException('Message has no stored media to retry');
        }
        return await this.runMediaPipeline(
          messageRow,
          messageRow.media,
          messageRow.media_type,
        );
      }

      const processed = await this.agentService.analyzeMessage({
        channel: messageRow.channel,
        text: messageRow.text ?? '',
        sender: messageRow.sender,
        receivedAt: messageRow.received_at,
      });

      const insertedDrafts =
        processed.length > 0
          ? await db
              .insert(drafts)
              .values(
                processed.map((item) => ({
                  message_id: messageRow.id,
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
        .set({
          status: insertedDrafts.length === 0 ? 'no_action' : 'processed',
          error: null,
        })
        .where(eq(messages.id, messageRow.id))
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
    } catch (err) {
      const errorMessage =
        err instanceof Error ? err.message : 'Retry processing failed';
      await db
        .update(messages)
        .set({ status: 'processing_failed', error: errorMessage })
        .where(eq(messages.id, id));
      throw err;
    }
  }

  async getMessageMedia(
    id: number,
    user: AuthUser,
  ): Promise<{ buffer: Buffer; mimeType: string }> {
    const [messageRow] = await db
      .select({
        id: messages.id,
        media: messages.media,
        media_type: messages.media_type,
      })
      .from(messages)
      .where(eq(messages.id, id))
      .limit(1);

    if (!messageRow) {
      throw new NotFoundException('Message not found');
    }

    if (user.role !== 'admin') {
      const messageDrafts = await db
        .select({ department: drafts.department })
        .from(drafts)
        .where(eq(drafts.message_id, id));

      const hasDepartmentAccess =
        Boolean(user.department) &&
        messageDrafts.some((d) => d.department === user.department);
      if (!hasDepartmentAccess) {
        throw new ForbiddenException('Department access denied');
      }
    }

    if (!messageRow.media || !messageRow.media_type) {
      throw new NotFoundException('Message has no attached media');
    }

    return {
      buffer: messageRow.media,
      mimeType: messageRow.media_type,
    };
  }

  async listMessages(user: AuthUser) {
    if (user.role !== 'admin' && !user.department) {
      return [];
    }

    const draftRows = await db
      .select({
        id: drafts.id,
        message_id: drafts.message_id,
        department: drafts.department,
        status: drafts.status,
      })
      .from(drafts)
      .where(
        user.role === 'admin'
          ? undefined
          : eq(drafts.department, user.department!),
      );

    const messageIds = Array.from(new Set(draftRows.map((d) => d.message_id)));
    const messageWhere =
      user.role === 'admin'
        ? undefined
        : messageIds.length > 0
          ? or(
              inArray(messages.id, messageIds),
              inArray(messages.status, ['processing_failed', 'failed', 'no_action']),
            )
          : inArray(messages.status, ['processing_failed', 'failed', 'no_action']);

    const messageRows = await db
      .select({
        id: messages.id,
        channel: messages.channel,
        text: messages.text,
        transcript: messages.transcript,
        received_at: messages.received_at,
        status: messages.status,
        error: messages.error,
      })
      .from(messages)
      .where(messageWhere)
      .orderBy(desc(messages.received_at));

    const draftsByMessage = new Map<
      number,
      Array<{ id: number; department: string; status: string }>
    >();
    for (const d of draftRows) {
      const list = draftsByMessage.get(d.message_id) ?? [];
      list.push({ id: d.id, department: d.department, status: d.status });
      draftsByMessage.set(d.message_id, list);
    }

    return messageRows.map((m) => {
      let rawText = m.text ?? '';
      if (!rawText && m.transcript) {
        if (m.channel === 'image') {
          try {
            const parsed = JSON.parse(m.transcript) as {
              documentType?: string;
              plotOrAccount?: string | null;
              amount?: number | null;
              text?: string | null;
            };
            const parts = [
              parsed.documentType ? `[${parsed.documentType}]` : null,
              parsed.plotOrAccount ?? null,
              typeof parsed.amount === 'number'
                ? `${parsed.amount.toLocaleString('en-US')} PKR`
                : null,
              parsed.text ?? null,
            ].filter(Boolean);
            rawText = parts.join(' · ');
          } catch {
            rawText = m.transcript;
          }
        } else {
          rawText = m.transcript;
        }
      }
      const shortText =
        rawText.length > 120 ? `${rawText.slice(0, 120)}...` : rawText;
      return {
        id: m.id,
        channel: m.channel,
        short_text: shortText,
        received_at: m.received_at,
        status: m.status,
        error: m.error,
        drafts: draftsByMessage.get(m.id) ?? [],
      };
    });
  }

  async listDrafts(user: AuthUser) {
    if (user.role === 'admin') {
      return db.select().from(drafts).orderBy(desc(drafts.created_at));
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

    assertDepartmentAccess(user, row.draft.department);

    const siblingDrafts = await db
      .select({
        id: drafts.id,
        department: drafts.department,
        status: drafts.status,
      })
      .from(drafts)
      .where(
        and(
          eq(drafts.message_id, row.draft.message_id),
          ne(drafts.id, row.draft.id),
        ),
      );

    const [approvedRecord] = await db
      .select({ id: records.id })
      .from(records)
      .where(eq(records.draft_id, row.draft.id))
      .limit(1);

    const lookupsObj =
      row.draft.lookups && typeof row.draft.lookups === 'object'
        ? (row.draft.lookups as Record<string, unknown>)
        : {};
    const resolvedQuestions = Array.isArray(lookupsObj.resolvedQuestions)
      ? (lookupsObj.resolvedQuestions as Array<{
          question: string;
          answer: string;
        }>)
      : [];

    return {
      ...row,
      other_drafts: siblingDrafts,
      resolved_questions: resolvedQuestions,
      record_id: approvedRecord?.id ?? null,
    };
  }

  async patchDraft(id: number, body: PatchDraft, user: AuthUser) {
    const { draft, message } = await this.getDraftById(id, user);
    assertEditableStatus(draft.status);

    const existingFields = parseStoredFields(draft.fields);
    const patch = body.fields;

    const mergedDetails =
      patch.details !== undefined ? patch.details : existingFields.details;

    const amountsForCheck: DraftAmount[] = (
      patch.amounts ?? existingFields.amounts
    ).map((a) => ({
      label: a.label,
      value: a.value,
      unit: a.unit,
    }));

    const recomputed = await recomputeDraftChecks({
      department: draft.department,
      fields: {
        summary: patch.summary ?? existingFields.summary,
        plot: patch.plot !== undefined ? patch.plot : existingFields.plot,
        personName:
          patch.personName !== undefined
            ? patch.personName
            : existingFields.personName,
        phone: patch.phone !== undefined ? patch.phone : existingFields.phone,
        amounts: amountsForCheck,
        dates: patch.dates ?? existingFields.dates,
        dealer:
          patch.dealer !== undefined ? patch.dealer : existingFields.dealer,
        details: mergedDetails,
      },
      existingQuestions: draft.questions,
      existingFlags: draft.flags,
      existingToolCalls: extractToolCalls(draft.lookups),
      messageText: message.text ?? '',
      receivedAt: message.received_at,
      preservePersonName: true,
      recomputeQuestionsFromScratch: true,
    });

    const newStatus =
      recomputed.questions.length > 0 ? 'needs_answer' : 'pending';

    const existingLookups =
      draft.lookups && typeof draft.lookups === 'object'
        ? (draft.lookups as Record<string, unknown>)
        : {};
    const existingResolved = Array.isArray(existingLookups.resolvedQuestions)
      ? (existingLookups.resolvedQuestions as Array<{
          question: string;
          answer: string;
        }>)
      : [];
    const updatedLookups = {
      ...existingLookups,
      ...recomputed.lookups,
      ...(existingResolved.length > 0
        ? { resolvedQuestions: existingResolved }
        : {}),
    };

    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(drafts)
        .set({
          fields: recomputed.fields as unknown as Record<string, unknown>,
          questions: recomputed.questions,
          flags: recomputed.flags,
          lookups: updatedLookups as unknown as Record<string, unknown>,
          status: newStatus,
        })
        .where(eq(drafts.id, id))
        .returning();

      await tx.insert(audit_log).values({
        user_id: user.id,
        action: 'draft.edit',
        entity: 'drafts',
        entity_id: id,
        before: draft as unknown as Record<string, unknown>,
        after: updated as unknown as Record<string, unknown>,
      });

      return updated;
    });
  }

  async answerDraft(id: number, body: AnswerDraft, user: AuthUser) {
    const { draft, message } = await this.getDraftById(id, user);
    assertEditableStatus(draft.status);

    const processed = await this.agentService.analyzeMessage({
      channel: message.channel,
      text: message.text ?? '',
      sender: message.sender,
      receivedAt: message.received_at,
      answers: body.answers,
      targetDepartment: draft.department,
    });

    const matched =
      processed.find((item) => item.department === draft.department) ??
      processed[0];

    if (!matched) {
      throw new ConflictException('Agent returned no draft update for answers');
    }

    const previousLookups =
      draft.lookups && typeof draft.lookups === 'object'
        ? (draft.lookups as Record<string, unknown>)
        : {};
    const previousResolved = Array.isArray(previousLookups.resolvedQuestions)
      ? (previousLookups.resolvedQuestions as Array<{
          question: string;
          answer: string;
        }>)
      : [];
    const resolvedQuestions = [
      ...previousResolved.filter(
        (prev) =>
          !body.answers.some(
            (ans) =>
              ans.question.trim().toLowerCase() ===
              prev.question.trim().toLowerCase(),
          ),
      ),
      ...body.answers.map((ans) => ({
        question: ans.question.trim(),
        answer: ans.answer.trim(),
      })),
    ];

    const mergedLookups = {
      ...matched.lookups,
      resolvedQuestions,
    };

    const newStatus =
      matched.questions.length > 0 ? 'needs_answer' : 'pending';

    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(drafts)
        .set({
          fields: matched.fields as unknown as Record<string, unknown>,
          questions: matched.questions,
          flags: matched.flags,
          lookups: mergedLookups as unknown as Record<string, unknown>,
          status: newStatus,
        })
        .where(eq(drafts.id, id))
        .returning();

      await tx.insert(audit_log).values({
        user_id: user.id,
        action: 'draft.answer',
        entity: 'drafts',
        entity_id: id,
        before: draft as unknown as Record<string, unknown>,
        after: {
          draft: updated,
          answers: body.answers,
        },
      });

      return updated;
    });
  }

  async approveDraft(id: number, body: ApproveDraft, user: AuthUser) {
    return db.transaction(async (tx) => {
      const [draft] = await tx
        .select()
        .from(drafts)
        .where(eq(drafts.id, id))
        .for('update');

      if (!draft) {
        throw new NotFoundException('Draft not found');
      }

      assertDepartmentAccess(user, draft.department);
      assertEditableStatus(draft.status);

      const hasOpenQuestions = draft.questions.length > 0;
      const canForceApprove = body.force === true && Boolean(body.note);

      if (hasOpenQuestions && !canForceApprove) {
        throw new ConflictException({
          statusCode: 409,
          message:
            body.force === true && !body.note
              ? 'Draft has open questions; a note is required when force=true'
              : 'Draft has open questions',
          questions: draft.questions,
        });
      }

      const recordData: Record<string, unknown> = {
        ...draft.fields,
      };
      if (body.note) {
        recordData.approval_note = body.note;
      }
      if (body.force) {
        recordData.forced_approval = true;
      }

      const [insertedRecord] = await tx
        .insert(records)
        .values({
          draft_id: draft.id,
          department: draft.department,
          data: recordData,
          approved_by: user.id,
        })
        .returning();

      const [updatedDraft] = await tx
        .update(drafts)
        .set({ status: 'approved' })
        .where(eq(drafts.id, draft.id))
        .returning();

      await tx.insert(audit_log).values({
        user_id: user.id,
        action: 'draft.approve',
        entity: 'drafts',
        entity_id: draft.id,
        before: draft as unknown as Record<string, unknown>,
        after: {
          draft: updatedDraft,
          record: insertedRecord,
          note: body.note ?? null,
          force: body.force ?? false,
        },
      });

      return {
        draft: updatedDraft,
        record: insertedRecord,
      };
    });
  }

  async rejectDraft(id: number, body: RejectDraft, user: AuthUser) {
    return db.transaction(async (tx) => {
      const [draft] = await tx
        .select()
        .from(drafts)
        .where(eq(drafts.id, id))
        .for('update');

      if (!draft) {
        throw new NotFoundException('Draft not found');
      }

      assertDepartmentAccess(user, draft.department);
      assertEditableStatus(draft.status);

      const [updatedDraft] = await tx
        .update(drafts)
        .set({ status: 'rejected' })
        .where(eq(drafts.id, draft.id))
        .returning();

      await tx.insert(audit_log).values({
        user_id: user.id,
        action: 'draft.reject',
        entity: 'drafts',
        entity_id: draft.id,
        before: draft as unknown as Record<string, unknown>,
        after: {
          draft: updatedDraft,
          reason: body.reason,
        },
      });

      return updatedDraft;
    });
  }

  async reassignDraft(id: number, body: ReassignDraft, user: AuthUser) {
    const { draft, message } = await this.getDraftById(id, user);
    assertEditableStatus(draft.status);

    const existingFields = parseStoredFields(draft.fields);
    const recomputed = await recomputeDraftChecks({
      department: body.department,
      fields: {
        summary: existingFields.summary,
        plot: existingFields.plot,
        personName: existingFields.personName,
        phone: existingFields.phone,
        amounts: existingFields.amounts.map((a) => ({
          label: a.label,
          value: a.value,
          unit: a.unit,
        })),
        dates: existingFields.dates,
        dealer: existingFields.dealer,
        details: existingFields.details,
      },
      existingQuestions: draft.questions,
      existingFlags: draft.flags,
      existingToolCalls: extractToolCalls(draft.lookups),
      messageText: message.text ?? '',
      receivedAt: message.received_at,
      preservePersonName: Boolean(existingFields.personName),
      recomputeQuestionsFromScratch: true,
    });

    const newStatus =
      recomputed.questions.length > 0 ? 'needs_answer' : 'pending';

    const existingLookups =
      draft.lookups && typeof draft.lookups === 'object'
        ? (draft.lookups as Record<string, unknown>)
        : {};
    const existingResolved = Array.isArray(existingLookups.resolvedQuestions)
      ? existingLookups.resolvedQuestions
      : [];
    const updatedLookups = {
      ...existingLookups,
      ...recomputed.lookups,
      ...(existingResolved.length > 0
        ? { resolvedQuestions: existingResolved }
        : {}),
    };

    return db.transaction(async (tx) => {
      const [updatedDraft] = await tx
        .update(drafts)
        .set({
          department: body.department,
          fields: recomputed.fields as unknown as Record<string, unknown>,
          questions: recomputed.questions,
          flags: recomputed.flags,
          lookups: updatedLookups as unknown as Record<string, unknown>,
          status: newStatus,
        })
        .where(eq(drafts.id, id))
        .returning();

      await tx.insert(audit_log).values({
        user_id: user.id,
        action: 'draft.reassign',
        entity: 'drafts',
        entity_id: id,
        before: draft as unknown as Record<string, unknown>,
        after: updatedDraft as unknown as Record<string, unknown>,
      });

      return updatedDraft;
    });
  }
}
