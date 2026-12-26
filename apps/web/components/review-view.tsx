'use client';

import {
  DEPARTMENTS,
  DEPARTMENT_LABELS,
  type AmountUnit,
  type AuthUser,
  type Department,
} from '@one-inbox/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  apiFetch,
  ApiRequestError,
  formatDateTime,
  formatPkr,
  notifyDraftsUpdated,
  UnauthorizedError,
  type DraftDetailResponse,
  type DraftRecordItem,
  type StoredAmount,
  type StoredDate,
} from '../lib/api';
import { Spinner, StatusBadge } from './status-badge';

const AMOUNT_UNITS: AmountUnit[] = ['lac', 'lakh', 'crore', 'thousand', 'pkr'];

interface DetailRow {
  key: string;
  value: string;
}

function detailsToRows(
  details: Record<string, string | number | boolean | null>,
): DetailRow[] {
  return Object.entries(details)
    .filter(([key]) => key !== 'owner_on_file')
    .map(([key, value]) => ({
      key,
      value: value === null || value === undefined ? '' : String(value),
    }));
}

function getFlagStyle(flag: string): string {
  if (/ignored|instruction|mismatch|does not exist|does not match|not available/i.test(flag)) {
    return 'border-red-200 bg-red-50 text-red-800';
  }
  if (/unverified|claim|late fee|mistake|owner on file/i.test(flag)) {
    return 'border-amber-200 bg-amber-50 text-amber-900';
  }
  return 'border-slate-200 bg-slate-50 text-slate-800';
}

function formatExtractedImageText(transcript: string | null): string {
  if (!transcript) return '(No extracted text)';
  try {
    const parsed = JSON.parse(transcript) as {
      documentType?: string;
      text?: string | null;
      amount?: number | null;
      date?: string | null;
      bank?: string | null;
      referenceNo?: string | null;
      plotOrAccount?: string | null;
      depositorName?: string | null;
    };
    const meta = [
      parsed.documentType ? `Type: ${parsed.documentType}` : null,
      parsed.bank ? `Bank: ${parsed.bank}` : null,
      parsed.referenceNo ? `Ref: ${parsed.referenceNo}` : null,
      parsed.plotOrAccount ? `Plot/Acct: ${parsed.plotOrAccount}` : null,
      parsed.depositorName ? `Depositor: ${parsed.depositorName}` : null,
      typeof parsed.amount === 'number'
        ? `Amount: ${formatPkr(parsed.amount)}`
        : null,
      parsed.date ? `Date: ${parsed.date}` : null,
    ].filter(Boolean);

    if (parsed.text && meta.length > 0) {
      return `${parsed.text}\n\n---\n${meta.join('\n')}`;
    }
    return parsed.text || meta.join('\n') || transcript;
  } catch {
    return transcript;
  }
}

export function ReviewView({
  draftId,
}: {
  draftId: string;
  user: AuthUser;
}) {
  const router = useRouter();
  const [data, setData] = useState<DraftDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Form state
  const [summary, setSummary] = useState('');
  const [plot, setPlot] = useState('');
  const [personName, setPersonName] = useState('');
  const [phone, setPhone] = useState('');
  const [dealer, setDealer] = useState('');
  const [amounts, setAmounts] = useState<StoredAmount[]>([]);
  const [dates, setDates] = useState<StoredDate[]>([]);
  const [detailRows, setDetailRows] = useState<DetailRow[]>([]);

  // Answers state
  const [answerMap, setAnswerMap] = useState<Record<string, string>>({});

  // Action state
  const [busyAction, setBusyAction] = useState<
    null | 'save' | 'reassign' | 'answer' | 'approve' | 'reject'
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [approvedRecordId, setApprovedRecordId] = useState<number | null>(null);

  // Modals
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [showForceModal, setShowForceModal] = useState(false);
  const [forceNote, setForceNote] = useState('');

  const syncFormFromDraft = useCallback((draft: DraftRecordItem) => {
    setSummary(draft.fields.summary ?? '');
    setPlot(draft.fields.plot ?? '');
    setPersonName(draft.fields.personName ?? '');
    setPhone(draft.fields.phone ?? '');
    setDealer(draft.fields.dealer ?? '');
    setAmounts(
      (draft.fields.amounts ?? []).map((a) => ({
        label: a.label,
        value: a.value,
        unit: a.unit,
        amount_pkr: a.amount_pkr,
      })),
    );
    setDates(
      (draft.fields.dates ?? []).map((d) => ({
        label: d.label,
        iso: d.iso,
        note: d.note,
      })),
    );
    setDetailRows(detailsToRows(draft.fields.details ?? {}));
    setAnswerMap((prev) => {
      const next: Record<string, string> = {};
      for (const q of draft.questions) {
        next[q] = prev[q] ?? '';
      }
      return next;
    });
  }, []);

  const loadDraft = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const detail = await apiFetch<DraftDetailResponse>(
        `/inbox/drafts/${draftId}`,
      );
      setData(detail);
      setApprovedRecordId(detail.record_id);
      syncFormFromDraft(detail.draft);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
        return;
      }
      setLoadError(
        err instanceof ApiRequestError
          ? `${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Failed to load draft.',
      );
    } finally {
      setLoading(false);
    }
  }, [draftId, router, syncFormFromDraft]);

  useEffect(() => {
    void loadDraft();
  }, [loadDraft]);

  function handleError(err: unknown, fallback: string) {
    if (err instanceof UnauthorizedError) {
      router.replace('/login');
      router.refresh();
      return;
    }
    if (err instanceof ApiRequestError) {
      const body = err.body as { questions?: string[] } | undefined;
      const qHint =
        Array.isArray(body?.questions) && body.questions.length > 0
          ? ` Open questions: ${body.questions.join(' | ')}`
          : '';
      setActionError(`${err.status}: ${err.message}.${qHint}`);
      return;
    }
    setActionError(err instanceof Error ? err.message : fallback);
  }

  async function handleSaveChanges(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;

    setBusyAction('save');
    setActionError(null);
    setActionNotice(null);

    try {
      const detailsRecord: Record<string, string> = {};
      for (const row of detailRows) {
        const k = row.key.trim();
        if (k) detailsRecord[k] = row.value.trim();
      }

      await apiFetch<DraftRecordItem>(`/inbox/drafts/${data.draft.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            summary: summary.trim(),
            plot: plot.trim() || null,
            personName: personName.trim() || null,
            phone: phone.trim() || null,
            dealer: dealer.trim() || null,
            amounts: amounts.map((a) => ({
              label: a.label.trim() || 'amount',
              value: Number(a.value) || 0,
              unit: a.unit,
            })),
            dates: dates.map((d) => ({
              label: d.label.trim() || 'date',
              iso: d.iso?.trim() ? d.iso.trim() : null,
              note: d.note.trim(),
            })),
            details: detailsRecord,
          },
        }),
      });

      setActionNotice('Changes saved and system checks re-run.');
      notifyDraftsUpdated();
      await loadDraft();
    } catch (err) {
      handleError(err, 'Failed to save changes.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReassign(newDept: Department) {
    if (!data || newDept === data.draft.department) return;
    setBusyAction('reassign');
    setActionError(null);
    setActionNotice(null);

    try {
      await apiFetch<DraftRecordItem>(
        `/inbox/drafts/${data.draft.id}/reassign`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ department: newDept }),
        },
      );
      setActionNotice(`Moved to ${DEPARTMENT_LABELS[newDept]}.`);
      notifyDraftsUpdated();
      await loadDraft();
    } catch (err) {
      handleError(err, 'Failed to move department.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSubmitAnswers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;

    const answers = data.draft.questions
      .map((q) => ({ question: q, answer: (answerMap[q] ?? '').trim() }))
      .filter((a) => a.answer.length > 0);

    if (answers.length === 0) {
      setActionError('Enter at least one answer before submitting.');
      return;
    }

    setBusyAction('answer');
    setActionError(null);
    setActionNotice(null);

    try {
      await apiFetch<DraftRecordItem>(`/inbox/drafts/${data.draft.id}/answer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      setActionNotice('Answers processed and draft updated.');
      notifyDraftsUpdated();
      await loadDraft();
    } catch (err) {
      handleError(err, 'Failed to submit answers.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApprove(options: { force?: boolean; note?: string }) {
    if (!data) return;
    setBusyAction('approve');
    setActionError(null);
    setActionNotice(null);

    try {
      const result = await apiFetch<{
        draft: DraftRecordItem;
        record: { id: number };
      }>(`/inbox/drafts/${data.draft.id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(options),
      });

      setShowForceModal(false);
      setForceNote('');
      setApprovedRecordId(result.record.id);
      setActionNotice('Draft approved and saved to records.');
      notifyDraftsUpdated();
      await loadDraft();
    } catch (err) {
      handleError(err, 'Failed to approve draft.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const reason = rejectReason.trim();
    if (!reason) {
      setActionError('A rejection reason is required.');
      return;
    }

    setBusyAction('reject');
    setActionError(null);
    setActionNotice(null);

    try {
      await apiFetch<DraftRecordItem>(`/inbox/drafts/${data.draft.id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      setShowRejectModal(false);
      setRejectReason('');
      setActionNotice('Draft rejected.');
      notifyDraftsUpdated();
      await loadDraft();
    } catch (err) {
      handleError(err, 'Failed to reject draft.');
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto flex max-w-6xl items-center gap-2 py-12 text-sm text-slate-600">
        <Spinner />
        Loading draft #{draftId}...
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link
          href="/inbox"
          className="inline-block text-sm font-medium text-[#0B1F4B] hover:underline"
        >
          ← Back to Inbox
        </Link>
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800"
        >
          {loadError ?? 'Draft not found.'}
        </div>
      </div>
    );
  }

  const { draft, message, other_drafts, resolved_questions } = data;
  const isReadOnly = draft.status === 'approved' || draft.status === 'rejected';
  const hasOpenQuestions = draft.questions.length > 0;
  const isBusy = busyAction !== null;

  const plotLookup = draft.lookups?.verified?.plot ?? null;
  const duesLookup = draft.lookups?.verified?.dues ?? null;
  const dealerLookup = draft.lookups?.verified?.dealer ?? null;
  const ownerOnFile =
    typeof draft.fields.details?.owner_on_file === 'string'
      ? draft.fields.details.owner_on_file
      : plotLookup?.found && plotLookup.owners && plotLookup.owners.length > 0
        ? plotLookup.owners.map((o) => `${o.name} (${o.phone})`).join(', ')
        : null;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/inbox"
            className="text-sm font-medium text-[#0B1F4B] hover:underline"
          >
            ← Inbox
          </Link>
          <h1 className="text-xl font-semibold text-slate-900">
            Draft #{draft.id}
          </h1>
          <StatusBadge status={draft.status} />
        </div>
      </div>

      {approvedRecordId && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>Approved and written to official records.</span>
          <Link
            href={`/records/${approvedRecordId}`}
            className="font-semibold text-emerald-900 underline"
          >
            View Record #{approvedRecordId} →
          </Link>
        </div>
      )}

      {actionNotice && !approvedRecordId && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {actionNotice}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left column: original message & sibling drafts */}
        <div className="space-y-4 lg:col-span-4">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Original message
            </h2>
            <dl className="mt-3 space-y-2 text-xs text-slate-600">
              <div className="flex justify-between gap-2">
                <dt className="font-medium text-slate-500">Channel</dt>
                <dd className="uppercase text-slate-800">{message.channel}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-medium text-slate-500">Sender</dt>
                <dd className="text-right text-slate-800">{message.sender}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-medium text-slate-500">Received</dt>
                <dd className="text-right text-slate-800">
                  {formatDateTime(message.received_at)}
                </dd>
              </div>
            </dl>

            {message.channel === 'voice' && (
              <div className="mt-4 space-y-3">
                <audio
                  controls
                  src={`/api/inbox/messages/${message.id}/media`}
                  className="w-full"
                />
                {message.text && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <span className="font-semibold text-slate-600">
                      Caption:
                    </span>{' '}
                    {message.text}
                  </div>
                )}
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Transcript (as heard)
                  </p>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm whitespace-pre-wrap text-slate-900">
                    {message.transcript || '(No transcript)'}
                  </div>
                </div>
              </div>
            )}

            {message.channel === 'image' && (
              <div className="mt-4 space-y-3">
                <img
                  src={`/api/inbox/messages/${message.id}/media`}
                  alt={`Attachment for message #${message.id}`}
                  className="max-h-80 w-full rounded-lg border border-slate-200 bg-slate-50 object-contain"
                />
                {message.text && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    <span className="font-semibold text-slate-600">
                      Caption:
                    </span>{' '}
                    {message.text}
                  </div>
                )}
                <div>
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Extracted text
                  </p>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm whitespace-pre-wrap text-slate-900">
                    {formatExtractedImageText(message.transcript)}
                  </div>
                </div>
              </div>
            )}

            {message.channel !== 'voice' && message.channel !== 'image' && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm whitespace-pre-wrap text-slate-900">
                {message.text || message.transcript || '(No message text)'}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
              Other drafts from this message
            </h2>
            {other_drafts.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No other drafts for this message.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {other_drafts.map((sibling) => (
                  <li key={sibling.id}>
                    <Link
                      href={`/review/${sibling.id}`}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 transition hover:border-[#0B1F4B] hover:bg-slate-100"
                    >
                      <span>
                        #{sibling.id} · {DEPARTMENT_LABELS[sibling.department]}
                      </span>
                      <StatusBadge status={sibling.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Right column: edit form, lookups, questions, flags, actions */}
        <div className="space-y-5 lg:col-span-8">
          {/* Department & reassign */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  Department
                </p>
                <p className="mt-0.5 text-lg font-semibold text-[#0B1F4B]">
                  {DEPARTMENT_LABELS[draft.department]}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="reassign-select"
                  className="text-xs font-medium text-slate-600"
                >
                  Move to another department
                </label>
                <select
                  id="reassign-select"
                  value={draft.department}
                  disabled={isReadOnly || isBusy}
                  onChange={(e) =>
                    void handleReassign(e.target.value as Department)
                  }
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-100"
                >
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {DEPARTMENT_LABELS[dept]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Editable form */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              Extracted fields
            </h2>

            <form onSubmit={handleSaveChanges} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="field-summary"
                  className="block text-sm font-medium text-slate-700"
                >
                  Summary
                </label>
                <textarea
                  id="field-summary"
                  rows={2}
                  value={summary}
                  disabled={isReadOnly || isBusy}
                  onChange={(e) => setSummary(e.target.value)}
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="field-plot"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Plot
                  </label>
                  <input
                    id="field-plot"
                    type="text"
                    value={plot}
                    disabled={isReadOnly || isBusy}
                    onChange={(e) => setPlot(e.target.value)}
                    placeholder="e.g. A-118"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="field-person"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Person name
                  </label>
                  <input
                    id="field-person"
                    type="text"
                    value={personName}
                    disabled={isReadOnly || isBusy}
                    onChange={(e) => setPersonName(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="field-phone"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Phone
                  </label>
                  <input
                    id="field-phone"
                    type="text"
                    value={phone}
                    disabled={isReadOnly || isBusy}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  />
                </div>

                <div>
                  <label
                    htmlFor="field-dealer"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Dealer
                  </label>
                  <input
                    id="field-dealer"
                    type="text"
                    value={dealer}
                    disabled={isReadOnly || isBusy}
                    onChange={(e) => setDealer(e.target.value)}
                    className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                  />
                </div>
              </div>

              {/* Amounts */}
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700">
                    Amounts
                  </span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setAmounts((prev) => [
                          ...prev,
                          { label: '', value: 0, unit: 'pkr' },
                        ])
                      }
                      className="text-xs font-medium text-[#0B1F4B] hover:underline"
                    >
                      + Add amount
                    </button>
                  )}
                </div>

                {amounts.length === 0 ? (
                  <p className="text-xs text-slate-500">No amounts recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {amounts.map((amt, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 gap-2 sm:grid-cols-12"
                      >
                        <input
                          type="text"
                          aria-label={`Amount label ${idx + 1}`}
                          value={amt.label}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setAmounts((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, label: e.target.value }
                                  : row,
                              ),
                            )
                          }
                          placeholder="Label"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-5 disabled:bg-slate-50"
                        />
                        <input
                          type="number"
                          aria-label={`Amount value ${idx + 1}`}
                          value={amt.value}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setAmounts((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, value: Number(e.target.value) }
                                  : row,
                              ),
                            )
                          }
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-3 disabled:bg-slate-50"
                        />
                        <select
                          aria-label={`Amount unit ${idx + 1}`}
                          value={amt.unit}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setAmounts((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      unit: e.target.value as AmountUnit,
                                    }
                                  : row,
                              ),
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm sm:col-span-3 disabled:bg-slate-50"
                        >
                          {AMOUNT_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                        {!isReadOnly && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setAmounts((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 sm:col-span-1"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Dates */}
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700">
                    Dates
                  </span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setDates((prev) => [
                          ...prev,
                          { label: '', iso: null, note: '' },
                        ])
                      }
                      className="text-xs font-medium text-[#0B1F4B] hover:underline"
                    >
                      + Add date
                    </button>
                  )}
                </div>

                {dates.length === 0 ? (
                  <p className="text-xs text-slate-500">No dates recorded.</p>
                ) : (
                  <div className="space-y-2">
                    {dates.map((d, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 gap-2 sm:grid-cols-12"
                      >
                        <input
                          type="text"
                          aria-label={`Date label ${idx + 1}`}
                          value={d.label}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setDates((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, label: e.target.value }
                                  : row,
                              ),
                            )
                          }
                          placeholder="Label"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-4 disabled:bg-slate-50"
                        />
                        <input
                          type="date"
                          aria-label={`Date ISO ${idx + 1}`}
                          value={d.iso ?? ''}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setDates((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, iso: e.target.value || null }
                                  : row,
                              ),
                            )
                          }
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-4 disabled:bg-slate-50"
                        />
                        <input
                          type="text"
                          aria-label={`Date note ${idx + 1}`}
                          value={d.note}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setDates((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, note: e.target.value }
                                  : row,
                              ),
                            )
                          }
                          placeholder="Note"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-3 disabled:bg-slate-50"
                        />
                        {!isReadOnly && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setDates((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 sm:col-span-1"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Details key/value */}
              <div className="space-y-2 border-t border-slate-200 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-700">
                    Other details
                  </span>
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setDetailRows((prev) => [
                          ...prev,
                          { key: '', value: '' },
                        ])
                      }
                      className="text-xs font-medium text-[#0B1F4B] hover:underline"
                    >
                      + Add detail
                    </button>
                  )}
                </div>

                {detailRows.length === 0 ? (
                  <p className="text-xs text-slate-500">No extra details.</p>
                ) : (
                  <div className="space-y-2">
                    {detailRows.map((row, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-1 gap-2 sm:grid-cols-12"
                      >
                        <input
                          type="text"
                          aria-label={`Detail key ${idx + 1}`}
                          value={row.key}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setDetailRows((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, key: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Key"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-5 disabled:bg-slate-50"
                        />
                        <input
                          type="text"
                          aria-label={`Detail value ${idx + 1}`}
                          value={row.value}
                          disabled={isReadOnly || isBusy}
                          onChange={(e) =>
                            setDetailRows((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, value: e.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Value"
                          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:col-span-6 disabled:bg-slate-50"
                        />
                        {!isReadOnly && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setDetailRows((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 sm:col-span-1"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {!isReadOnly && (
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F4B] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#09193D] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {busyAction === 'save' && <Spinner />}
                    Save changes
                  </button>
                </div>
              )}
            </form>
          </section>

          {/* System findings */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">
              System findings
            </h2>

            <div className="mt-3 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase text-slate-500">
                  Plot
                </p>
                {plotLookup?.found && plotLookup.plot ? (
                  <div className="mt-1 space-y-0.5 text-xs text-slate-800">
                    <p className="font-semibold text-slate-900">
                      {plotLookup.plot.label} ({plotLookup.plot.size_marla} marla)
                    </p>
                    <p>Status: {plotLookup.plot.status}</p>
                    <p>Price: {formatPkr(plotLookup.plot.price_pkr)}</p>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    No matching plot in system
                  </p>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase text-slate-500">
                  Owner on file
                </p>
                <p className="mt-1 text-xs text-slate-800">
                  {ownerOnFile ?? 'None on file'}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium uppercase text-slate-500">
                  Dealer lookup
                </p>
                {dealerLookup && dealerLookup.matches.length > 0 ? (
                  <ul className="mt-1 space-y-1 text-xs text-slate-800">
                    {dealerLookup.matches.map((d) => (
                      <li key={d.id}>
                        <span className="font-medium">{d.agency}</span> (
                        {d.contact_person}, {d.phone})
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-slate-500">
                    {draft.fields.dealer
                      ? `Not registered (${draft.fields.dealer})`
                      : 'No dealer specified'}
                  </p>
                )}
              </div>
            </div>

            {duesLookup?.found && duesLookup.installments && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-medium uppercase text-slate-500">
                  Installments &amp; dues ({duesLookup.overdue_count ?? 0}{' '}
                  overdue · {formatPkr(duesLookup.total_unpaid_pkr ?? 0)} unpaid)
                </p>
                {duesLookup.installments.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No installments scheduled.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-xs">
                      <thead className="bg-slate-50 text-left font-medium text-slate-600">
                        <tr>
                          <th className="px-3 py-2">Due date</th>
                          <th className="px-3 py-2">Amount</th>
                          <th className="px-3 py-2">Paid date</th>
                          <th className="px-3 py-2">Late fee</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white text-slate-800">
                        {duesLookup.installments.map((inst) => (
                          <tr key={inst.id}>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {inst.due_date}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {formatPkr(inst.amount_pkr)}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {inst.paid_date ?? 'Unpaid'}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {formatPkr(inst.late_fee_pkr)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Questions */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Questions</h2>

            {draft.questions.length === 0 && resolved_questions.length === 0 && (
              <p className="mt-2 text-xs text-slate-500">
                No follow-up questions.
              </p>
            )}

            {draft.questions.length > 0 && (
              <form onSubmit={handleSubmitAnswers} className="mt-3 space-y-3">
                {draft.questions.map((question) => (
                  <div key={question}>
                    <label className="block text-sm font-medium text-slate-800">
                      {question}
                    </label>
                    <input
                      type="text"
                      value={answerMap[question] ?? ''}
                      disabled={isReadOnly || isBusy}
                      onChange={(e) =>
                        setAnswerMap((prev) => ({
                          ...prev,
                          [question]: e.target.value,
                        }))
                      }
                      placeholder="Type answer..."
                      className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
                    />
                  </div>
                ))}

                {!isReadOnly && (
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F4B] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#09193D] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {busyAction === 'answer' && <Spinner />}
                      {busyAction === 'answer'
                        ? 'Submitting answers...'
                        : 'Submit answers'}
                    </button>
                  </div>
                )}
              </form>
            )}

            {resolved_questions.length > 0 && (
              <ul className="mt-4 space-y-2 border-t border-slate-200 pt-3">
                {resolved_questions.map((item, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs text-emerald-800"
                  >
                    <span className="font-bold">✓</span>
                    <div>
                      <span className="font-medium">{item.question}</span>
                      <span className="text-slate-600"> — {item.answer}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Flags */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-slate-900">Flags</h2>
            {draft.flags.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">No flags raised.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {draft.flags.map((flag, idx) => (
                  <li
                    key={idx}
                    className={`rounded-lg border px-3 py-2 text-xs font-medium ${getFlagStyle(flag)}`}
                  >
                    {flag}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Action bar */}
          {!isReadOnly && (
            <section className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setActionError(null);
                  setShowRejectModal(true);
                }}
                className="rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Reject
              </button>

              {hasOpenQuestions ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setActionError(null);
                    setShowForceModal(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F4B] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#09193D] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busyAction === 'approve' && <Spinner />}
                  Approve anyway
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleApprove({})}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F4B] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#09193D] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busyAction === 'approve' && <Spinner />}
                  Approve
                </button>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Reject modal */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <h3 className="text-base font-semibold text-slate-900">
              Reject draft #{draft.id}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Provide a reason for rejecting this draft. No record will be
              created.
            </p>
            <form onSubmit={handleReject} className="mt-4 space-y-4">
              <textarea
                rows={3}
                required
                value={rejectReason}
                disabled={isBusy}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Reason for rejection..."
                className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setShowRejectModal(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
                >
                  {busyAction === 'reject' && <Spinner />}
                  Confirm reject
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Force approve modal */}
      {showForceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-lg">
            <h3 className="text-base font-semibold text-slate-900">
              Approve with open questions
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              There are {draft.questions.length} open question(s). Enter an
              approval note to force-approve this draft.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!forceNote.trim()) {
                  setActionError('A note is required to approve anyway.');
                  return;
                }
                void handleApprove({ force: true, note: forceNote.trim() });
              }}
              className="mt-4 space-y-4"
            >
              <textarea
                rows={3}
                required
                value={forceNote}
                disabled={isBusy}
                onChange={(e) => setForceNote(e.target.value)}
                placeholder="Approval note..."
                className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setShowForceModal(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F4B] px-4 py-1.5 text-sm font-medium text-white hover:bg-[#09193D] disabled:opacity-60"
                >
                  {busyAction === 'approve' && <Spinner />}
                  Approve anyway
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
