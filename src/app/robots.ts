import type { MetadataRoute } from 'next';
import { getBaseUrl } from '@/server/siteSettings';

export const dynamic = 'force-dynamic';

export default async function robots(): Promise<MetadataRoute.Robots> {
	const baseUrl = await getBaseUrl();
	return {
		rules: { userAgent: '*', allow: '/', disallow: ['/admin', '/api/', '/checkout', '/search'] },
		sitemap: `${baseUrl}/sitemap.xml`,
	};
}
