import {
  departmentSchema,
  draftRequestSchema,
  type AmountUnit,
  type DraftAmount,
  type DraftRequest,
} from '@one-inbox/shared';
import { getDues, lookupPlot, normalizePlotLabel } from '../tools';

const UNIT_MULTIPLIERS: Record<AmountUnit, number> = {
  lac: 100_000,
  lakh: 100_000,
  crore: 10_000_000,
  thousand: 1_000,
  pkr: 1,
};

export interface NormalizedAmount extends DraftAmount {
  amount_pkr: number;
}

export interface RawLlmDraftRequest {
  department: string;
  summary: string;
  plot: string | null;
  personName: string | null;
  phone: string | null;
  amounts: DraftAmount[];
  dates: Array<{ label: string; iso: string | null; note: string }>;
  dealer: string | null;
  detailsList: Array<{ key: string; value: string }>;
  questions: string[];
  flags: string[];
}

export interface CapturedToolCall {
  tool: string;
  input: unknown;
  output: unknown;
}

export interface ProcessedDraft {
  department: DraftRequest['department'];
  fields: Omit<DraftRequest, 'amounts' | 'questions' | 'flags' | 'department'> & {
    amounts: NormalizedAmount[];
  };
  questions: string[];
  flags: string[];
  lookups: {
    toolCalls: CapturedToolCall[];
    verified: {
      plot: Awaited<ReturnType<typeof lookupPlot>> | null;
      dues: Awaited<ReturnType<typeof getDues>> | null;
    };
  };
}

export function convertAmountToPkr(amount: DraftAmount): NormalizedAmount {
  const multiplier = UNIT_MULTIPLIERS[amount.unit];
  return {
    ...amount,
    amount_pkr: Math.round(amount.value * multiplier),
  };
}

export function normalizePakistaniPhone(raw: string): {
  valid: boolean;
  normalized: string;
} {
  const digits = raw.replace(/\D/g, '');
  let local = digits;
  if (digits.startsWith('0092') && digits.length === 14) {
    local = `0${digits.slice(4)}`;
  } else if (digits.startsWith('92') && digits.length === 12) {
    local = `0${digits.slice(2)}`;
  }

  if (/^03\d{9}$/.test(local)) {
    return {
      valid: true,
      normalized: `${local.slice(0, 4)}-${local.slice(4)}`,
    };
  }

  return { valid: false, normalized: raw.trim() };
}

function extractClaimedMarla(
  summary: string,
  details: Record<string, string>,
): number | null {
  for (const key of ['size_marla', 'size', 'marla', 'plot_size']) {
    const val = details[key];
    if (val) {
      const m = val.match(/(\d+(?:\.\d+)?)/);
      if (m) return Number(m[1]);
    }
  }
  const combined = `${summary} ${Object.values(details).join(' ')}`;
  const match = combined.match(/\b(\d+)\s*marla\b/i);
  return match ? Number(match[1]) : null;
}

function extractClaimedDueInstallments(
  summary: string,
  details: Record<string, string>,
): number | null {
  for (const key of [
    'due_installments',
    'overdue_installments',
    'installments_due',
    'claimed_due_installments',
  ]) {
    const val = details[key];
    if (val) {
      const m = val.match(/\b(\d+)\b/);
      if (m) return Number(m[1]);
    }
  }
  const combined = `${summary} ${Object.values(details).join(' ')}`;
  const match = combined.match(
    /\b(\d+)\s*(?:overdue|due|unpaid)\s*installments?\b/i,
  );
  return match ? Number(match[1]) : null;
}

function ownerNameMatches(
  personName: string,
  ownersList: Array<{ name: string }>,
): boolean {
  const candidate = personName.trim().toLowerCase();
  if (!candidate) return false;
  return ownersList.some((owner) => {
    const registered = owner.name.trim().toLowerCase();
    return (
      registered === candidate ||
      registered.includes(candidate) ||
      candidate.includes(registered)
    );
  });
}

export async function postProcessAgentRequests(
  rawRequests: RawLlmDraftRequest[],
  toolCalls: CapturedToolCall[],
): Promise<ProcessedDraft[]> {
  const processed: ProcessedDraft[] = [];

  for (const raw of rawRequests) {
    // Drop any department value not in the enum.
    const deptParsed = departmentSchema.safeParse(raw.department);
    if (!deptParsed.success) {
      continue;
    }
    const department = deptParsed.data;

    const details: Record<string, string> = {};
    for (const entry of raw.detailsList) {
      const k = entry.key.trim();
      if (k) details[k] = entry.value.trim();
    }

    const dates = raw.dates.map((d) => ({
      label: d.label.trim(),
      iso: d.iso && /^\d{4}-\d{2}-\d{2}$/.test(d.iso) ? d.iso : null,
      note: d.note.trim(),
    }));

    const flags = [...raw.flags];

    let normalizedPhone = raw.phone ? raw.phone.trim() : null;
    if (normalizedPhone) {
      const phoneCheck = normalizePakistaniPhone(normalizedPhone);
      normalizedPhone = phoneCheck.normalized;
      if (!phoneCheck.valid) {
        flags.push(
          `Phone "${raw.phone}" is not a valid Pakistani mobile (expected 03XX-XXXXXXX).`,
        );
      }
    }

    const normalizedAmounts = raw.amounts.map(convertAmountToPkr);
    const normalizedPlot = raw.plot ? normalizePlotLabel(raw.plot) : null;

    // Validate base DraftRequest shape with shared Zod schema.
    const baseValidated = draftRequestSchema.parse({
      department,
      summary: raw.summary.trim(),
      plot: normalizedPlot,
      personName: raw.personName ? raw.personName.trim() : null,
      phone: normalizedPhone,
      amounts: raw.amounts,
      dates,
      dealer: raw.dealer ? raw.dealer.trim() : null,
      details,
      questions: raw.questions.map((q) => q.trim()).filter(Boolean),
      flags: flags.map((f) => f.trim()).filter(Boolean),
    });

    let plotLookup: Awaited<ReturnType<typeof lookupPlot>> | null = null;
    let duesLookup: Awaited<ReturnType<typeof getDues>> | null = null;

    if (baseValidated.plot) {
      plotLookup = await lookupPlot({ label: baseValidated.plot });
      if (!plotLookup.found) {
        baseValidated.flags.push(
          `Plot ${baseValidated.plot} does not exist in the database.`,
        );
      } else {
        const claimedMarla = extractClaimedMarla(
          baseValidated.summary,
          details,
        );
        if (
          claimedMarla !== null &&
          claimedMarla !== plotLookup.plot.size_marla
        ) {
          baseValidated.flags.push(
            `Plot ${plotLookup.plot.label} is ${plotLookup.plot.size_marla} marla in DB, not ${claimedMarla} marla.`,
          );
        }

        if (baseValidated.personName) {
          if (plotLookup.owners.length > 0) {
            if (!ownerNameMatches(baseValidated.personName, plotLookup.owners)) {
              const registeredNames = plotLookup.owners
                .map((o) => o.name)
                .join(', ');
              baseValidated.flags.push(
                `Person "${baseValidated.personName}" does not match registered owner (${registeredNames}) for ${plotLookup.plot.label}.`,
              );
            }
          } else if (baseValidated.department !== 'sales') {
            baseValidated.flags.push(
              `Plot ${plotLookup.plot.label} has no registered owner in the database.`,
            );
          }
        }

        duesLookup = await getDues({ label: plotLookup.plot.label });
        const claimedDueCount = extractClaimedDueInstallments(
          baseValidated.summary,
          details,
        );
        if (
          claimedDueCount !== null &&
          duesLookup.found &&
          claimedDueCount !== duesLookup.overdue_count &&
          claimedDueCount !== duesLookup.unpaid_count
        ) {
          baseValidated.flags.push(
            `Claimed ${claimedDueCount} due installments for ${plotLookup.plot.label}, but DB shows ${duesLookup.overdue_count} overdue (${duesLookup.unpaid_count} unpaid).`,
          );
        }
      }
    }

    processed.push({
      department: baseValidated.department,
      fields: {
        summary: baseValidated.summary,
        plot: baseValidated.plot,
        personName: baseValidated.personName,
        phone: baseValidated.phone,
        amounts: normalizedAmounts,
        dates: baseValidated.dates,
        dealer: baseValidated.dealer,
        details: baseValidated.details,
      },
      questions: baseValidated.questions,
      flags: Array.from(new Set(baseValidated.flags)),
      lookups: {
        toolCalls,
        verified: {
          plot: plotLookup,
          dues: duesLookup,
        },
      },
    });
  }

  return processed;
}
