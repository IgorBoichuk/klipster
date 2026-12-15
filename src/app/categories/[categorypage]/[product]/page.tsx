import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getProduct } from '@/server/catalog';
import { getBaseUrl, getSiteSettings } from '@/server/siteSettings';
import { breadcrumbJsonLd, plainText } from '@/server/seo';
import { SingleProductCrad } from '@/shared/SingleProductCrad';
import { JsonLd } from '@/shared/JsonLd';
import { formatPrice, safeDecode } from '@/config';

interface PageProps {
	params: Promise<{ categorypage: string; product: string }>;
}

/**
 * URL товару має вигляд /categories/<категорія>/<seo-адреса>-<id>.
 * Адреса сама містить дефіси, тому id — це завжди останній сегмент.
 */
const parseProductId = (slug: string): number | null => {
	const id = Number(safeDecode(slug).split('-').pop());
	return Number.isInteger(id) && id > 0 ? id : null;
};

const loadProduct = cache(async (slug: string) => {
	const id = parseProductId(slug);
	return id ? getProduct(id) : null;
});

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
	const product = await loadProduct((await params).product);
	if (!product) return {};
	const baseUrl = await getBaseUrl();
	const autoTitle = `${product.seo.h1 || product.name}${product.sku ? `, арт. ${product.sku}` : ''}`;
	const ogTitle = product.seo.metaTitle || autoTitle;
	const description =
		product.seo.metaDescription ||
		plainText(
			[
				product.name,
				product.manufacturer && `Бренд: ${product.manufacturer}.`,
				product.sku && `Артикул: ${product.sku}.`,
				product.price > 0 && `Ціна ${formatPrice(product.price)}.`,
				product.stockStatus,
				plainText(product.description, 120),
			]
				.filter(Boolean)
				.join(' ')
		);

	return {
		title: product.seo.metaTitle ? { absolute: product.seo.metaTitle } : autoTitle,
		description,
		alternates: { canonical: product.url },
		robots: product.seo.indexable ? undefined : { index: false, follow: true },
		openGraph: {
			type: 'website',
			title: ogTitle,
			description,
			url: `${baseUrl}${product.url}`,
			images: product.images.length ? product.images.slice(0, 4).map(url => ({ url, alt: product.imageAlt })) : undefined,
		},
	};
}

export default async function ProductPage({ params }: PageProps) {
	const product = await loadProduct((await params).product);
	if (!product) notFound();
	const [baseUrl, settings] = await Promise.all([getBaseUrl(), getSiteSettings()]);
	const url = `${baseUrl}${product.url}`;

	const productLd = {
		'@context': 'https://schema.org',
		'@type': 'Product',
		name: product.name,
		url,
		sku: product.sku || undefined,
		image: product.images.length ? product.images.map(image => (image.startsWith('/') ? baseUrl + image : image)) : undefined,
		description: plainText(product.description, 500) || undefined,
		brand: product.manufacturer ? { '@type': 'Brand', name: product.manufacturer } : undefined,
		offers:
			product.price > 0
				? {
						'@type': 'Offer',
						url,
						price: product.price.toFixed(2),
						priceCurrency: 'UAH',
						availability: product.inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
						itemCondition: 'https://schema.org/NewCondition',
						seller: { '@type': 'Organization', name: settings.companyName },
					}
				: undefined,
	};

	return (
		<>
			<JsonLd data={productLd} />
			<JsonLd data={breadcrumbJsonLd(baseUrl, product.breadcrumbs, { name: product.name, url: product.url })} />
			<SingleProductCrad product={product} />
		</>
	);
}
