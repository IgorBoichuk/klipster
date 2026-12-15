/** Спільне для метаданих сторінок: опис із HTML, хлібні крихти schema.org */
import { decodeText } from './html';
import type { CategoryRef } from '@/types';

/** Текст без тегів, обрізаний по слову — для meta description */
export const plainText = (html: string, max = 160): string => {
	const text = decodeText(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
	if (text.length <= max) return text;
	const cut = text.slice(0, max - 1);
	return `${cut.slice(0, cut.lastIndexOf(' ') > max / 2 ? cut.lastIndexOf(' ') : cut.length)}…`;
};

export const categoryPath = (slug: string) => `/categories/${encodeURIComponent(slug)}`;

/** BreadcrumbList: Головна › Категорії › … › поточна сторінка */
export const breadcrumbJsonLd = (baseUrl: string, items: CategoryRef[], current?: { name: string; url: string }) => {
	const list = [
		{ name: 'Головна', url: '/' },
		{ name: 'Категорії', url: '/categories' },
		...items.map(item => ({ name: item.name, url: categoryPath(item.slug) })),
		...(current ? [current] : []),
	];
	return {
		'@context': 'https://schema.org',
		'@type': 'BreadcrumbList',
		itemListElement: list.map((item, index) => ({
			'@type': 'ListItem',
			position: index + 1,
			name: item.name,
			item: `${baseUrl}${item.url}`,
		})),
	};
};
