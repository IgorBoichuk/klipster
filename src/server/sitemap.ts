/**
 * Sitemap за правилами Google (https://developers.google.com/search/docs/crawling-indexing/sitemaps/large-sitemaps):
 * /sitemap.xml — індекс (sitemapindex) з посиланнями на частини, кожна частина — до 50 000 адрес і 50 МБ.
 *   /sitemaps/pages.xml        — головна, каталог, інформаційні сторінки
 *   /sitemaps/categories.xml   — категорії
 *   /sitemaps/products-1.xml … — товари по PRODUCTS_PER_FILE, з фото (розширення image:)
 * priority і changefreq Google ігнорує — не пишемо; lastmod — лише справжня дата зміни.
 */
import { getSitemapEntries, getSitemapImages } from './catalog';
import { getPublishedPages } from './pages';

// 10 000 товарів × до ~10 фото — кілька МБ на файл, з запасом до лімітів Google (50 000 адрес / 50 МБ)
export const PRODUCTS_PER_FILE = 10_000;

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const absolute = (baseUrl: string, url: string) => (/^https?:\/\//i.test(url) ? url : `${baseUrl}${url.startsWith('/') ? '' : '/'}${url}`);
const latest = (dates: Array<string | undefined>) =>
	dates.reduce<string | undefined>((max, date) => (date && (!max || date > max) ? date : max), undefined);

interface UrlItem {
	loc: string;
	lastmod?: string;
	images?: string[];
}

const urlset = (items: UrlItem[], withImages: boolean) =>
	[
		'<?xml version="1.0" encoding="UTF-8"?>',
		`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${withImages ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}>`,
		...items.map(item =>
			[
				'<url>',
				`<loc>${xml(item.loc)}</loc>`,
				item.lastmod ? `<lastmod>${item.lastmod}</lastmod>` : '',
				...(item.images ?? []).map(image => `<image:image><image:loc>${xml(image)}</image:loc></image:image>`),
				'</url>',
			]
				.filter(Boolean)
				.join('')
		),
		'</urlset>',
		'',
	].join('\n');

const toDate = (value: string | Date | null | undefined) => {
	if (!value) return undefined;
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) || date.getFullYear() < 1971 ? undefined : date.toISOString().slice(0, 10);
};

/** Індекс: перелік частин sitemap з датою останньої зміни кожної */
export const buildSitemapIndex = async (baseUrl: string, perFile = PRODUCTS_PER_FILE) => {
	const [{ categories, products }, pages] = await Promise.all([getSitemapEntries(), getPublishedPages()]);
	const files: Array<{ name: string; lastmod?: string }> = [{ name: 'pages.xml', lastmod: latest(pages.map(page => toDate(page.updatedAt))) }];
	if (categories.length) files.push({ name: 'categories.xml' });
	for (let start = 0, part = 1; start < products.length; start += perFile, part++) {
		files.push({ name: `products-${part}.xml`, lastmod: latest(products.slice(start, start + perFile).map(item => item.lastModified)) });
	}
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
		...files.map(
			file => `<sitemap><loc>${xml(`${baseUrl}/sitemaps/${file.name}`)}</loc>${file.lastmod ? `<lastmod>${file.lastmod}</lastmod>` : ''}</sitemap>`
		),
		'</sitemapindex>',
		'',
	].join('\n');
};

/** Одна частина sitemap за назвою файлу; null — такої частини немає (404) */
export const buildSitemapFile = async (name: string, baseUrl: string, perFile = PRODUCTS_PER_FILE): Promise<string | null> => {
	if (name === 'pages.xml') {
		const pages = await getPublishedPages();
		return urlset(
			[
				{ loc: `${baseUrl}/` },
				{ loc: `${baseUrl}/categories` },
				...pages.map(page => ({ loc: `${baseUrl}/${page.slug}`, lastmod: toDate(page.updatedAt) })),
			],
			false
		);
	}
	const { categories, products } = await getSitemapEntries();
	if (name === 'categories.xml') {
		return categories.length
			? urlset(
					categories.map(entry => ({ loc: absolute(baseUrl, entry.url) })),
					false
				)
			: null;
	}
	const part = /^products-([1-9]\d{0,5})\.xml$/.exec(name);
	if (!part) return null;
	const chunk = products.slice((Number(part[1]) - 1) * perFile, Number(part[1]) * perFile);
	if (chunk.length === 0) return null;
	const images = await getSitemapImages(chunk.map(item => item.id));
	return urlset(
		chunk.map(item => ({
			loc: absolute(baseUrl, item.url),
			lastmod: item.lastModified,
			// Google бере до 1000 фото на сторінку; у товару їх значно менше
			images: (images.get(item.id) ?? []).slice(0, 1000).map(image => absolute(baseUrl, image)),
		})),
		true
	);
};
