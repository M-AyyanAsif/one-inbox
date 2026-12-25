import { AppShell } from '../../components/app-shell';
import { InboxView } from '../../components/inbox-view';
import { requireUser } from '../../lib/auth';

export const dynamic = 'force-dynamic';

export default async function InboxPage() {
  const user = await requireUser();

  return (
    <AppShell user={user}>
      <InboxView user={user} />
    </AppShell>
  );
}
