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
