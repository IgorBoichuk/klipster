import { buildSitemapIndex } from '@/server/sitemap';
import { getBaseUrl } from '@/server/siteSettings';

// https://сайт/sitemap.xml — індекс частин sitemap (див. src/server/sitemap.ts)
export const dynamic = 'force-dynamic';

export async function GET() {
	const body = await buildSitemapIndex(await getBaseUrl());
	return new Response(body, {
		headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Robots-Tag': 'noindex' },
	});
}
