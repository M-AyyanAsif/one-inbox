'use client';

import { healthResponseSchema } from '@one-inbox/shared';
import { useEffect, useState } from 'react';

type HealthState =
  | { status: 'loading' }
  | { status: 'ok' }
  | { status: 'error'; message: string };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export function HealthStatus() {
  const [state, setState] = useState<HealthState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function checkHealth() {
      try {
        const res = await fetch(`${API_URL}/health`, { cache: 'no-store' });
        const json: unknown = await res.json();
        const parsed = healthResponseSchema.safeParse(json);

        if (cancelled) return;

        if (!parsed.success) {
          setState({ status: 'error', message: 'Invalid health response' });
          return;
        }

        if (res.ok && parsed.data.ok) {
          setState({ status: 'ok' });
        } else {
          setState({
            status: 'error',
            message: parsed.data.error ?? `HTTP ${res.status}`,
          });
        }
      } catch (err) {
        if (cancelled) return;
        setState({
          status: 'error',
          message: err instanceof Error ? err.message : 'Failed to reach API',
        });
      }
    }

    void checkHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === 'loading') {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
        Checking API health...
      </div>
    );
  }

  if (state.status === 'ok') {
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
        API OK
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      API Error: {state.message}
    </div>
  );
}
