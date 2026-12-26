import { departmentSchema, type Department } from '@one-inbox/shared';
import { desc, eq, ilike, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { dealers, drafts, installments, messages, owners, plots } from '../db/schema';

export function normalizePlotLabel(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '-');
}

export function normalizePhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('92') && digits.length === 12) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export const lookupPlotInputSchema = z.object({
  label: z.string().trim().min(1).describe('Plot label such as A-118 or B-117'),
});

export const findOwnerInputSchema = z.object({
  name: z.string().trim().optional().describe('Owner name to search'),
  phone: z.string().trim().optional().describe('Owner phone number to search'),
});

export const findDealerInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .describe('Dealer agency name or contact person name'),
});

export const getDuesInputSchema = z.object({
  label: z.string().trim().min(1).describe('Plot label such as B-117'),
});

export const findDuplicatesInputSchema = z.object({
  phone: z.string().trim().optional().describe('Phone number to check'),
  plot: z.string().trim().optional().describe('Plot label to check'),
  referenceNo: z
    .string()
    .trim()
    .optional()
    .describe('Deposit slip / receipt / bank reference number to check'),
  department: departmentSchema
    .optional()
    .describe('Optional department filter'),
});

export async function lookupPlot(
  input: z.infer<typeof lookupPlotInputSchema>,
) {
  const label = normalizePlotLabel(input.label);
  const [plot] = await db
    .select()
    .from(plots)
    .where(ilike(plots.label, label))
    .limit(1);

  if (!plot) {
    return { found: false as const, label };
  }

  const plotOwners = await db
    .select({
      id: owners.id,
      name: owners.name,
      phone: owners.phone,
    })
    .from(owners)
    .where(eq(owners.plot_id, plot.id));

  return {
    found: true as const,
    plot,
    owners: plotOwners,
  };
}

export async function findOwner(input: z.infer<typeof findOwnerInputSchema>) {
  const name = input.name?.trim() || '';
  const phoneDigits = input.phone ? normalizePhoneDigits(input.phone) : '';

  if (!name && !phoneDigits) {
    return { matches: [], note: 'Provide name or phone' };
  }

  const rows = await db
    .select({
      id: owners.id,
      name: owners.name,
      phone: owners.phone,
      plot_id: owners.plot_id,
      plot_label: plots.label,
      plot_status: plots.status,
      size_marla: plots.size_marla,
    })
    .from(owners)
    .innerJoin(plots, eq(owners.plot_id, plots.id))
    .where(name ? ilike(owners.name, `%${name}%`) : undefined);

  const matches = rows.filter((row) => {
    const nameMatch = name
      ? row.name.toLowerCase().includes(name.toLowerCase())
      : true;
    const phoneMatch = phoneDigits
      ? normalizePhoneDigits(row.phone).includes(phoneDigits)
      : true;
    return nameMatch && phoneMatch;
  });

  return { matches };
}

export async function findDealer(input: z.infer<typeof findDealerInputSchema>) {
  const query = input.name.trim();
  const matches = await db
    .select({
      id: dealers.id,
      agency: dealers.agency,
      contact_person: dealers.contact_person,
      phone: dealers.phone,
    })
    .from(dealers)
    .where(
      or(
        ilike(dealers.agency, `%${query}%`),
        ilike(dealers.contact_person, `%${query}%`),
      ),
    );

  return { matches };
}

export async function getDues(input: z.infer<typeof getDuesInputSchema>) {
  const label = normalizePlotLabel(input.label);
  const [plot] = await db
    .select()
    .from(plots)
    .where(ilike(plots.label, label))
    .limit(1);

  if (!plot) {
    return { found: false as const, label };
  }

  const rows = await db
    .select()
    .from(installments)
    .where(eq(installments.plot_id, plot.id))
    .orderBy(installments.due_date);

  const todayIso = new Date().toISOString().slice(0, 10);
  const overdue = rows.filter(
    (item) => item.paid_date === null && item.due_date < todayIso,
  );
  const unpaid = rows.filter((item) => item.paid_date === null);
  const paid = rows.filter((item) => item.paid_date !== null);

  const overdueAmountPkr = overdue.reduce((sum, i) => sum + i.amount_pkr, 0);
  const unpaidLateFeePkr = unpaid.reduce((sum, i) => sum + i.late_fee_pkr, 0);
  const totalUnpaidPkr =
    unpaid.reduce((sum, i) => sum + i.amount_pkr, 0) + unpaidLateFeePkr;

  return {
    found: true as const,
    plot_label: plot.label,
    total_installments: rows.length,
    paid_count: paid.length,
    unpaid_count: unpaid.length,
    overdue_count: overdue.length,
    overdue_amount_pkr: overdueAmountPkr,
    unpaid_late_fee_pkr: unpaidLateFeePkr,
    total_unpaid_pkr: totalUnpaidPkr,
    installments: rows,
  };
}

export async function findDuplicates(
  input: z.infer<typeof findDuplicatesInputSchema>,
) {
  const phoneDigits = input.phone ? normalizePhoneDigits(input.phone) : '';
  const plotLabel = input.plot ? normalizePlotLabel(input.plot) : '';
  const referenceNo = input.referenceNo
    ? input.referenceNo.trim().toLowerCase()
    : '';
  const department: Department | undefined = input.department;

  if (!phoneDigits && !plotLabel && !referenceNo) {
    return { duplicates: [] };
  }

  const recentDrafts = await db
    .select({
      draft_id: drafts.id,
      message_id: drafts.message_id,
      department: drafts.department,
      status: drafts.status,
      fields: drafts.fields,
      created_at: drafts.created_at,
      sender: messages.sender,
    })
    .from(drafts)
    .innerJoin(messages, eq(drafts.message_id, messages.id))
    .where(department ? eq(drafts.department, department) : undefined)
    .orderBy(desc(drafts.created_at))
    .limit(100);

  const duplicates = recentDrafts
    .filter((row) => {
      const fields = row.fields as Record<string, unknown>;
      const draftPlot =
        typeof fields.plot === 'string'
          ? normalizePlotLabel(fields.plot)
          : '';
      const draftPhone =
        typeof fields.phone === 'string'
          ? normalizePhoneDigits(fields.phone)
          : '';
      const senderPhone = normalizePhoneDigits(row.sender);
      const details =
        fields.details &&
        typeof fields.details === 'object' &&
        !Array.isArray(fields.details)
          ? (fields.details as Record<string, unknown>)
          : {};
      const draftRef = [
        details.referenceNo,
        details.reference_no,
        details.reference_number,
        details.slip_number,
        details.receipt_no,
      ]
        .find((v) => typeof v === 'string' && v.trim().length > 0)
        ?.toString()
        .trim()
        .toLowerCase();

      const plotMatch = plotLabel ? draftPlot === plotLabel : false;
      const phoneMatch = phoneDigits
        ? draftPhone === phoneDigits || senderPhone === phoneDigits
        : false;
      const refMatch = referenceNo ? draftRef === referenceNo : false;

      return plotMatch || phoneMatch || refMatch;
    })
    .slice(0, 10)
    .map((row) => {
      const fields = row.fields as Record<string, unknown>;
      const details =
        fields.details &&
        typeof fields.details === 'object' &&
        !Array.isArray(fields.details)
          ? (fields.details as Record<string, unknown>)
          : {};
      const draftRef =
        [
          details.referenceNo,
          details.reference_no,
          details.reference_number,
          details.slip_number,
          details.receipt_no,
        ].find((v) => typeof v === 'string' && v.trim().length > 0) ?? null;
      return {
        draft_id: row.draft_id,
        message_id: row.message_id,
        department: row.department,
        status: row.status,
        plot: typeof fields.plot === 'string' ? fields.plot : null,
        phone: typeof fields.phone === 'string' ? fields.phone : null,
        referenceNo: typeof draftRef === 'string' ? draftRef : null,
        summary: typeof fields.summary === 'string' ? fields.summary : '',
        created_at: row.created_at.toISOString(),
      };
    });

  return { duplicates };
}

export interface ReadOnlyToolDef<TInput extends z.ZodTypeAny, TOutput> {
  name: string;
  description: string;
  inputSchema: TInput;
  execute: (input: z.infer<TInput>) => Promise<TOutput>;
}

export const READ_ONLY_TOOLS = {
  lookup_plot: {
    name: 'lookup_plot',
    description:
      'Look up a plot by its label (e.g. A-118) to check existence, size in marla, status, price in PKR, and current owners.',
    inputSchema: lookupPlotInputSchema,
    execute: lookupPlot,
  },
  find_owner: {
    name: 'find_owner',
    description:
      'Find plot owners by name or phone number and return their linked plots.',
    inputSchema: findOwnerInputSchema,
    execute: findOwner,
  },
  find_dealer: {
    name: 'find_dealer',
    description:
      'Find registered property dealers by agency name or contact person name.',
    inputSchema: findDealerInputSchema,
    execute: findDealer,
  },
  get_dues: {
    name: 'get_dues',
    description:
      'Get installment payment history, paid count, overdue count, and late fees for a plot label.',
    inputSchema: getDuesInputSchema,
    execute: getDues,
  },
  find_duplicates: {
    name: 'find_duplicates',
    description:
      'Check recent drafts for duplicate requests matching a phone number, plot label, or referenceNo, optionally filtered by department.',
    inputSchema: findDuplicatesInputSchema,
    execute: findDuplicates,
  },
} as const;
