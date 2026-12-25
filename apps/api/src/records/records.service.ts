import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUser } from '@one-inbox/shared';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db';
import { records, users } from '../db/schema';

@Injectable()
export class RecordsService {
  async listRecords(user: AuthUser) {
    if (user.role !== 'admin' && !user.department) {
      return [];
    }

    return db
      .select({
        id: records.id,
        draft_id: records.draft_id,
        department: records.department,
        data: records.data,
        approved_by: records.approved_by,
        approved_by_name: users.name,
        approved_at: records.approved_at,
      })
      .from(records)
      .innerJoin(users, eq(records.approved_by, users.id))
      .where(
        user.role === 'admin'
          ? undefined
          : eq(records.department, user.department!),
      )
      .orderBy(desc(records.approved_at));
  }

  async getRecordById(id: number, user: AuthUser) {
    const [row] = await db
      .select({
        id: records.id,
        draft_id: records.draft_id,
        department: records.department,
        data: records.data,
        approved_by: records.approved_by,
        approved_by_name: users.name,
        approved_at: records.approved_at,
      })
      .from(records)
      .innerJoin(users, eq(records.approved_by, users.id))
      .where(eq(records.id, id))
      .limit(1);

    if (!row) {
      throw new NotFoundException('Record not found');
    }

    if (user.role !== 'admin' && row.department !== user.department) {
      throw new ForbiddenException('Department access denied');
    }

    return row;
  }
}
