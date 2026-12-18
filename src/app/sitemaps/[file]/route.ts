import { buildSitemapFile } from '@/server/sitemap';
import { getBaseUrl } from '@/server/siteSettings';

// https://сайт/sitemaps/pages.xml, categories.xml, products-1.xml… — частини sitemap
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
	const { file } = await params;
	const body = await buildSitemapFile(file, await getBaseUrl());
	if (body === null) return new Response('Not found', { status: 404 });
	return new Response(body, {
		headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Robots-Tag': 'noindex' },
	});
}
