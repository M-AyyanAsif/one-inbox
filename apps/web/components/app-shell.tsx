'use client';

import { DEPARTMENT_LABELS, type AuthUser } from '@one-inbox/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  apiFetch,
  DRAFTS_UPDATED_EVENT,
  UnauthorizedError,
  type DraftRecordItem,
} from '../lib/api';

interface AppShellProps {
  user: AuthUser;
  children: ReactNode;
}

const NAV_ITEMS = [
  { href: '/inbox', label: 'Inbox' },
  { href: '/records', label: 'Records' },
] as const;

export function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [openDraftCount, setOpenDraftCount] = useState<number | null>(null);

  const departmentLabel = user.department
    ? DEPARTMENT_LABELS[user.department]
    : 'All Departments (Admin)';

  const loadDraftBadgeCount = useCallback(async () => {
    try {
      const drafts = await apiFetch<DraftRecordItem[]>('/inbox/drafts');
      const count = drafts.filter(
        (d) => d.status === 'pending' || d.status === 'needs_answer',
      ).length;
      setOpenDraftCount(count);
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        router.replace('/login');
        router.refresh();
      }
    }
  }, [router]);

  useEffect(() => {
    void loadDraftBadgeCount();

    const handleUpdated = () => {
      void loadDraftBadgeCount();
    };
    window.addEventListener(DRAFTS_UPDATED_EVENT, handleUpdated);
    return () => {
      window.removeEventListener(DRAFTS_UPDATED_EVENT, handleUpdated);
    };
  }, [loadDraftBadgeCount, pathname]);

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok && response.status !== 401) {
        setLogoutError('Logout failed. Please try again.');
        return;
      }
      router.replace('/login');
      router.refresh();
    } catch {
      setLogoutError('Network error while logging out.');
    } finally {
      setLoggingOut(false);
    }
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="border-b border-slate-200 px-4 py-4">
          <p className="text-lg font-bold tracking-tight text-[#0B1F4B]">
            One Inbox
          </p>
          <p className="text-xs text-slate-500">Housing Society Workspace</p>
        </div>

        <nav className="space-y-1 p-3" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            const showInboxBadge =
              item.href === '/inbox' &&
              openDraftCount !== null &&
              openDraftCount > 0;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? 'bg-[#0B1F4B] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>{item.label}</span>
                {showInboxBadge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {openDraftCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-200 p-4">
        <div className="mb-3">
          <p className="text-sm font-medium text-slate-900">{user.name}</p>
          <p className="text-xs text-slate-600">{departmentLabel}</p>
        </div>

        {logoutError && (
          <p className="mb-2 text-xs text-red-600" role="alert">
            {logoutError}
          </p>
        )}

        <button
          type="button"
          onClick={handleLogout}
          disabled={loggingOut}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loggingOut ? 'Signing out...' : 'Logout'}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 md:flex">
      {/* Mobile top bar */}
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
        <div>
          <p className="text-sm font-bold text-[#0B1F4B]">One Inbox</p>
          <p className="text-xs text-slate-500">
            {user.name}
            {openDraftCount !== null && openDraftCount > 0
              ? ` · ${openDraftCount} open`
              : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMenuOpen((open) => !open)}
          aria-expanded={menuOpen}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700"
        >
          {menuOpen ? 'Close' : 'Menu'}
        </button>
      </header>

      {/* Mobile drawer */}
      {menuOpen && (
        <aside className="border-b border-slate-200 bg-white md:hidden">
          {sidebarContent}
        </aside>
      )}

      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white md:block">
        {sidebarContent}
      </aside>

      <main className="flex-1 p-4 sm:p-6">{children}</main>
    </div>
  );
}
