import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCategoryPage, MAX_PAGE_SIZE } from '@/server/catalog';
import { getBaseUrl } from '@/server/siteSettings';
import { breadcrumbJsonLd, categoryPath, plainText } from '@/server/seo';
import { AllCategories } from '@/shared/AllCategories';
import BreadCrumb from '@/shared/BreadCrumb';
import { SectionTitle } from '@/shared/SectionTitle';
import { JsonLd } from '@/shared/JsonLd';
import { DEFAULT_PAGE_SIZE, isFilterParam, safeDecode } from '@/config';
import type { ActiveFilters } from '@/types';
import { CategoryView } from './CategoryView';

type SearchParams = Record<string, string | string[] | undefined>;

interface PageProps {
	params: Promise<{ categorypage: string }>;
	searchParams: Promise<SearchParams>;
}

const positiveInt = (value: string | string[] | undefined, fallback: number, max: number) => {
	const number = Number(Array.isArray(value) ? value[0] : value);
	return Number.isInteger(number) && number > 0 ? Math.min(number, max) : fallback;
};

const parseQuery = (query: SearchParams) => {
	const filters: ActiveFilters = {};
	for (const [key, value] of Object.entries(query)) {
		if (!isFilterParam(key) || value === undefined) continue;
		filters[key] = (Array.isArray(value) ? value : [value]).filter(Boolean).slice(0, 50);
	}
	return {
		page: positiveInt(query.page, 1, 10_000),
		pageSize: positiveInt(query.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE),
		filters,
		// Фільтри й нестандартний розмір сторінки — варіації основної сторінки, їх не індексуємо
		isVariant: Object.values(filters).some(values => values.length > 0) || query.pageSize !== undefined,
	};
};

// generateMetadata і сторінка викликають це з тими самими аргументами — запит до каталогу один
const loadCategory = cache((slug: string, page: number, pageSize: number, filtersJson: string) =>
	getCategoryPage(slug, page, pageSize, JSON.parse(filtersJson) as ActiveFilters)
);

const load = async ({ params, searchParams }: PageProps) => {
	const slug = safeDecode((await params).categorypage);
	const query = parseQuery(await searchParams);
	const data = await loadCategory(slug, query.page, query.pageSize, JSON.stringify(query.filters));
	return { slug, query, data };
};

export async function generateMetadata(props: PageProps): Promise<Metadata> {
	const { query, data } = await load(props);
	if (!data) return {};
	const baseUrl = await getBaseUrl();
	const path = categoryPath(data.category.slug);
	const canonical = query.page > 1 && !query.isVariant ? `${path}?page=${query.page}` : path;
	const pageSuffix = query.page > 1 ? ` — сторінка ${query.page}` : '';
	// Meta title з адмінки — як є; інакше назва + « | компанія» із шаблону layout
	const title = data.seo.metaTitle
		? { absolute: data.seo.metaTitle + pageSuffix }
		: (data.seo.h1 || data.category.name) + pageSuffix;
	const ogTitle = typeof title === 'string' ? title : title.absolute;
	const description =
		data.seo.metaDescription ||
		plainText(data.description) ||
		`${data.category.name}: ${data.totalCount} товарів у каталозі. Підбір за маркою та моделлю авто.`;
	const indexable = data.seo.indexable && !query.isVariant;

	return {
		title,
		description,
		alternates: { canonical },
		robots: indexable ? undefined : { index: false, follow: true },
		openGraph: {
			type: 'website',
			title: ogTitle,
			description,
			url: `${baseUrl}${canonical}`,
			images: data.products.find(product => product.image)?.image ?? undefined,
		},
	};
}

export default async function CategoryPageRoute(props: PageProps) {
	const { query, data } = await load(props);
	if (!data) notFound();
	const baseUrl = await getBaseUrl();
	const showDescription = query.page === 1 && !query.isVariant && data.description.trim().length > 0;

	return (
		<div>
			<JsonLd data={breadcrumbJsonLd(baseUrl, data.breadcrumbs)} />
			<BreadCrumb items={data.breadcrumbs} />
			<SectionTitle as='h1' title={data.seo.h1 || data.category.name} />

			{data.children.length > 0 && (
				<div className='pb-8 3xl:pb-12'>
					<AllCategories categories={data.children} />
				</div>
			)}

			<CategoryView data={data} filters={query.filters} />

			{showDescription && (
				<div
					className='product-description pt-10 3xl:pt-16 3xl:text-xl'
					dangerouslySetInnerHTML={{ __html: data.description }}
				/>
			)}
		</div>
	);
}
