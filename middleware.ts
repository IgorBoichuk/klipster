import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE = 'klip_admin';

// Без cookie сесії сторінки адмінки ведуть на вхід. Саму сесію (у базі) перевіряє API адмінки,
// тож навіть з підробленим cookie сторінки не отримають жодних даних
export function middleware(request: NextRequest) {
	const { pathname, search } = request.nextUrl;
	if (pathname === '/admin/login' || pathname === '/api/admin/login') return NextResponse.next();
	if (request.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();

	if (pathname.startsWith('/api/')) {
		return NextResponse.json({ error: 'Потрібно увійти в адмінку' }, { status: 401 });
	}
	const url = request.nextUrl.clone();
	url.pathname = '/admin/login';
	url.search = `?next=${encodeURIComponent(pathname + search)}`;
	return NextResponse.redirect(url);
}

export const config = {
	matcher: ['/admin', '/admin/:path*', '/api/admin/:path*'],
};
