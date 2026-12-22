import { HealthStatus } from '../components/health-status';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold tracking-tight">One Inbox</h1>
      <HealthStatus />
    </main>
  );
}
