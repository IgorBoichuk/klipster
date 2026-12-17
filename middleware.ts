import { NextResponse, type NextRequest } from 'next/server';

const SESSION_COOKIE = 'store_admin';

// Адреса сторінки для серверного макета (src/app/layout.tsx): поки магазин не встановлено,
// він веде всі сторінки на майстер установки /install
const withPathname = (request: NextRequest) => {
	const headers = new Headers(request.headers);
	headers.set('x-pathname', request.nextUrl.pathname);
	return NextResponse.next({ request: { headers } });
};

// Без cookie сесії сторінки адмінки ведуть на вхід. Саму сесію (у базі) перевіряє API адмінки,
// тож навіть з підробленим cookie сторінки не отримають жодних даних
export function middleware(request: NextRequest) {
	const { pathname, search } = request.nextUrl;
	const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/') || pathname.startsWith('/api/admin/');
	if (!isAdmin || pathname === '/admin/login' || pathname === '/api/admin/login') return withPathname(request);
	if (request.cookies.get(SESSION_COOKIE)?.value) return withPathname(request);

	if (pathname.startsWith('/api/')) {
		return NextResponse.json({ error: 'Потрібно увійти в адмінку' }, { status: 401 });
	}
	const url = request.nextUrl.clone();
	url.pathname = '/admin/login';
	url.search = `?next=${encodeURIComponent(pathname + search)}`;
	return NextResponse.redirect(url);
}

export const config = {
	// Усе, крім статичних файлів збірки й картинок
	matcher: ['/((?!_next/static|_next/image|images/|uploads/|favicon|apple-touch-icon|logo/).*)'],
};
