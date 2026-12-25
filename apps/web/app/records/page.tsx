import { AppShell } from '../../components/app-shell';
import { RecordsView } from '../../components/records-view';
import { requireUser } from '../../lib/auth';

export const dynamic = 'force-dynamic';

export default async function RecordsPage() {
  const user = await requireUser();

  return (
    <AppShell user={user}>
      <RecordsView user={user} />
    </AppShell>
  );
}
