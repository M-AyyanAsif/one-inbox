import { authUserSchema, type AuthUser } from '@one-inbox/shared';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

const AUTH_COOKIE_NAME = 'one_inbox_token';

/**
 * Verifies the session cookie with the API and redirects to /login if invalid.
 */
export async function requireUser(): Promise<AuthUser> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    redirect('/login');
  }

  const apiUrl = (process.env.API_URL ?? 'http://localhost:3001').replace(
    /\/+$/,
    '',
  );

  let response: Response;
  try {
    response = await fetch(`${apiUrl}/auth/me`, {
      headers: {
        cookie: `${AUTH_COOKIE_NAME}=${token}`,
      },
      cache: 'no-store',
    });
  } catch {
    redirect('/login');
  }

  if (!response.ok) {
    redirect('/login');
  }

  const json: unknown = await response.json();
  const parsed = authUserSchema.safeParse(json);
  if (!parsed.success) {
    redirect('/login');
  }

  return parsed.data;
}
