import { AppShell } from '../../../components/app-shell';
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
      <div className="mx-auto max-w-4xl">
        <h1 className="text-xl font-semibold text-slate-900">
          Review Draft #{id}
        </h1>
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
          Draft review workspace placeholder for item {id}.
        </div>
      </div>
    </AppShell>
  );
}
