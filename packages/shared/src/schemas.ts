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
  installmentsMentioned: z.number().int().nonnegative().nullable().default(null),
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

export const patchDraftFieldsSchema = z
  .object({
    summary: z.string().trim().min(1),
    plot: z.string().trim().min(1).nullable(),
    personName: z.string().trim().min(1).nullable(),
    phone: z.string().trim().min(1).nullable(),
    amounts: z.array(draftAmountSchema),
    dates: z.array(
      z.object({
        label: z.string(),
        iso: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
        note: z.string(),
      }),
    ),
    dealer: z.string().trim().min(1).nullable(),
    installmentsMentioned: z.number().int().nonnegative().nullable(),
    details: z.record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()]),
    ),
  })
  .partial()
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'At least one field must be provided',
  });

export const patchDraftSchema = z.object({
  fields: patchDraftFieldsSchema,
});
export type PatchDraft = z.infer<typeof patchDraftSchema>;

export const answerDraftSchema = z.object({
  answers: z
    .array(
      z.object({
        question: z.string().trim().min(1),
        answer: z.string().trim().min(1),
      }),
    )
    .min(1),
});
export type AnswerDraft = z.infer<typeof answerDraftSchema>;

export const approveDraftSchema = z.object({
  note: z.string().trim().min(1).optional(),
  force: z.boolean().optional(),
});
export type ApproveDraft = z.infer<typeof approveDraftSchema>;

export const rejectDraftSchema = z.object({
  reason: z.string().trim().min(1),
});
export type RejectDraft = z.infer<typeof rejectDraftSchema>;

export const reassignDraftSchema = z.object({
  department: departmentSchema,
});
export type ReassignDraft = z.infer<typeof reassignDraftSchema>;

export const imageDocumentTypeSchema = z.enum([
  'deposit_slip',
  'receipt',
  'bank_sms',
  'other',
]);
export type ImageDocumentType = z.infer<typeof imageDocumentTypeSchema>;

export const imageExtractionSchema = z.object({
  documentType: imageDocumentTypeSchema,
  text: z.string().nullable(),
  amount: z.number().nullable(),
  date: z.string().nullable(),
  bank: z.string().nullable(),
  referenceNo: z.string().nullable(),
  plotOrAccount: z.string().nullable(),
  depositorName: z.string().nullable(),
});
export type ImageExtraction = z.infer<typeof imageExtractionSchema>;



