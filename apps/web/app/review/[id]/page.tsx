import { AppShell } from '../../../components/app-shell';
import { ReviewView } from '../../../components/review-view';
import { requireUser } from '../../../lib/auth';

export const dynamic = 'force-dynamic';

interface ReviewPageProps {
  params: Promise<{ id: string }>;
}

export default async function ReviewPage({ params }: ReviewPageProps) {
  const user = await requireUser();
  const { id } = await params;

  return (
    <AppShell user={user}>
      <ReviewView draftId={id} user={user} />
    </AppShell>
  );
}
