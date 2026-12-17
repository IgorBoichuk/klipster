import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { T } from '@/server/tables';

export const LANGUAGE_ID = 1;
export const STORE_ID = 0;
// Група «Default»: сюди потрапляють нові характеристики, створені у формі товару
export const DEFAULT_ATTRIBUTE_GROUP_ID = 11;

export type Tx = Prisma.TransactionClient;

export const toNumber = (value: unknown): number => Number(value ?? 0);

// ---------- розбір даних форми ----------

export const str = (value: unknown, max: number, field: string, required = false): string => {
	const text = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
	if (required && !text) throw new AdminError(`Заповніть поле «${field}»`);
	if (text.length > max) throw new AdminError(`Поле «${field}» задовге (максимум ${max} символів)`);
	return text;
};

export const int = (value: unknown, field: string, { min = 0, max = 2_000_000_000 } = {}): number => {
	const number = value === '' || value == null ? 0 : Number(value);
	if (!Number.isInteger(number) || number < min || number > max) throw new AdminError(`Невірне значення «${field}»`);
	return number;
};

export const money = (value: unknown, field: string): number => {
	const number = value === '' || value == null ? 0 : Number(String(value).replace(',', '.'));
	if (!Number.isFinite(number) || number < 0 || number > 99_999_999) throw new AdminError(`Невірне значення «${field}»`);
	return Math.round(number * 100) / 100;
};

export const bool = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true';

export const idList = (value: unknown, field: string, max = 1000): number[] => {
	if (!Array.isArray(value)) throw new AdminError(`Невірне значення «${field}»`);
	if (value.length > max) throw new AdminError(`Забагато елементів у «${field}» (максимум ${max})`);
	return Array.from(new Set(value.map(item => int(item, field, { min: 1 }))));
};

/** Шлях до картинки відносно папки image/ OpenCart (catalog/photo.jpg) або повне https-посилання */
export const imagePath = (value: unknown, field: string): string => {
	const raw = str(value, 255, field);
	if (/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return raw;
	// Фото, збережені сайтом: /images/<папка>/<файл>
	if (/^\/images\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i.test(raw) && !raw.includes('..')) return raw;
	const path = raw.replace(/^\/+/, '');
	if (path && (path.includes('..') || /^[a-z]+:/i.test(path))) {
		throw new AdminError(`«${field}»: вкажіть шлях від папки image (catalog/photo.jpg) або посилання https://…`);
	}
	return path;
};

export const escapeLike = (text: string) => text.replace(/[\\%_]/g, char => `\\${char}`);

// ---------- SEO-адреси ----------

const TRANSLIT: Record<string, string> = {
	а: 'a',
	б: 'b',
	в: 'v',
	г: 'h',
	ґ: 'g',
	д: 'd',
	е: 'e',
	є: 'ye',
	ж: 'zh',
	з: 'z',
	и: 'y',
	і: 'i',
	ї: 'yi',
	й: 'y',
	к: 'k',
	л: 'l',
	м: 'm',
	н: 'n',
	о: 'o',
	п: 'p',
	р: 'r',
	с: 's',
	т: 't',
	у: 'u',
	ф: 'f',
	х: 'kh',
	ц: 'ts',
	ч: 'ch',
	ш: 'sh',
	щ: 'shch',
	ь: '',
	ю: 'yu',
	я: 'ya',
	ы: 'y',
	э: 'e',
	ё: 'yo',
	ъ: '',
};

/** «Кліпса кріплення 10 мм» → «klipsa-kriplennya-10-mm» */
export const slugify = (text: string) =>
	text
		.toLowerCase()
		.replace(/['’ʼ`]/g, '')
		.split('')
		.map(char => TRANSLIT[char] ?? char)
		.join('')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 200);

export const KEYWORD_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const getKeyword = async (query: string): Promise<string> => {
	const rows = await prisma.$queryRaw<Array<{ keyword: string }>>`
		SELECT keyword FROM ${T.seo_url}
		WHERE query = ${query} AND store_id = ${STORE_ID} AND language_id = ${LANGUAGE_ID} LIMIT 1`;
	return rows[0]?.keyword ?? '';
};

/** Записує SEO-адресу; адреса має бути унікальною серед усіх товарів і категорій */
export const setKeyword = async (db: Tx | typeof prisma, query: string, keyword: string) => {
	if (!KEYWORD_PATTERN.test(keyword)) {
		throw new AdminError('SEO-адреса може містити лише латинські літери, цифри й дефіси');
	}
	const taken = await db.$queryRaw<Array<{ query: string }>>`
		SELECT query FROM ${T.seo_url} WHERE keyword = ${keyword} AND query <> ${query} LIMIT 1`;
	if (taken.length) throw new AdminError(`SEO-адреса «${keyword}» вже зайнята (${taken[0].query})`);

	await db.$executeRaw`DELETE FROM ${T.seo_url} WHERE query = ${query}`;
	await db.$executeRaw`
		INSERT INTO ${T.seo_url} (store_id, language_id, query, keyword)
		VALUES (${STORE_ID}, ${LANGUAGE_ID}, ${query}, ${keyword})`;
};

export const lastInsertId = async (tx: Tx) => {
	const [{ id }] = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
	return Number(id);
};

/** Пінить одне з'єднання (потрібно для LAST_INSERT_ID). Таблиці MyISAM, тож це не транзакція */
export const withConnection = <T>(work: (tx: Tx) => Promise<T>) => prisma.$transaction(work, { timeout: 60_000, maxWait: 10_000 });

/** id з адреси API: /api/admin/products/<id> */
export const routeId = (value: string | string[] | undefined, what: string): number => {
	const raw = Array.isArray(value) ? value[0] : value;
	const id = Number(raw);
	if (!Number.isInteger(id) || id < 1) throw new AdminError(`Невірний id ${what}`);
	return id;
};

/** Вільна SEO-адреса: base, base-2, base-3 … */
export const uniqueKeyword = async (base: string): Promise<string> => {
	const root = base || 'item';
	const rows = await prisma.$queryRaw<Array<{ keyword: string }>>`
		SELECT keyword FROM ${T.seo_url} WHERE keyword = ${root} OR keyword LIKE ${`${escapeLike(root)}-%`}`;
	const taken = new Set(rows.map(row => row.keyword));
	if (!taken.has(root)) return root;
	for (let index = 2; ; index++) if (!taken.has(`${root}-${index}`)) return `${root}-${index}`;
};
