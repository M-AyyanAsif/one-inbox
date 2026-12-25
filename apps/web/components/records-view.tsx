'use client';

import {
  DEPARTMENTS,
  DEPARTMENT_LABELS,
  type AuthUser,
  type Department,
} from '@one-inbox/shared';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  apiFetch,
  ApiRequestError,
  formatDateTime,
  UnauthorizedError,
  type ApprovedRecordItem,
} from '../lib/api';
import { Spinner } from './status-badge';

export function RecordsView({ user }: { user: AuthUser }) {
  const router = useRouter();
  const [records, setRecords] = useState<ApprovedRecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [departmentFilter, setDepartmentFilter] = useState<'all' | Department>(
    'all',
  );

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<ApprovedRecordItem[]>('/records');
      setRecords(data);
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
            : 'Failed to load records.',
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const filtered = useMemo(() => {
    if (user.role !== 'admin' || departmentFilter === 'all') {
      return records;
    }
    return records.filter((r) => r.department === departmentFilter);
  }, [records, user.role, departmentFilter]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Records</h1>
          <p className="text-sm text-slate-600">
            Approved entries committed by department staff.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.role === 'admin' && (
            <select
              aria-label="Filter records by department"
              value={departmentFilter}
              onChange={(e) =>
                setDepartmentFilter(e.target.value as 'all' | Department)
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-[#0B1F4B] focus:outline-none"
            >
              <option value="all">All departments</option>
              {DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {DEPARTMENT_LABELS[dept]}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => void loadRecords()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
          >
            {loading && <Spinner className="h-3.5 w-3.5" />}
            Refresh
          </button>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {loading && (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
            <Spinner />
            Loading records...
          </div>
        )}

        {!loading && error && (
          <div
            role="alert"
            className="m-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        {!loading && !error && filtered.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            No approved records yet.
          </div>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Plot</th>
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3">Approved by</th>
                  <th className="px-4 py-3">Approved at</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white text-slate-800">
                {filtered.map((rec) => (
                  <tr
                    key={rec.id}
                    onClick={() => router.push(`/records/${rec.id}`)}
                    className="cursor-pointer transition hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-medium whitespace-nowrap text-[#0B1F4B]">
                      {DEPARTMENT_LABELS[rec.department]}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {rec.data.plot ?? '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {rec.data.personName ?? '—'}
                    </td>
                    <td className="max-w-md px-4 py-3">
                      <p className="line-clamp-2 text-slate-700">
                        {rec.data.summary || '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {rec.approved_by_name}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">
                      {formatDateTime(rec.approved_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
