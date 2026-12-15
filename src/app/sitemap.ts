import type { MetadataRoute } from 'next';
import { getSitemapEntries } from '@/server/catalog';
import { getPublishedPages } from '@/server/pages';
import { getBaseUrl } from '@/server/siteSettings';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
	const [baseUrl, entries, pages] = await Promise.all([getBaseUrl(), getSitemapEntries(), getPublishedPages()]);
	return [
		{ url: `${baseUrl}/`, changeFrequency: 'daily', priority: 1 },
		{ url: `${baseUrl}/categories`, changeFrequency: 'weekly', priority: 0.8 },
		...pages.map(page => ({ url: `${baseUrl}/${page.slug}`, lastModified: page.updatedAt ?? undefined, priority: 0.5 })),
		...entries.categories.map(entry => ({ url: `${baseUrl}${entry.url}`, changeFrequency: 'weekly' as const, priority: 0.7 })),
		...entries.products.map(entry => ({ url: `${baseUrl}${entry.url}`, lastModified: entry.lastModified, priority: 0.6 })),
	];
}
