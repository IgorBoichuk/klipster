/**
 * Текстові сторінки сайту (app_page). Відкриваються за адресою /<slug>.
 * У тексті можна вставляти блоки [contacts] і [requisites] та значення з налаштувань:
 * {company_name}, {phone}, {email}, {min_order_sum}, {free_shipping_from}.
 */
import prisma from '../../prisma/lib/prisma';
import { AdminError } from './adminAuth';
import { cached, invalidateCache } from './cache';
import { ensureSiteTables } from './schema';
import { bool, int, KEYWORD_PATTERN, slugify, str } from './admin/common';
import { fromDbTimeOrNull } from './dbTime';
import type { MenuItem, SitePage } from '@/types/site';
import { T, A } from '@/server/tables';

// Адреси, які вже зайняті розділами сайту
const RESERVED_SLUGS = new Set([
	'admin',
	'api',
	'categories',
	'install',
	'checkout',
	'search',
	'uploads',
	'sitemap.xml',
	'robots.txt',
	'favicon.ico',
	'favicon.svg',
	'apple-touch-icon.png',
	'_next',
	'index.php',
]);

// Початкові сторінки — колишні «Оплата і доставка» та «Контакти»
const DEFAULT_PAGES = [
	{
		slug: 'delivery',
		title: 'Оплата і доставка',
		sortOrder: 1,
		content: [
			'<h2>Доставка</h2>',
			'<p>Відправка по будням. При замовленні і оплаті замовлення до 10:00 відправка відбудеться в той же день, якщо пізніше — відправимо на наступний день.</p>',
			'<p>Всі замовлення збираються та упаковуються на нашому складі. Використовуємо власні пакувальні матеріали.</p>',
			'<p><strong>Післяплата відсутня.</strong> Відправляємо тільки по факту повної оплати згідно реквізитів на рахунок ФОП.</p>',
			'<p>Усі тарифи згідно з умовами доставки поштового оператора Нова Пошта. Безкоштовно при вартості замовлення від {free_shipping_from} грн.</p>',
			'<h2>Способи оплати</h2>',
			'<p>Оплата на рахунок — по реквізитах для фізичних та юридичних осіб:</p>',
			'[requisites]',
			"<p>Після оплати по реквізитах обов'язково надішліть скріншот оплати у Viber або Telegram.</p>",
		].join('\n'),
	},
	{
		slug: 'contacts',
		title: 'Контакти',
		sortOrder: 2,
		content: [
			"<p>Ми завжди на зв'язку, щоб допомогти вам з вибором та відповісти на всі ваші запитання!</p>",
			'[contacts]',
			'<p>Наші фахівці готові допомогти з будь-якими питаннями стосовно товарів, оформлення замовлення та доставки.</p>',
			"<p>Звертайтесь — ми на зв'язку!</p>",
		].join('\n'),
	},
];

let seeded: Promise<void> | null = null;

/** Один раз створює початкові сторінки (позначка в app_setting, щоб видалені не з’являлися знову) */
const ensurePages = () => {
	seeded ??= (async () => {
		await ensureSiteTables();
		const flag = await prisma.$queryRaw<Array<{ name: string }>>`SELECT name FROM ${A.setting} WHERE name = 'pagesSeeded'`;
		if (flag.length) return;
		for (const page of DEFAULT_PAGES) {
			await prisma.$executeRaw`
				INSERT IGNORE INTO ${A.page} (slug, title, content, status, show_in_menu, sort_order, created_at, updated_at)
				VALUES (${page.slug}, ${page.title}, ${page.content}, 1, 1, ${page.sortOrder}, NOW(), NOW())`;
		}
		await prisma.$executeRaw`INSERT IGNORE INTO ${A.setting} (name, value) VALUES ('pagesSeeded', '1')`;
	})().catch(error => {
		seeded = null;
		throw error;
	});
	return seeded;
};

interface PageRow {
	id: number;
	slug: string;
	title: string;
	content: string;
	metaTitle: string;
	metaDescription: string;
	status: number;
	showInMenu: number;
	sortOrder: number;
	updatedAt: Date | null;
}

const toPage = (row: PageRow): SitePage => ({
	id: Number(row.id),
	slug: row.slug,
	title: row.title,
	content: row.content,
	metaTitle: row.metaTitle,
	metaDescription: row.metaDescription,
	status: Boolean(Number(row.status)),
	showInMenu: Boolean(Number(row.showInMenu)),
	sortOrder: Number(row.sortOrder),
	updatedAt: fromDbTimeOrNull(row.updatedAt),
});

const loadPages = async () => {
	await ensurePages();
	const rows = await prisma.$queryRaw<PageRow[]>`
		SELECT page_id AS id, slug, title, content, meta_title AS metaTitle, meta_description AS metaDescription,
			status, show_in_menu AS showInMenu, sort_order AS sortOrder, updated_at AS updatedAt
		FROM ${A.page} ORDER BY sort_order, title`;
	return rows.map(toPage);
};

const getAllPages = cached('site', loadPages);

export const getPublicPage = async (slug: string) => (await getAllPages()).find(page => page.slug === slug && page.status) ?? null;

export const getPublishedPages = async () => (await getAllPages()).filter(page => page.status);

/** Меню сайту: головна, каталог і сторінки з галкою «показувати в меню» */
export const getMenu = async (): Promise<MenuItem[]> => [
	{ title: 'Головна', href: '/' },
	{ title: 'Всі категорії', href: '/categories' },
	...(await getPublishedPages()).filter(page => page.showInMenu).map(page => ({ title: page.title, href: `/${page.slug}` })),
];

// ---------- адмінка ----------

export const listPagesForAdmin = () => loadPages();

export const getPageForAdmin = async (id: number) => {
	const page = (await loadPages()).find(item => item.id === id);
	if (!page) throw new AdminError('Сторінку не знайдено', 404);
	return page;
};

export const savePage = async (id: number | null, body: Record<string, unknown>): Promise<{ id: number }> => {
	await ensurePages();
	const title = str(body.title, 255, 'Заголовок', true);
	const slug = (str(body.slug, 100, 'Адреса').toLowerCase() || slugify(title)).slice(0, 100);
	if (!KEYWORD_PATTERN.test(slug)) throw new AdminError('Адреса сторінки: латинські літери, цифри й дефіси');
	if (RESERVED_SLUGS.has(slug)) throw new AdminError(`Адреса «${slug}» зайнята розділом сайту`);

	const taken = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT page_id AS id FROM ${A.page} WHERE slug = ${slug} AND page_id <> ${id ?? 0} LIMIT 1`;
	if (taken.length) throw new AdminError(`Сторінка з адресою «${slug}» вже є`, 409);
	// Адреса не повинна збігатися з SEO-адресою товару чи категорії (на них ведуть старі посилання)
	const keyword = await prisma.$queryRaw<Array<{ query: string }>>`SELECT query FROM ${T.seo_url} WHERE keyword = ${slug} LIMIT 1`;
	if (keyword.length) throw new AdminError(`Адреса «${slug}» вже використовується (${keyword[0].query})`, 409);

	const content = str(body.content, 500_000, 'Текст');
	const metaTitle = str(body.metaTitle, 255, 'Meta title');
	const metaDescription = str(body.metaDescription, 500, 'Meta description');
	const status = bool(body.status) ? 1 : 0;
	const showInMenu = bool(body.showInMenu) ? 1 : 0;
	const sortOrder = int(body.sortOrder, 'Порядок', { min: -10000, max: 10000 });

	let pageId = id;
	if (pageId) {
		const updated = await prisma.$executeRaw`
			UPDATE ${A.page} SET slug = ${slug}, title = ${title}, content = ${content}, meta_title = ${metaTitle},
				meta_description = ${metaDescription}, status = ${status}, show_in_menu = ${showInMenu}, sort_order = ${sortOrder},
				updated_at = NOW()
			WHERE page_id = ${pageId}`;
		if (!updated) throw new AdminError('Сторінку не знайдено', 404);
	} else {
		await prisma.$executeRaw`
			INSERT INTO ${A.page} (slug, title, content, meta_title, meta_description, status, show_in_menu, sort_order, created_at, updated_at)
			VALUES (${slug}, ${title}, ${content}, ${metaTitle}, ${metaDescription}, ${status}, ${showInMenu}, ${sortOrder}, NOW(), NOW())`;
		const [row] = await prisma.$queryRaw<Array<{ id: number }>>`SELECT page_id AS id FROM ${A.page} WHERE slug = ${slug}`;
		pageId = Number(row.id);
	}
	invalidateCache('site');
	return { id: pageId };
};

export const deletePage = async (id: number) => {
	await prisma.$executeRaw`DELETE FROM ${A.page} WHERE page_id = ${id}`;
	invalidateCache('site');
};
