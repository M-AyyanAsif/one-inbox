'use client';

import {
  DEPARTMENTS,
  DEPARTMENT_LABELS,
  type AuthUser,
  type Department,
  type DraftStatus,
  type MessageChannel,
} from '@one-inbox/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  apiFetch,
  ApiRequestError,
  formatDateTime,
  notifyDraftsUpdated,
  UnauthorizedError,
  type InboxMessageDraftChip,
  type InboxMessageItem,
} from '../lib/api';
import { SAMPLE_MESSAGES } from '../lib/samples';
import { Spinner, StatusBadge } from './status-badge';

type StatusFilter = 'all' | DraftStatus;

const STATUS_TABS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'needs_answer', label: 'Needs answer' },
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
];

function ChannelIcon({ channel }: { channel: MessageChannel }) {
  switch (channel) {
    case 'whatsapp':
      return (
        <span
          title="WhatsApp"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
          </svg>
        </span>
      );
    case 'sms':
      return (
        <span
          title="SMS"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </span>
      );
    case 'email':
      return (
        <span
          title="Email"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            className="h-4 w-4"
            aria-hidden="true"
          >
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
          </svg>
        </span>
      );
    default:
      return (
        <span
          title={channel}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs font-semibold uppercase text-slate-700"
        >
          {channel.slice(0, 2)}
        </span>
      );
  }
}

export function InboxView({ user }: { user: AuthUser }) {
  const router = useRouter();
  const [channel, setChannel] = useState<'whatsapp' | 'sms' | 'email'>(
    'whatsapp',
  );
  const [sender, setSender] = useState('');
  const [text, setText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdDrafts, setCreatedDrafts] = useState<
    InboxMessageDraftChip[] | null
  >(null);

  const [messages, setMessages] = useState<InboxMessageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [departmentFilter, setDepartmentFilter] = useState<'all' | Department>(
    'all',
  );

  const fetchMessages = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await apiFetch<InboxMessageItem[]>('/inbox/messages');
      setMessages(data);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
        return;
      }
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load inbox messages.',
      );
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void fetchMessages();
  }, [fetchMessages]);

  async function handleProcess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(null);
    setCreatedDrafts(null);

    const trimmedText = text.trim();
    if (!trimmedText) {
      setSubmitError('Please enter a message before processing.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        channel,
        text: trimmedText,
        ...(sender.trim() ? { sender: sender.trim() } : {}),
      };
      const result = await apiFetch<{ drafts: InboxMessageDraftChip[] }>(
        '/inbox/messages',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );

      setText('');
      setSender('');
      setCreatedDrafts(result.drafts);
      notifyDraftsUpdated();
      await fetchMessages();
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
        return;
      }
      setSubmitError(
        err instanceof ApiRequestError
          ? `${err.status}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Failed to process message.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const filteredMessages = useMemo(() => {
    return messages
      .map((msg) => {
        const matchingDrafts = msg.drafts.filter((d) => {
          const statusMatch =
            statusFilter === 'all' || d.status === statusFilter;
          const deptMatch =
            user.role !== 'admin' ||
            departmentFilter === 'all' ||
            d.department === departmentFilter;
          return statusMatch && deptMatch;
        });
        return { ...msg, matchingDrafts };
      })
      .filter((msg) => {
        if (statusFilter === 'all' && departmentFilter === 'all') {
          return true;
        }
        return msg.matchingDrafts.length > 0;
      });
  }, [messages, statusFilter, departmentFilter, user.role]);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Inbox</h1>
          <p className="text-sm text-slate-600">
            Ingest incoming messages and review generated department drafts.
          </p>
        </div>
      </div>

      {/* New message card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="text-base font-semibold text-slate-900">New message</h2>

        <form onSubmit={handleProcess} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="channel"
                className="block text-sm font-medium text-slate-700"
              >
                Channel
              </label>
              <select
                id="channel"
                value={channel}
                disabled={submitting}
                onChange={(e) =>
                  setChannel(e.target.value as 'whatsapp' | 'sms' | 'email')
                }
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="sender"
                className="block text-sm font-medium text-slate-700"
              >
                Sender <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                id="sender"
                type="text"
                value={sender}
                disabled={submitting}
                onChange={(e) => setSender(e.target.value)}
                placeholder="e.g. +92-300-5550133 or dealer name"
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="message-text"
              className="block text-sm font-medium text-slate-700"
            >
              Message
            </label>
            <textarea
              id="message-text"
              rows={4}
              value={text}
              disabled={submitting}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste WhatsApp, SMS, or email text in English or Roman Urdu..."
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:border-[#0B1F4B] focus:outline-none disabled:bg-slate-50"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500">
              Fill sample:
            </span>
            {SAMPLE_MESSAGES.map((sample) => (
              <button
                key={sample.label}
                type="button"
                disabled={submitting}
                onClick={() => {
                  setChannel(sample.channel);
                  setSender(sample.sender);
                  setText(sample.text);
                  setSubmitError(null);
                  setCreatedDrafts(null);
                }}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
              >
                {sample.label}
              </button>
            ))}
          </div>

          {/* Reserved upload area for voice & image */}
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-500">
            <span className="font-medium text-slate-700">
              Voice notes &amp; deposit slip images:
            </span>{' '}
            Voice and image upload will be added in a later step.
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {submitError}
            </div>
          )}

          {createdDrafts !== null && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-900">
              {createdDrafts.length === 0 ? (
                <p>Processed message, but no drafts were created.</p>
              ) : (
                <ul className="space-y-1.5">
                  {createdDrafts.map((draft) => {
                    const deptLabel = DEPARTMENT_LABELS[draft.department];
                    const canOpen =
                      user.role === 'admin' ||
                      user.department === draft.department;

                    return (
                      <li
                        key={draft.id}
                        className="flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{deptLabel}</span>
                          <StatusBadge status={draft.status} />
                        </div>
                        {canOpen ? (
                          <Link
                            href={`/review/${draft.id}`}
                            className="text-xs font-semibold text-[#0B1F4B] underline hover:text-[#09193D]"
                          >
                            Review draft #{draft.id} →
                          </Link>
                        ) : (
                          <span className="text-xs text-slate-600">
                            Sent to {deptLabel}. You can&apos;t open it from
                            this account.
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0B1F4B] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#09193D] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Spinner />}
              {submitting ? 'Processing...' : 'Process'}
            </button>
          </div>
        </form>
      </section>

      {/* Messages and drafts list */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">Messages</h2>
          <div className="flex flex-wrap items-center gap-2">
            {user.role === 'admin' && (
              <select
                aria-label="Filter by department"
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
              onClick={() => void fetchMessages()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
            >
              {loading && <Spinner className="h-3.5 w-3.5" />}
              Refresh
            </button>
          </div>
        </div>

        {/* Filter tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                onClick={() => setStatusFilter(tab.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-[#0B1F4B] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="mt-4">
          {loading && (
            <div className="flex items-center gap-2 py-8 text-sm text-slate-500">
              <Spinner />
              Loading messages...
            </div>
          )}

          {!loading && loadError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {loadError}
            </div>
          )}

          {!loading && !loadError && filteredMessages.length === 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
              No messages match the selected filters.
            </div>
          )}

          {!loading && !loadError && filteredMessages.length > 0 && (
            <ul className="divide-y divide-slate-200">
              {filteredMessages.map((msg) => (
                <li key={msg.id} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-start gap-3">
                    <ChannelIcon channel={msg.channel} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
                          {msg.channel}
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatDateTime(msg.received_at)}
                        </span>
                      </div>

                      <p className="mt-1 text-sm text-slate-900">
                        {msg.short_text || '(No text)'}
                      </p>

                      <div className="mt-2.5 flex flex-wrap gap-2">
                        {msg.matchingDrafts.length === 0 ? (
                          <span className="text-xs text-slate-400">
                            No drafts generated
                          </span>
                        ) : (
                          msg.matchingDrafts.map((chip) => (
                            <Link
                              key={chip.id}
                              href={`/review/${chip.id}`}
                              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 transition hover:border-[#0B1F4B] hover:bg-slate-100"
                            >
                              <span>{DEPARTMENT_LABELS[chip.department]}</span>
                              <StatusBadge status={chip.status} />
                            </Link>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
