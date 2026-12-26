import { DEPARTMENTS } from '@one-inbox/shared';
import {
  customType,
  date,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

export const departmentEnum = pgEnum('department', DEPARTMENTS);
export const userRoleEnum = pgEnum('user_role', ['staff', 'admin']);
export const plotStatusEnum = pgEnum('plot_status', [
  'available',
  'booked',
  'sold',
  'transferred',
]);
export const messageChannelEnum = pgEnum('message_channel', [
  'whatsapp',
  'sms',
  'email',
  'voice',
  'image',
]);
export const draftStatusEnum = pgEnum('draft_status', [
  'pending',
  'needs_answer',
  'approved',
  'rejected',
]);

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  password_hash: text('password_hash').notNull(),
  department: departmentEnum('department'),
  role: userRoleEnum('role').notNull(),
});

export const plots = pgTable('plots', {
  id: serial('id').primaryKey(),
  block: text('block').notNull(),
  number: text('number').notNull(),
  label: text('label').notNull().unique(),
  size_marla: integer('size_marla').notNull(),
  status: plotStatusEnum('status').notNull(),
  price_pkr: integer('price_pkr').notNull(),
});

export const owners = pgTable('owners', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  plot_id: integer('plot_id')
    .notNull()
    .references(() => plots.id),
});

export const dealers = pgTable('dealers', {
  id: serial('id').primaryKey(),
  agency: text('agency').notNull(),
  contact_person: text('contact_person').notNull(),
  phone: text('phone').notNull(),
});

export const installments = pgTable('installments', {
  id: serial('id').primaryKey(),
  plot_id: integer('plot_id')
    .notNull()
    .references(() => plots.id),
  due_date: date('due_date', { mode: 'string' }).notNull(),
  amount_pkr: integer('amount_pkr').notNull(),
  paid_date: date('paid_date', { mode: 'string' }),
  late_fee_pkr: integer('late_fee_pkr').notNull().default(0),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  channel: messageChannelEnum('channel').notNull(),
  text: text('text'),
  media: bytea('media'),
  media_type: text('media_type'),
  transcript: text('transcript'),
  sender: text('sender').notNull(),
  received_at: timestamp('received_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  status: text('status').notNull().default('received'),
  error: text('error'),
});

export const drafts = pgTable('drafts', {
  id: serial('id').primaryKey(),
  message_id: integer('message_id')
    .notNull()
    .references(() => messages.id),
  department: departmentEnum('department').notNull(),
  fields: jsonb('fields').$type<Record<string, unknown>>().notNull(),
  questions: jsonb('questions').$type<string[]>().notNull(),
  flags: jsonb('flags').$type<string[]>().notNull(),
  lookups: jsonb('lookups').$type<Record<string, unknown>>().notNull(),
  status: draftStatusEnum('status').notNull().default('pending'),
  created_at: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const records = pgTable('records', {
  id: serial('id').primaryKey(),
  draft_id: integer('draft_id')
    .notNull()
    .references(() => drafts.id),
  department: departmentEnum('department').notNull(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  approved_by: integer('approved_by')
    .notNull()
    .references(() => users.id),
  approved_at: timestamp('approved_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const audit_log = pgTable('audit_log', {
  id: serial('id').primaryKey(),
  user_id: integer('user_id').references(() => users.id),
  action: text('action').notNull(),
  entity: text('entity').notNull(),
  entity_id: integer('entity_id').notNull(),
  before: jsonb('before').$type<Record<string, unknown> | null>(),
  after: jsonb('after').$type<Record<string, unknown> | null>(),
  created_at: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});
