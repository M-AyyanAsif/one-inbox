import { z } from 'zod';
import { DEPARTMENTS } from './departments';

export const departmentSchema = z.enum(DEPARTMENTS);

export const userRoleSchema = z.enum(['staff', 'admin']);
export type UserRole = z.infer<typeof userRoleSchema>;

export const plotStatusSchema = z.enum([
  'available',
  'booked',
  'sold',
  'transferred',
]);
export type PlotStatus = z.infer<typeof plotStatusSchema>;

export const messageChannelSchema = z.enum([
  'whatsapp',
  'sms',
  'email',
  'voice',
  'image',
]);
export type MessageChannel = z.infer<typeof messageChannelSchema>;

export const draftStatusSchema = z.enum([
  'pending',
  'needs_answer',
  'approved',
  'rejected',
]);
export type DraftStatus = z.infer<typeof draftStatusSchema>;

export const healthResponseSchema = z.object({
  ok: z.boolean(),
  db: z.enum(['ok', 'error']),
  error: z.string().optional(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const loginRequestSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const authUserSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  email: z.string().email(),
  department: departmentSchema.nullable(),
  role: userRoleSchema,
});
export type AuthUser = z.infer<typeof authUserSchema>;

export const amountUnitSchema = z.enum([
  'lac',
  'lakh',
  'crore',
  'thousand',
  'pkr',
]);
export type AmountUnit = z.infer<typeof amountUnitSchema>;

export const draftAmountSchema = z.object({
  label: z.string(),
  value: z.number(),
  unit: amountUnitSchema,
});
export type DraftAmount = z.infer<typeof draftAmountSchema>;

export const draftDateSchema = z.object({
  label: z.string(),
  iso: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  note: z.string(),
});
export type DraftDate = z.infer<typeof draftDateSchema>;

export const draftRequestSchema = z.object({
  department: departmentSchema,
  summary: z.string(),
  plot: z.string().nullable(),
  personName: z.string().nullable(),
  phone: z.string().nullable(),
  amounts: z.array(draftAmountSchema),
  dates: z.array(draftDateSchema),
  dealer: z.string().nullable(),
  details: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null()]),
  ),
  questions: z.array(z.string()),
  flags: z.array(z.string()),
});
export type DraftRequest = z.infer<typeof draftRequestSchema>;

export const agentOutputSchema = z.object({
  requests: z.array(draftRequestSchema),
});
export type AgentOutput = z.infer<typeof agentOutputSchema>;

export const createInboxMessageSchema = z.object({
  channel: messageChannelSchema,
  text: z.string().trim().min(1),
  sender: z.string().trim().min(1).optional(),
});
export type CreateInboxMessage = z.infer<typeof createInboxMessageSchema>;


