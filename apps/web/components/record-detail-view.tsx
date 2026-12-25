'use client';

import { DEPARTMENT_LABELS } from '@one-inbox/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  apiFetch,
  ApiRequestError,
  formatDateTime,
  formatPkr,
  UnauthorizedError,
  type ApprovedRecordItem,
} from '../lib/api';
import { Spinner } from './status-badge';

export function RecordDetailView({ recordId }: { recordId: string }) {
  const router = useRouter();
  const [record, setRecord] = useState<ApprovedRecordItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRecord = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<ApprovedRecordItem>(`/records/${recordId}`);
      setRecord(data);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
        return;
      }
      setError(
        err instanceof ApiRequestError
          ? `${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Failed to load record.',
      );
    } finally {
      setLoading(false);
    }
  }, [recordId, router]);

  useEffect(() => {
    void loadRecord();
  }, [loadRecord]);

  if (loading) {
    return (
      <div className="mx-auto flex max-w-4xl items-center gap-2 py-12 text-sm text-slate-600">
        <Spinner />
        Loading record #{recordId}...
      </div>
    );
  }

  if (error || !record) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Link
          href="/records"
          className="inline-block text-sm font-medium text-[#0B1F4B] hover:underline"
        >
          ← Back to Records
        </Link>
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800"
        >
          {error ?? 'Record not found.'}
        </div>
      </div>
    );
  }

  const detailEntries = Object.entries(record.data.details ?? {});

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/records"
            className="text-sm font-medium text-[#0B1F4B] hover:underline"
          >
            ← Records
          </Link>
          <h1 className="text-xl font-semibold text-slate-900">
            Record #{record.id}
          </h1>
          <span className="rounded-full border border-emerald-200 bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
            {DEPARTMENT_LABELS[record.department]}
          </span>
        </div>

        <Link
          href={`/review/${record.draft_id}`}
          className="text-xs font-medium text-[#0B1F4B] hover:underline"
        >
          View source draft #{record.draft_id} →
        </Link>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="grid grid-cols-1 gap-4 border-b border-slate-200 pb-4 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Approved by
            </p>
            <p className="mt-0.5 font-medium text-slate-900">
              {record.approved_by_name}
            </p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Approved at
            </p>
            <p className="mt-0.5 font-medium text-slate-900">
              {formatDateTime(record.approved_at)}
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-5 text-sm">
          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Summary
            </p>
            <p className="mt-1 text-slate-900">{record.data.summary}</p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Plot
              </p>
              <p className="mt-0.5 text-slate-900">{record.data.plot ?? '—'}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Person name
              </p>
              <p className="mt-0.5 text-slate-900">
                {record.data.personName ?? '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Phone
              </p>
              <p className="mt-0.5 text-slate-900">
                {record.data.phone ?? '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">
                Dealer
              </p>
              <p className="mt-0.5 text-slate-900">
                {record.data.dealer ?? '—'}
              </p>
            </div>
          </div>

          {record.data.approval_note && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <span className="font-semibold">Approval note:</span>{' '}
              {record.data.approval_note}
            </div>
          )}

          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Amounts
            </p>
            {!record.data.amounts || record.data.amounts.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">None</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {record.data.amounts.map((a, idx) => (
                  <li
                    key={idx}
                    className="flex justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-700">
                      {a.label}
                    </span>
                    <span className="text-slate-900">
                      {typeof a.amount_pkr === 'number'
                        ? formatPkr(a.amount_pkr)
                        : `${a.value} ${a.unit}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Dates
            </p>
            {!record.data.dates || record.data.dates.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">None</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {record.data.dates.map((d, idx) => (
                  <li
                    key={idx}
                    className="flex flex-wrap justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-700">
                      {d.label}
                    </span>
                    <span className="text-slate-900">
                      {d.iso ?? 'Unspecified'}
                      {d.note ? ` (${d.note})` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="text-xs font-medium uppercase text-slate-500">
              Details
            </p>
            {detailEntries.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">None</p>
            ) : (
              <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {detailEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <dt className="font-medium text-slate-500">{key}</dt>
                    <dd className="mt-0.5 text-slate-900">
                      {value === null || value === undefined
                        ? '—'
                        : String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
