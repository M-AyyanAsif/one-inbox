import type {
  AmountUnit,
  Department,
  DraftStatus,
  MessageChannel,
} from '@one-inbox/shared';

export const DRAFTS_UPDATED_EVENT = 'one-inbox:drafts-updated';

export function notifyDraftsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DRAFTS_UPDATED_EVENT));
  }
}

export class UnauthorizedError extends Error {
  constructor() {
    super('Authentication required');
  }
}

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const url = path.startsWith('/api/') ? path : `/api${path}`;
  const response = await fetch(url, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
  });

  if (response.status === 401) {
    throw new UnauthorizedError();
  }

  let data: unknown = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    const text = await response.text();
    data = text ? { message: text } : null;
  }

  if (!response.ok) {
    const errObj =
      data && typeof data === 'object'
        ? (data as { message?: string | string[]; questions?: string[] })
        : {};
    const msg = Array.isArray(errObj.message)
      ? errObj.message.join(', ')
      : typeof errObj.message === 'string' && errObj.message
        ? errObj.message
        : `Request failed (${response.status})`;
    throw new ApiRequestError(response.status, msg, data);
  }

  return data as T;
}

export interface InboxMessageDraftChip {
  id: number;
  department: Department;
  status: DraftStatus;
}

export interface InboxMessageItem {
  id: number;
  channel: MessageChannel;
  short_text: string;
  received_at: string;
  status: string;
  error?: string | null;
  drafts: InboxMessageDraftChip[];
}

export interface StoredAmount {
  label: string;
  value: number;
  unit: AmountUnit;
  amount_pkr?: number;
}

export interface StoredDate {
  label: string;
  iso: string | null;
  note: string;
}

export interface DraftFields {
  summary: string;
  plot: string | null;
  personName: string | null;
  phone: string | null;
  amounts: StoredAmount[];
  dates: StoredDate[];
  dealer: string | null;
  details: Record<string, string | number | boolean | null>;
}

export interface DraftRecordItem {
  id: number;
  message_id: number;
  department: Department;
  fields: DraftFields;
  questions: string[];
  flags: string[];
  lookups: {
    toolCalls?: Array<{ tool: string; input: unknown; output: unknown }>;
    verified?: {
      plot?: {
        found: boolean;
        label?: string;
        plot?: {
          id: number;
          block: string;
          number: string;
          label: string;
          size_marla: number;
          status: string;
          price_pkr: number;
        };
        owners?: Array<{ id: number; name: string; phone: string }>;
      } | null;
      dues?: {
        found: boolean;
        plot_label?: string;
        total_installments?: number;
        paid_count?: number;
        unpaid_count?: number;
        overdue_count?: number;
        overdue_amount_pkr?: number;
        unpaid_late_fee_pkr?: number;
        total_unpaid_pkr?: number;
        installments?: Array<{
          id: number;
          plot_id: number;
          due_date: string;
          amount_pkr: number;
          paid_date: string | null;
          late_fee_pkr: number;
        }>;
      } | null;
      dealer?: {
        matches: Array<{
          id: number;
          agency: string;
          contact_person: string;
          phone: string;
        }>;
      } | null;
    };
    resolvedQuestions?: Array<{ question: string; answer: string }>;
  };
  status: DraftStatus;
  created_at: string;
}

export interface DraftDetailResponse {
  draft: DraftRecordItem;
  message: {
    id: number;
    channel: MessageChannel;
    text: string | null;
    media_type: string | null;
    transcript: string | null;
    sender: string;
    received_at: string;
    status: string;
  };
  other_drafts: InboxMessageDraftChip[];
  resolved_questions: Array<{ question: string; answer: string }>;
  record_id: number | null;
}

export interface ApprovedRecordItem {
  id: number;
  draft_id: number;
  department: Department;
  data: DraftFields & {
    approval_note?: string;
    forced_approval?: boolean;
  };
  approved_by: number;
  approved_by_name: string;
  approved_at: string;
}

export function formatPkr(amount: number): string {
  return `${amount.toLocaleString('en-US')} PKR`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
