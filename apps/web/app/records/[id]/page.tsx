import { AppShell } from '../../../components/app-shell';
import { RecordDetailView } from '../../../components/record-detail-view';
import { requireUser } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

interface RecordDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function RecordDetailPage({
  params,
}: RecordDetailPageProps) {
  const user = await requireUser();
  const { id } = await params;

  return (
    <AppShell user={user}>
      <RecordDetailView recordId={id} />
    </AppShell>
  );
}
