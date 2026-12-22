import { NextResponse, type NextRequest } from 'next/server';

const AUTH_COOKIE_NAME = 'one_inbox_token';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === '/login') {
    return NextResponse.next();
  }

  const hasToken = Boolean(request.cookies.get(AUTH_COOKIE_NAME)?.value);
  if (!hasToken) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
