import { NextResponse, type NextRequest } from 'next/server';

/**
 * The app is a single page, so a cached copy of it can keep a phone on an old
 * build for days. Every HTML response is served fresh; hashed /_next assets
 * keep their own long cache.
 */
export function middleware(req: NextRequest) {
  const res = NextResponse.next();
  const accept = req.headers.get('accept') || '';
  if (req.method === 'GET' && accept.includes('text/html')) {
    res.headers.set('Cache-Control', 'no-store, max-age=0, must-revalidate');
  }
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon-|apple-icon).*)'],
};
