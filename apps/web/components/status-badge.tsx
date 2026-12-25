import type { DraftStatus } from '@one-inbox/shared';

const STATUS_STYLES: Record<DraftStatus, string> = {
  pending: 'border-amber-200 bg-amber-100 text-amber-800',
  needs_answer: 'border-blue-200 bg-blue-100 text-blue-800',
  approved: 'border-emerald-200 bg-emerald-100 text-emerald-800',
  rejected: 'border-slate-200 bg-slate-100 text-slate-700',
};

const STATUS_LABELS: Record<DraftStatus, string> = {
  pending: 'Pending',
  needs_answer: 'Needs answer',
  approved: 'Approved',
  rejected: 'Rejected',
};

export function StatusBadge({ status }: { status: DraftStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      className={`animate-spin ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"
      />
    </svg>
  );
}
