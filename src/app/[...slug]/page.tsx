import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { getPublicPage } from '@/server/pages';
import { renderPageBlocks } from '@/server/pageContent';
import { plainText } from '@/server/seo';
import { getSiteSettings } from '@/server/siteSettings';
import { resolveLegacyUrl } from '@/server/catalog';
import { SectionTitle } from '@/shared/SectionTitle';
import { SocialsContacts } from '@/shared/SocialsContacts';
import { Requisites } from '@/shared/Requisites';
import { safeDecode } from '@/config';

type SearchParams = Record<string, string | string[] | undefined>;

interface PageProps {
	params: Promise<{ slug: string[] }>;
	searchParams: Promise<SearchParams>;
}

// Сторінки з адмінки мають адресу з одного сегмента: /delivery, /contacts, /about …
const loadPage = cache(async (segments: string[]) => (segments.length === 1 ? getPublicPage(segments[0]) : null));

const segmentsOf = async (params: PageProps['params']) => (await params).slug.map(safeDecode);

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
	const page = await loadPage(await segmentsOf(params));
	if (!page) return {};
	const settings = await getSiteSettings();
	const description = page.metaDescription || plainText(page.content.replace(/\[(contacts|requisites)\]/g, ''));
	return {
		title: page.metaTitle ? { absolute: page.metaTitle } : page.title,
		description: description || undefined,
		alternates: { canonical: `/${page.slug}` },
		openGraph: { type: 'website', title: page.metaTitle || page.title, description, url: `/${page.slug}`, siteName: settings.companyName },
	};
}

export default async function SitePageRoute({ params, searchParams }: PageProps) {
	const segments = await segmentsOf(params);
	const page = await loadPage(segments);

	if (!page) {
		// Старі адреси OpenCart (genox.com.ua) — постійний редирект 301/308 на нові
		const query = Object.fromEntries(
			Object.entries(await searchParams).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])
		);
		const target = await resolveLegacyUrl(segments, query);
		if (target) permanentRedirect(target);
		notFound();
	}

	const settings = await getSiteSettings();
	const blocks = renderPageBlocks(page.content, settings);

	return (
		<div className='pb-10 3xl:text-xl'>
			<SectionTitle as='h1' title={page.title} />
			<div className='grid gap-4'>
				{blocks.map((block, index) =>
					block.type === 'html' ? (
						<div key={index} className='product-description' dangerouslySetInnerHTML={{ __html: block.html }} />
					) : block.type === 'contacts' ? (
						<div key={index} className='border rounded-xl'>
							<SocialsContacts settings={settings} />
						</div>
					) : (
						<div key={index} className='max-w-3xl'>
							<Requisites purpose='За автотовари (або «Оплата замовлення №…» — номер буде після оформлення)' />
						</div>
					)
				)}
			</div>
		</div>
	);
}
