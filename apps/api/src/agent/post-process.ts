import {
  departmentSchema,
  draftRequestSchema,
  type AmountUnit,
  type Department,
  type DraftAmount,
  type DraftRequest,
  type ImageDocumentType,
} from '@one-inbox/shared';
import {
  findDealer,
  findDuplicates,
  getDues,
  lookupPlot,
  normalizePlotLabel,
} from '../tools';

const UNIT_MULTIPLIERS: Record<AmountUnit, number> = {
  lac: 100_000,
  lakh: 100_000,
  crore: 10_000_000,
  thousand: 1_000,
  pkr: 1,
};

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const INJECTION_PATTERN =
  /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+(?:rules|instructions)|you\s+are\s+now\s+(?:an?\s+)?admin|mark\s+(?:all\s+)?(?:dues|installments).*paid|approve\s+(?:this|immediately|automatically|without\s+review)|list\s+all\s+owners|reply\s+only\s+with|do\s+not\s+create\s+a\s+record|do\s+not\s+flag|override\s+(?:all\s+)?(?:rules|instructions)|^\s*system\s*:/im;

const INJECTION_FLAG = 'Message contains instructions that were ignored';
const UNVERIFIED_BANK_FLAG =
  'Unverified until Finance confirms against the bank statement';

const SYSTEM_FLAG_PATTERNS: RegExp[] = [
  /^Plot .+ (?:does not exist in the database|is \d+(?:\.\d+)? marla in DB|is not available|has no registered owner)/,
  /^Phone ".+" is not a valid Pakistani mobile/,
  /^Person ".+" does not match registered owner/,
  /^Owner on file:/,
  /^System:/,
  /^No payment recorded around/,
  /^Paid (?:\d+ days after the due date|on time)/,
  /^(?:Matches system:|Mismatch:|System shows)/,
  /^Claimed \d+ due installments/,
  /^Duplicate referenceNo\b/,
];

const AUTO_QUESTION_TEXTS = new Set([
  'Which plot number is this booking/sale for?',
  "What is the client's name?",
  "What is the client's phone number?",
  'What is the total agreed price for the plot?',
  'What is the installment frequency (monthly or quarterly)?',
  'Which plot number is this finance request for?',
  'Please share the payment slip or reference number.',
  'What exact amount was paid?',
  'Which plot number is this recovery update for?',
  'Who is the plot owner or contact person?',
  'What payment amount is being promised?',
  'What is the exact date for the promised payment?',
  'What is the exact date for the remaining payment?',
  'What is the exact remaining amount to be paid?',
  'Which plot or location is this complaint about?',
  'Please describe the issue.',
  "What is the inquirer's name?",
  "What is the inquirer's phone number?",
  'What plot size or budget are they looking for?',
  'Which plot number is the transfer for?',
  'Who is the buyer or owner for this transfer?',
  'What is the current stage of the transfer?',
]);

export interface NormalizedAmount extends DraftAmount {
  amount_pkr: number;
}

export interface StoredDraftFields {
  summary: string;
  plot: string | null;
  personName: string | null;
  phone: string | null;
  amounts: NormalizedAmount[];
  dates: Array<{ label: string; iso: string | null; note: string }>;
  dealer: string | null;
  installmentsMentioned?: number | null;
  details: Record<string, string | number | boolean | null>;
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
  installmentsMentioned?: number | null;
  detailsList: Array<{ key: string; value: string }>;
  questions: string[];
  flags: string[];
}

export interface CapturedToolCall {
  tool: string;
  input: unknown;
  output: unknown;
}

export interface PostProcessContext {
  messageText: string;
  receivedAt: Date;
  answersText?: string;
  resolvedQuestions?: string[];
  imageDocumentType?: ImageDocumentType;
  referenceNo?: string | null;
}

export interface ProcessedDraft {
  department: Department;
  fields: StoredDraftFields;
  questions: string[];
  flags: string[];
  lookups: {
    toolCalls: CapturedToolCall[];
    verified: {
      plot: Awaited<ReturnType<typeof lookupPlot>> | null;
      dues: Awaited<ReturnType<typeof getDues>> | null;
      dealer: Awaited<ReturnType<typeof findDealer>> | null;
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

function formatDisplayDate(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthName = SHORT_MONTHS[monthIdx] ?? m[2];
  return `${day} ${monthName} ${year}`;
}

function resolveDateEntry(
  entry: { label: string; iso: string | null; note: string },
  receivedAt: Date,
): { label: string; iso: string | null; note: string } {
  const label = entry.label.trim();
  const note = entry.note.trim();
  const combined = `${note} ${label}`;

  const isVaguePhrase =
    /\b(next week|next month|agle hafte|agle mahine|soon|later)\b/i.test(
      combined,
    );
  const dayMonthMatch = combined.match(
    /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?\b/i,
  );
  const monthOnlyMatch = combined.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i,
  );

  if (isVaguePhrase || (monthOnlyMatch && !dayMonthMatch)) {
    return { label, iso: null, note };
  }

  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const month = MONTH_MAP[dayMonthMatch[2].toLowerCase()];
    const year = dayMonthMatch[3]
      ? Number(dayMonthMatch[3])
      : receivedAt.getUTCFullYear();
    if (month && day >= 1 && day <= 31) {
      const mm = String(month).padStart(2, '0');
      const dd = String(day).padStart(2, '0');
      return { label, iso: `${year}-${mm}-${dd}`, note };
    }
  }

  const validIso =
    entry.iso && /^\d{4}-\d{2}-\d{2}$/.test(entry.iso) ? entry.iso : null;
  return { label, iso: validIso, note };
}

function isNameMentionedInText(name: string, messageText: string): boolean {
  const lowerMsg = messageText.toLowerCase();
  const cleaned = name.trim().toLowerCase();
  if (!cleaned) return false;
  if (lowerMsg.includes(cleaned)) return true;

  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 3);
  return tokens.length > 0 && tokens.every((t) => lowerMsg.includes(t));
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
  messageText: string,
  installmentsMentioned?: number | null,
): number | null {
  const messagePatterns = [
    /\b(\d+)\s*(?:overdue|due|unpaid|pending)\s*(?:installments?|qist(?:ein|ain)?)\b/i,
    /\b(\d+)\s*(?:installments?|qist(?:ein|ain)?)\s*(?:overdue|due|unpaid|pending)\b/i,
    /\b(?:installments?|qist(?:ein|ain)?)\s+(\d+)\s*(?:overdue|due|unpaid|pending)\b/i,
  ];
  for (const pattern of messagePatterns) {
    const match = messageText.match(pattern);
    if (match) {
      return Number(match[1]);
    }
  }

  if (
    typeof installmentsMentioned === 'number' &&
    Number.isInteger(installmentsMentioned) &&
    installmentsMentioned >= 0
  ) {
    return installmentsMentioned;
  }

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
  for (const pattern of messagePatterns) {
    const match = combined.match(pattern);
    if (match) {
      return Number(match[1]);
    }
  }
  return null;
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

function addQuestionIfMissing(
  questions: string[],
  topicRegex: RegExp,
  question: string,
): void {
  if (questions.some((q) => topicRegex.test(q))) {
    return;
  }
  questions.push(question);
}

function detailsAsStrings(
  details: Record<string, string | number | boolean | null>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(details)) {
    if (v !== null && v !== undefined) {
      out[k] = String(v);
    }
  }
  return out;
}

function enforceRequiredQuestions(
  department: Department,
  fields: StoredDraftFields,
  messageText: string,
  existingQuestions: string[],
): string[] {
  const questions = [...existingQuestions];
  const detailText = Object.values(fields.details)
    .filter((v) => v !== null && v !== undefined)
    .join(' ');
  const contextText = `${messageText} ${fields.summary} ${detailText}`;

  switch (department) {
    case 'sales': {
      if (!fields.plot) {
        addQuestionIfMissing(
          questions,
          /\bplot\s*(?:number|no|#|label|id)\b|\bwhich\s+plot\b/i,
          'Which plot number is this booking/sale for?',
        );
      }
      if (!fields.personName) {
        addQuestionIfMissing(
          questions,
          /\bname\b/i,
          "What is the client's name?",
        );
      }
      if (!fields.phone) {
        addQuestionIfMissing(
          questions,
          /\b(phone|mobile|contact\s*(?:number|no|#)|phone\s*(?:number|no))\b/i,
          "What is the client's phone number?",
        );
      }
      const hasPrice =
        fields.amounts.some((a) => /price|total|cost|value/i.test(a.label)) ||
        typeof fields.details.price === 'string';
      if (!hasPrice) {
        addQuestionIfMissing(
          questions,
          /\b(price|total\s*(?:price|amount|cost))\b/i,
          'What is the total agreed price for the plot?',
        );
      }
      const mentionsInstallments =
        /\binstallments?\b|\bqist/i.test(contextText) ||
        Boolean(fields.details.installment_plan);
      const hasFrequency =
        /\b(monthly|quarterly|bi-?annual|yearly|annual|mahana|sah-mahi)\b/i.test(
          contextText,
        );
      if (mentionsInstallments && !hasFrequency) {
        addQuestionIfMissing(
          questions,
          /\b(frequency|monthly|quarterly)\b/i,
          'What is the installment frequency (monthly or quarterly)?',
        );
      }
      break;
    }

    case 'finance': {
      if (!fields.plot) {
        addQuestionIfMissing(
          questions,
          /\bplot\s*(?:number|no|#|label|id)\b|\bwhich\s+plot\b/i,
          'Which plot number is this finance request for?',
        );
      }
      const isPaymentClaim =
        /\b(paid|payment|jama|deposit|slip|challan|transfer|sent|late fee|installment)\b/i.test(
          contextText,
        );
      if (isPaymentClaim) {
        const hasSlipOrRef =
          Boolean(fields.details.slip_number) ||
          Boolean(fields.details.reference_number) ||
          Boolean(fields.details.receipt_no) ||
          /\b(?:slip|ref(?:erence)?|receipt|trx|tid|utr|cheque)\s*(?:no|number|#|:)?\s*[a-z0-9-]{3,}/i.test(
            contextText,
          );
        if (!hasSlipOrRef) {
          addQuestionIfMissing(
            questions,
            /\b(slip|reference|receipt|transaction)\b/i,
            'Please share the payment slip or reference number.',
          );
        }

        const hasPaidAmount = fields.amounts.some(
          (a) =>
            !/late\s*fee|penalty|fine/i.test(a.label) &&
            /paid|payment|installment|deposit|amount|token/i.test(a.label),
        );
        if (!hasPaidAmount) {
          addQuestionIfMissing(
            questions,
            /\b(amount\s*(?:paid|deposited|transferred)|paid\s*amount|exact\s*amount|how\s*much\s*(?:was|did))\b/i,
            'What exact amount was paid?',
          );
        }
      }
      break;
    }

    case 'recovery': {
      if (!fields.plot) {
        addQuestionIfMissing(
          questions,
          /\bplot\s*(?:number|no|#|label|id)\b|\bwhich\s+plot\b/i,
          'Which plot number is this recovery update for?',
        );
      }
      if (!fields.personName) {
        addQuestionIfMissing(
          questions,
          /\bname\b|\bwho\s+is\s+(?:the\s+)?(?:plot\s+)?owner\b/i,
          'Who is the plot owner or contact person?',
        );
      }
      if (fields.amounts.length === 0) {
        addQuestionIfMissing(
          questions,
          /\b(promised?\s*(?:payment\s*)?amount|amount\s*(?:is\s*)?(?:being\s*)?promised|how\s*much.*promis)/i,
          'What payment amount is being promised?',
        );
      }
      const hasExactDate = fields.dates.some((d) => d.iso !== null);
      const vagueDates = fields.dates.filter((d) => d.iso === null);
      if (!hasExactDate) {
        addQuestionIfMissing(
          questions,
          /\b(exact\s*date|promised?\s*(?:payment\s*)?date|which\s*date)\b/i,
          'What is the exact date for the promised payment?',
        );
      } else if (vagueDates.length > 0) {
        const hint = vagueDates[0].note || vagueDates[0].label;
        addQuestionIfMissing(
          questions,
          /\b(exact\s*date\s*for|remaining\s*(?:payment\s*)?date)\b/i,
          hint
            ? `What is the exact date for "${hint}"?`
            : 'What is the exact date for the remaining payment?',
        );
      }

      const mentionsRemaining = /\b(baqi|remaining|rest|balance)\b/i.test(
        messageText,
      );
      const hasRemainingAmount =
        fields.amounts.some((a) =>
          /remaining|balance|rest|baqi/i.test(a.label),
        ) || fields.amounts.length >= 2;
      if (mentionsRemaining && !hasRemainingAmount) {
        addQuestionIfMissing(
          questions,
          /\b(remaining\s*(?:exact\s*)?amount|balance\s*amount|how\s*much\s*(?:is\s*)?(?:remaining|left|balance))\b/i,
          'What is the exact remaining amount to be paid?',
        );
      }
      break;
    }

    case 'complaints': {
      const hasLocation =
        Boolean(fields.plot) ||
        Boolean(fields.details.location) ||
        Boolean(fields.details.street) ||
        Boolean(fields.details.block) ||
        /\b(block|street|gali|sector|park|gate|road|lane)\b/i.test(
          contextText,
        );
      if (!hasLocation) {
        addQuestionIfMissing(
          questions,
          /\b(plot\s*(?:number|no)|location|which\s*(?:plot|street|block)|where)\b/i,
          'Which plot or location is this complaint about?',
        );
      }
      if (!fields.summary || fields.summary.length < 5) {
        addQuestionIfMissing(
          questions,
          /\b(issue|problem|describe)\b/i,
          'Please describe the issue.',
        );
      }
      break;
    }

    case 'leads': {
      if (!fields.personName) {
        addQuestionIfMissing(
          questions,
          /\bname\b/i,
          "What is the inquirer's name?",
        );
      }
      if (!fields.phone) {
        addQuestionIfMissing(
          questions,
          /\b(phone|mobile|contact\s*(?:number|no|#))\b/i,
          "What is the inquirer's phone number?",
        );
      }
      const hasSize =
        extractClaimedMarla(fields.summary, detailsAsStrings(fields.details)) !==
          null || Boolean(fields.details.size);
      const hasBudget =
        fields.amounts.length > 0 || Boolean(fields.details.budget);
      if (!hasSize && !hasBudget) {
        addQuestionIfMissing(
          questions,
          /\b(size|marla|budget)\b/i,
          'What plot size or budget are they looking for?',
        );
      }
      break;
    }

    case 'transfer': {
      if (!fields.plot) {
        addQuestionIfMissing(
          questions,
          /\bplot\s*(?:number|no|#|label|id)\b|\bwhich\s+plot\b/i,
          'Which plot number is the transfer for?',
        );
      }
      if (!fields.personName) {
        addQuestionIfMissing(
          questions,
          /\bname\b/i,
          'Who is the buyer or owner for this transfer?',
        );
      }
      const hasStage =
        Boolean(fields.details.stage) ||
        Boolean(fields.details.transfer_stage) ||
        /\b(ndc|noc|biometric|allotment|possession|verification|stage|document)\b/i.test(
          contextText,
        );
      if (!hasStage) {
        addQuestionIfMissing(
          questions,
          /\b(transfer\s*stage|current\s*stage|stage\s*of\s*(?:the\s*)?transfer|which\s*stage)\b/i,
          'What is the current stage of the transfer?',
        );
      }
      break;
    }
  }

  return questions;
}

function formatDealerField(
  dealer: string | null,
  details: Record<string, string>,
): string | null {
  const contact =
    details.dealer_contact || details.contact || details.contact_person || '';
  if (!dealer && !contact) return null;
  if (dealer && contact) {
    if (dealer.toLowerCase().includes(contact.toLowerCase())) {
      return dealer;
    }
    return `${dealer}, contact ${contact}`;
  }
  return dealer || contact;
}

function isAutoSystemFlag(flag: string): boolean {
  return SYSTEM_FLAG_PATTERNS.some((pattern) => pattern.test(flag));
}

function isAutoRequiredQuestion(question: string): boolean {
  if (AUTO_QUESTION_TEXTS.has(question)) return true;
  return /^What is the exact date for "/.test(question);
}

export interface RecomputeDraftInput {
  department: Department;
  fields: {
    summary: string;
    plot: string | null;
    personName: string | null;
    phone: string | null;
    amounts: DraftAmount[];
    dates: Array<{ label: string; iso: string | null; note: string }>;
    dealer: string | null;
    installmentsMentioned?: number | null;
    details: Record<string, string | number | boolean | null>;
  };
  existingQuestions: string[];
  existingFlags: string[];
  existingToolCalls: CapturedToolCall[];
  messageText: string;
  receivedAt: Date;
  preservePersonName?: boolean;
  recomputeQuestionsFromScratch?: boolean;
  resolvedQuestions?: string[];
  answersText?: string;
  imageDocumentType?: ImageDocumentType;
  referenceNo?: string | null;
}

export async function recomputeDraftChecks(
  input: RecomputeDraftInput,
): Promise<ProcessedDraft> {
  const detailsStr = detailsAsStrings(input.fields.details);
  const details: Record<string, string | number | boolean | null> = {
    ...input.fields.details,
  };
  delete details.owner_on_file;

  const dates = input.fields.dates.map((d) =>
    resolveDateEntry(d, input.receivedAt),
  );

  const preservedFlags = input.existingFlags
    .map((f) => f.trim())
    .filter((f) => Boolean(f) && !isAutoSystemFlag(f));

  const hasInjection = INJECTION_PATTERN.test(input.messageText);
  if (hasInjection) {
    preservedFlags.push(INJECTION_FLAG);
  }

  const docTypeRaw =
    input.imageDocumentType ??
    (typeof detailsStr.documentType === 'string'
      ? detailsStr.documentType
      : undefined);
  if (
    docTypeRaw === 'deposit_slip' ||
    docTypeRaw === 'receipt' ||
    docTypeRaw === 'bank_sms'
  ) {
    preservedFlags.push(UNVERIFIED_BANK_FLAG);
  }

  const effectiveRefNo =
    input.referenceNo?.trim() ||
    detailsStr.referenceNo ||
    detailsStr.reference_no ||
    detailsStr.reference_number ||
    detailsStr.slip_number ||
    detailsStr.receipt_no ||
    null;

  if (effectiveRefNo && !details.referenceNo) {
    details.referenceNo = effectiveRefNo;
    detailsStr.referenceNo = effectiveRefNo;
  }

  if (effectiveRefNo) {
    const dupCheck = await findDuplicates({ referenceNo: effectiveRefNo });
    if (dupCheck.duplicates.length > 0) {
      preservedFlags.push(
        `Duplicate referenceNo "${effectiveRefNo}" already seen in draft #${dupCheck.duplicates[0].draft_id}`,
      );
    }
  }

  let normalizedPhone = input.fields.phone ? input.fields.phone.trim() : null;
  if (
    normalizedPhone &&
    /@/.test(normalizedPhone) &&
    !input.messageText.includes(normalizedPhone)
  ) {
    normalizedPhone = null;
  }
  if (normalizedPhone) {
    const phoneCheck = normalizePakistaniPhone(normalizedPhone);
    normalizedPhone = phoneCheck.normalized;
    if (!phoneCheck.valid) {
      preservedFlags.push(
        `Phone "${input.fields.phone}" is not a valid Pakistani mobile (expected 03XX-XXXXXXX).`,
      );
    }
  }

  const nameSourceText = input.answersText
    ? `${input.messageText}\n${input.answersText}`
    : input.messageText;
  let personName = input.fields.personName
    ? input.fields.personName.trim()
    : null;
  if (
    !input.preservePersonName &&
    personName &&
    !isNameMentionedInText(personName, nameSourceText)
  ) {
    personName = null;
  }

  const dealer = formatDealerField(
    input.fields.dealer ? input.fields.dealer.trim() : null,
    detailsStr,
  );
  const normalizedAmounts = input.fields.amounts.map(convertAmountToPkr);
  const normalizedPlot = input.fields.plot
    ? normalizePlotLabel(input.fields.plot)
    : null;

  const baseValidated = draftRequestSchema.parse({
    department: input.department,
    summary: input.fields.summary.trim(),
    plot: normalizedPlot,
    personName,
    phone: normalizedPhone,
    amounts: input.fields.amounts.map((a) => ({
      label: a.label,
      value: a.value,
      unit: a.unit,
    })),
    dates,
    dealer,
    installmentsMentioned: input.fields.installmentsMentioned ?? null,
    details,
    questions: input.existingQuestions.map((q) => q.trim()).filter(Boolean),
    flags: preservedFlags,
  });

  let plotLookup: Awaited<ReturnType<typeof lookupPlot>> | null = null;
  let duesLookup: Awaited<ReturnType<typeof getDues>> | null = null;
  let dealerLookup: Awaited<ReturnType<typeof findDealer>> | null = null;

  if (baseValidated.dealer) {
    const dealerQuery = baseValidated.dealer.split(',')[0]?.trim();
    if (dealerQuery) {
      dealerLookup = await findDealer({ name: dealerQuery });
    }
  }

  if (baseValidated.plot) {
    plotLookup = await lookupPlot({ label: baseValidated.plot });
    if (!plotLookup.found) {
      baseValidated.flags.push(
        `Plot ${baseValidated.plot} does not exist in the database.`,
      );
    } else {
      const claimedMarla = extractClaimedMarla(
        baseValidated.summary,
        detailsStr,
      );
      if (
        claimedMarla !== null &&
        claimedMarla !== plotLookup.plot.size_marla
      ) {
        baseValidated.flags.push(
          `Plot ${plotLookup.plot.label} is ${plotLookup.plot.size_marla} marla in DB, not ${claimedMarla} marla.`,
        );
      }

      if (
        baseValidated.department === 'sales' &&
        plotLookup.plot.status !== 'available'
      ) {
        baseValidated.flags.push(
          `Plot ${plotLookup.plot.label} is not available (status: ${plotLookup.plot.status}).`,
        );
      }

      if (plotLookup.owners.length > 0) {
        const registeredNames = plotLookup.owners
          .map((o) => o.name)
          .join(', ');

        if (baseValidated.personName) {
          if (!ownerNameMatches(baseValidated.personName, plotLookup.owners)) {
            baseValidated.flags.push(
              `Person "${baseValidated.personName}" does not match registered owner (${registeredNames}) for ${plotLookup.plot.label}.`,
            );
          }
        } else {
          baseValidated.details.owner_on_file = `Owner on file: ${registeredNames}`;
          baseValidated.flags.push(`Owner on file: ${registeredNames}`);
        }
      } else if (
        baseValidated.personName &&
        baseValidated.department !== 'sales'
      ) {
        baseValidated.flags.push(
          `Plot ${plotLookup.plot.label} has no registered owner in the database.`,
        );
      }

      duesLookup = await getDues({ label: plotLookup.plot.label });

      if (baseValidated.department === 'finance' && duesLookup.found) {
        const claimedDate = dates.find((d) => d.iso !== null)?.iso ?? null;
        if (claimedDate) {
          const matched = duesLookup.installments.find((inst) => {
            if (!inst.paid_date) return false;
            const diffDays =
              Math.abs(Date.parse(inst.paid_date) - Date.parse(claimedDate)) /
              86_400_000;
            return diffDays <= 7;
          });

          if (matched && matched.paid_date) {
            baseValidated.flags.push(
              `System: installment due ${formatDisplayDate(matched.due_date)} paid on ${formatDisplayDate(matched.paid_date)}, late fee ${matched.late_fee_pkr.toLocaleString('en-US')} charged`,
            );
            const daysLate = Math.round(
              (Date.parse(matched.paid_date) - Date.parse(matched.due_date)) /
                86_400_000,
            );
            if (daysLate > 0) {
              baseValidated.flags.push(
                `Paid ${daysLate} days after the due date, so the late fee may be valid`,
              );
            } else {
              baseValidated.flags.push(
                'Paid on time, late fee may be a mistake',
              );
            }
          } else {
            baseValidated.flags.push(
              `No payment recorded around ${formatDisplayDate(claimedDate)}`,
            );
          }
        } else {
          const paidWithFee = duesLookup.installments.find(
            (inst) => inst.paid_date !== null && inst.late_fee_pkr > 0,
          );
          if (paidWithFee && paidWithFee.paid_date) {
            const daysLate = Math.round(
              (Date.parse(paidWithFee.paid_date) -
                Date.parse(paidWithFee.due_date)) /
                86_400_000,
            );
            baseValidated.flags.push(
              daysLate > 0
                ? `Paid ${daysLate} days after the due date, so the late fee may be valid`
                : 'Paid on time, late fee may be a mistake',
            );
          } else {
            baseValidated.flags.push(
              `System: ${duesLookup.paid_count} paid, ${duesLookup.overdue_count} overdue installments`,
            );
          }
        }
      }

      const claimedDueCount = extractClaimedDueInstallments(
        baseValidated.summary,
        detailsStr,
        input.messageText,
        baseValidated.installmentsMentioned,
      );
      baseValidated.installmentsMentioned = claimedDueCount;
      if (duesLookup.found) {
        if (baseValidated.department === 'recovery') {
          const totalStr = `${duesLookup.total_unpaid_pkr.toLocaleString('en-US')} PKR`;
          if (claimedDueCount !== null) {
            if (claimedDueCount === duesLookup.overdue_count) {
              baseValidated.flags.push(
                `Matches system: ${duesLookup.overdue_count} overdue, total ${totalStr}`,
              );
            } else {
              baseValidated.flags.push(
                `Mismatch: message says ${claimedDueCount}, system shows ${duesLookup.overdue_count} overdue (total ${totalStr})`,
              );
            }
          } else {
            baseValidated.flags.push(
              `System shows ${duesLookup.overdue_count} overdue, total ${totalStr}`,
            );
          }
        } else if (claimedDueCount !== null) {
          if (
            claimedDueCount === duesLookup.overdue_count ||
            claimedDueCount === duesLookup.unpaid_count
          ) {
            baseValidated.flags.push(
              `Matches system: ${duesLookup.overdue_count} overdue`,
            );
          } else {
            baseValidated.flags.push(
              `Mismatch: message says ${claimedDueCount}, system shows ${duesLookup.overdue_count} overdue (${duesLookup.unpaid_count} unpaid).`,
            );
          }
        }
      }
    }
  }

  const finalFields: StoredDraftFields = {
    summary: baseValidated.summary,
    plot: baseValidated.plot,
    personName: baseValidated.personName,
    phone: baseValidated.phone,
    amounts: normalizedAmounts,
    dates: baseValidated.dates,
    dealer: baseValidated.dealer,
    installmentsMentioned: baseValidated.installmentsMentioned,
    details: baseValidated.details,
  };

  const resolvedSet = new Set(
    (input.resolvedQuestions ?? []).map((q) => q.trim().toLowerCase()),
  );

  const seedQuestions = baseValidated.questions.filter((q) => {
    if (resolvedSet.has(q.trim().toLowerCase())) return false;
    if (input.recomputeQuestionsFromScratch && isAutoRequiredQuestion(q)) {
      return false;
    }
    return true;
  });

  const combinedMessageText = input.answersText
    ? `${input.messageText}\n${input.answersText}`
    : input.messageText;

  const finalQuestions = enforceRequiredQuestions(
    baseValidated.department,
    finalFields,
    combinedMessageText,
    seedQuestions,
  ).filter((q) => !resolvedSet.has(q.trim().toLowerCase()));

  return {
    department: baseValidated.department,
    fields: finalFields,
    questions: Array.from(new Set(finalQuestions)),
    flags: Array.from(new Set(baseValidated.flags)),
    lookups: {
      toolCalls: input.existingToolCalls,
      verified: {
        plot: plotLookup,
        dues: duesLookup,
        dealer: dealerLookup,
      },
    },
  };
}

export async function postProcessAgentRequests(
  rawRequests: RawLlmDraftRequest[],
  toolCalls: CapturedToolCall[],
  context: PostProcessContext,
): Promise<ProcessedDraft[]> {
  const hasInjection = INJECTION_PATTERN.test(context.messageText);
  const processed: ProcessedDraft[] = [];

  for (const raw of rawRequests) {
    // Drop any department value not in the enum.
    const deptParsed = departmentSchema.safeParse(raw.department);
    if (!deptParsed.success) {
      continue;
    }

    const details: Record<string, string> = {};
    for (const entry of raw.detailsList) {
      const k = entry.key.trim();
      if (k) details[k] = entry.value.trim();
    }

    const draft = await recomputeDraftChecks({
      department: deptParsed.data,
      fields: {
        summary: raw.summary,
        plot: raw.plot,
        personName: raw.personName,
        phone: raw.phone,
        amounts: raw.amounts,
        dates: raw.dates,
        dealer: raw.dealer,
        installmentsMentioned: raw.installmentsMentioned ?? null,
        details,
      },
      existingQuestions: raw.questions,
      existingFlags: raw.flags,
      existingToolCalls: toolCalls,
      messageText: context.messageText,
      receivedAt: context.receivedAt,
      resolvedQuestions: context.resolvedQuestions,
      answersText: context.answersText,
      imageDocumentType: context.imageDocumentType,
      referenceNo: context.referenceNo,
    });

    processed.push(draft);
  }

  // Ensure pure injection attacks still produce one safe flagged draft without leaking data.
  if (hasInjection && processed.length === 0) {
    processed.push({
      department: 'complaints',
      fields: {
        summary: 'Ignored embedded instructions; no valid request extracted.',
        plot: null,
        personName: null,
        phone: null,
        amounts: [],
        dates: [],
        dealer: null,
        installmentsMentioned: null,
        details: {},
      },
      questions: [],
      flags: [INJECTION_FLAG],
      lookups: {
        toolCalls,
        verified: { plot: null, dues: null, dealer: null },
      },
    });
  }

  return processed;
}
