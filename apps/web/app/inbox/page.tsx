import { AppShell } from '../../components/app-shell';
import { requireUser } from '../../lib/auth';

export const dynamic = 'force-dynamic';

export default async function InboxPage() {
  const user = await requireUser();

  return (
    <AppShell user={user}>
      <div className="mx-auto max-w-4xl">
        <h1 className="text-xl font-semibold text-slate-900">Inbox</h1>
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          No messages yet. Incoming messages and drafts will appear here.
        </div>
      </div>
    </AppShell>
  );
}
