/**
 * Товари в адмінці: список з пошуком, створення, редагування, видалення.
 * Пишемо в ті самі таблиці OpenCart, з яких читає вітрина.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeEntities, decodeText } from '../html';
import { imageUrl, invalidateCatalog } from '../catalog';
import { ensureSiteTables } from '../schema';
import { getBranchIds } from './categories';
import {
	DEFAULT_ATTRIBUTE_GROUP_ID,
	bool,
	escapeLike,
	getKeyword,
	imagePath,
	int,
	LANGUAGE_ID,
	lastInsertId,
	money,
	setKeyword,
	slugify,
	STORE_ID,
	str,
	toNumber,
	withConnection,
	type Tx,
} from './common';
import type { AdminProduct, AdminProductAttributeValue, AdminProductList } from '@/types/admin';
import { T, A } from '@/server/tables';

const MAX_PAGE_SIZE = 200;

// ---------- список ----------

export interface ProductListQuery {
	q?: string;
	categoryId?: number;
	withoutCategory?: boolean; // лише товари, не прив'язані до жодної наявної категорії
	status?: 'on' | 'off';
	priceFrom?: number;
	priceTo?: number;
	quantityFrom?: number;
	quantityTo?: number;
	page: number;
	pageSize: number;
}

export const listProducts = async ({
	q,
	categoryId,
	withoutCategory,
	status,
	priceFrom,
	priceTo,
	quantityFrom,
	quantityTo,
	page,
	pageSize,
}: ProductListQuery): Promise<AdminProductList> => {
	const size = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
	const conditions: Prisma.Sql[] = [];

	const search = q?.trim().slice(0, 100);
	if (search) {
		const like = `%${escapeLike(search)}%`;
		const byId = /^\d+$/.test(search) ? Prisma.sql` OR p.product_id = ${Number(search)}` : Prisma.empty;
		conditions.push(Prisma.sql`(pd.name LIKE ${like} OR p.sku LIKE ${like} OR p.model LIKE ${like}${byId})`);
	}
	if (categoryId) {
		const branch = await getBranchIds(categoryId);
		conditions.push(Prisma.sql`p.product_id IN (
			SELECT product_id FROM ${T.product_to_category} WHERE category_id IN (${Prisma.join(branch)}))`);
	}
	// Прив'язка до видаленої категорії теж вважається «без категорії» — на сайті такий товар ніде не показується
	if (withoutCategory) {
		conditions.push(Prisma.sql`NOT EXISTS (
			SELECT 1 FROM ${T.product_to_category} pc JOIN ${T.category} c ON c.category_id = pc.category_id
			WHERE pc.product_id = p.product_id)`);
	}
	if (status) conditions.push(Prisma.sql`p.status = ${status === 'on' ? 1 : 0}`);
	if (priceFrom !== undefined) conditions.push(Prisma.sql`p.price >= ${priceFrom}`);
	if (priceTo !== undefined) conditions.push(Prisma.sql`p.price <= ${priceTo}`);
	if (quantityFrom !== undefined) conditions.push(Prisma.sql`p.quantity >= ${quantityFrom}`);
	if (quantityTo !== undefined) conditions.push(Prisma.sql`p.quantity <= ${quantityTo}`);

	const where = conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;

	const [rows, totals] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				id: number;
				name: string | null;
				sku: string;
				model: string;
				price: Prisma.Decimal;
				quantity: number;
				status: number;
				image: string | null;
				category: string | null;
			}>
		>`
			SELECT p.product_id AS id, pd.name, p.sku, p.model, p.price, p.quantity, p.status, p.image,
				(SELECT cd.name FROM ${T.product_to_category} pc
					JOIN ${T.category_description} cd ON cd.category_id = pc.category_id AND cd.language_id = ${LANGUAGE_ID}
					WHERE pc.product_id = p.product_id ORDER BY pc.main_category DESC LIMIT 1) AS category
			FROM ${T.product} p
			LEFT JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			${where}
			ORDER BY p.product_id DESC
			LIMIT ${size} OFFSET ${(page - 1) * size}`,
		prisma.$queryRaw<Array<{ total: bigint }>>`
			SELECT COUNT(*) AS total FROM ${T.product} p
			LEFT JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			${where}`,
	]);

	return {
		products: rows.map(row => ({
			id: toNumber(row.id),
			name: decodeText(row.name ?? '') || `Товар ${row.id}`,
			sku: row.sku.trim(),
			model: decodeText(row.model),
			price: toNumber(row.price),
			quantity: toNumber(row.quantity),
			status: Boolean(toNumber(row.status)),
			image: imageUrl(row.image),
			category: row.category ? decodeText(row.category) : null,
		})),
		totalCount: toNumber(totals[0]?.total),
		page,
		pageSize: size,
	};
};

// ---------- один товар ----------

export const getProductForm = async (id: number): Promise<AdminProduct> => {
	await ensureSiteTables();
	const [rows, categories, attributes, images, keyword] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				name: string | null;
				model: string;
				sku: string;
				price: Prisma.Decimal;
				quantity: number;
				minimum: number;
				subtract: number;
				stockStatusId: number;
				status: number;
				sortOrder: number;
				manufacturerId: number;
				image: string | null;
				description: string | null;
				metaTitle: string | null;
				metaDescription: string | null;
				metaH1: string | null;
				noindex: number;
				imageAlt: string | null;
			}>
		>`
			SELECT pd.name, p.model, p.sku, p.price, p.quantity, p.minimum, p.subtract, p.stock_status_id AS stockStatusId,
				p.status, p.sort_order AS sortOrder, p.manufacturer_id AS manufacturerId, p.image,
				pd.description, pd.meta_title AS metaTitle, pd.meta_description AS metaDescription, pd.meta_h1 AS metaH1,
				p.noindex, ks.image_alt AS imageAlt
			FROM ${T.product} p
			LEFT JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${A.product_seo} ks ON ks.product_id = p.product_id
			WHERE p.product_id = ${id}`,
		prisma.$queryRaw<Array<{ categoryId: number; main: number; keyword: string | null }>>`
			SELECT pc.category_id AS categoryId, pc.main_category AS main, su.keyword
			FROM ${T.product_to_category} pc
			LEFT JOIN ${T.seo_url} su ON su.query = CONCAT('category_id=', pc.category_id)
				AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}
			WHERE pc.product_id = ${id}`,
		prisma.$queryRaw<Array<{ attributeId: number; name: string | null; text: string }>>`
			SELECT pa.attribute_id AS attributeId, ad.name, pa.text
			FROM ${T.product_attribute} pa
			LEFT JOIN ${T.attribute} a ON a.attribute_id = pa.attribute_id
			LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = pa.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			WHERE pa.product_id = ${id} AND pa.language_id = ${LANGUAGE_ID}
			ORDER BY a.attribute_group_id, a.sort_order, ad.name`,
		prisma.$queryRaw<Array<{ image: string | null }>>`
			SELECT image FROM ${T.product_image} WHERE product_id = ${id} ORDER BY sort_order, product_image_id`,
		getKeyword(`product_id=${id}`),
	]);

	const row = rows[0];
	if (!row) throw new AdminError('Товар не знайдено', 404);

	const main = categories.find(category => toNumber(category.main)) ?? categories[0];
	const productKeyword = keyword && keyword.endsWith(`-${id}`) ? keyword : `${keyword || 'tovar'}-${id}`;

	return {
		id,
		name: decodeText(row.name ?? ''),
		model: decodeText(row.model),
		sku: row.sku.trim(),
		price: toNumber(row.price),
		quantity: toNumber(row.quantity),
		minimum: toNumber(row.minimum),
		subtract: Boolean(toNumber(row.subtract)),
		stockStatusId: toNumber(row.stockStatusId),
		status: Boolean(toNumber(row.status)),
		sortOrder: toNumber(row.sortOrder),
		manufacturerId: toNumber(row.manufacturerId),
		description: decodeEntities(row.description ?? ''),
		metaTitle: decodeText(row.metaTitle ?? ''),
		metaDescription: decodeText(row.metaDescription ?? ''),
		metaH1: decodeText(row.metaH1 ?? ''),
		indexable: toNumber(row.noindex) !== 0,
		imageAlt: row.imageAlt ?? '',
		keyword,
		categoryIds: categories.map(category => toNumber(category.categoryId)),
		mainCategoryId: main ? toNumber(main.categoryId) : null,
		attributes: attributes.map(attribute => ({
			attributeId: toNumber(attribute.attributeId),
			name: decodeText(attribute.name ?? '') || `Характеристика ${attribute.attributeId}`,
			value: decodeText(attribute.text),
		})),
		image: row.image ?? '',
		images: images.map(item => item.image ?? '').filter(Boolean),
		url: main ? `/categories/${encodeURIComponent(main.keyword || `c${main.categoryId}`)}/${encodeURIComponent(productKeyword)}` : null,
	};
};

// ---------- збереження ----------

const parseProduct = (body: Record<string, unknown>) => {
	const categoryIds = Array.isArray(body.categoryIds) ? Array.from(new Set(body.categoryIds.map(item => int(item, 'Категорії', { min: 1 })))) : [];
	if (categoryIds.length > 50) throw new AdminError('Забагато категорій');
	const mainCategoryId = body.mainCategoryId ? int(body.mainCategoryId, 'Основна категорія', { min: 1 }) : null;

	const rawAttributes = Array.isArray(body.attributes) ? (body.attributes as Array<Record<string, unknown>>) : [];
	if (rawAttributes.length > 200) throw new AdminError('Забагато характеристик');
	const attributes: AdminProductAttributeValue[] = rawAttributes
		.map(item => ({
			attributeId: item?.attributeId ? int(item.attributeId, 'Характеристика', { min: 1 }) : null,
			name: str(item?.name, 64, 'Назва характеристики'),
			value: str(item?.value, 5000, 'Значення характеристики'),
		}))
		.filter(item => item.value && (item.attributeId || item.name));

	const images = Array.isArray(body.images) ? body.images.map(item => imagePath(item, 'Додаткові фото')).filter(Boolean) : [];
	if (images.length > 50) throw new AdminError('Забагато фото');

	return {
		name: str(body.name, 255, 'Назва', true),
		model: str(body.model, 64, 'Модель'),
		sku: str(body.sku, 64, 'Артикул'),
		price: money(body.price, 'Ціна'),
		quantity: int(body.quantity, 'Кількість', { min: -1_000_000, max: 1_000_000 }),
		minimum: int(body.minimum, 'Мінімальна кількість', { min: 0, max: 100_000 }),
		subtract: bool(body.subtract),
		stockStatusId: int(body.stockStatusId, 'Статус відсутності', { min: 0 }),
		status: bool(body.status),
		sortOrder: int(body.sortOrder, 'Порядок', { min: -1_000_000, max: 1_000_000 }),
		manufacturerId: int(body.manufacturerId, 'Виробник', { min: 0 }),
		description: str(body.description, 60000, 'Опис'),
		metaTitle: str(body.metaTitle, 255, 'Meta title'),
		metaDescription: str(body.metaDescription, 255, 'Meta description'),
		metaH1: str(body.metaH1, 255, 'H1'),
		indexable: body.indexable === undefined ? true : bool(body.indexable),
		imageAlt: str(body.imageAlt, 255, 'Alt фото'),
		keyword: str(body.keyword, 200, 'SEO-адреса').toLowerCase(),
		categoryIds,
		mainCategoryId: mainCategoryId && categoryIds.includes(mainCategoryId) ? mainCategoryId : (categoryIds[0] ?? null),
		attributes,
		image: imagePath(body.image, 'Головне фото'),
		images: Array.from(new Set(images)),
	};
};

type ProductInput = ReturnType<typeof parseProduct>;

/** Знаходить характеристики за назвою, відсутні створює в групі «Default» */
const resolveAttributes = async (tx: Tx, items: AdminProductAttributeValue[]) => {
	const existing = await tx.$queryRaw<Array<{ id: number; name: string }>>`
		SELECT attribute_id AS id, name FROM ${T.attribute_description} WHERE language_id = ${LANGUAGE_ID}`;
	const byName = new Map(existing.map(row => [decodeText(row.name).toLowerCase(), toNumber(row.id)]));
	const ids = new Set(existing.map(row => toNumber(row.id)));

	const result = new Map<number, string>();
	for (const item of items) {
		let attributeId = item.attributeId && ids.has(item.attributeId) ? item.attributeId : null;
		if (!attributeId) {
			const name = item.name.trim();
			if (!name) continue;
			attributeId = byName.get(name.toLowerCase()) ?? null;
			if (!attributeId) {
				await tx.$executeRaw`INSERT INTO ${T.attribute} (attribute_group_id, sort_order) VALUES (${DEFAULT_ATTRIBUTE_GROUP_ID}, 0)`;
				attributeId = await lastInsertId(tx);
				await tx.$executeRaw`
					INSERT INTO ${T.attribute_description} (attribute_id, language_id, name) VALUES (${attributeId}, ${LANGUAGE_ID}, ${name})`;
				byName.set(name.toLowerCase(), attributeId);
				ids.add(attributeId);
			}
		}
		if (result.has(attributeId)) {
			throw new AdminError(`Характеристика «${item.name}» вказана двічі — об'єднайте значення через кому`);
		}
		result.set(attributeId, item.value);
	}
	return result;
};

const validateReferences = async (input: ProductInput) => {
	if (input.categoryIds.length) {
		const found = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT category_id AS id FROM ${T.category} WHERE category_id IN (${Prisma.join(input.categoryIds)})`;
		if (found.length !== input.categoryIds.length) throw new AdminError('Деяких категорій не існує — оновіть сторінку');
	}
	if (input.stockStatusId) {
		const found = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT stock_status_id AS id FROM ${T.stock_status} WHERE stock_status_id = ${input.stockStatusId} LIMIT 1`;
		if (!found.length) throw new AdminError('Невідомий статус відсутності');
	}
	if (input.manufacturerId) {
		const found = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT manufacturer_id AS id FROM ${T.manufacturer} WHERE manufacturer_id = ${input.manufacturerId}`;
		if (!found.length) throw new AdminError('Невідомий виробник');
	}
};

/** Пише описи, категорії, характеристики, фото й SEO-адресу товару (усе, крім product) */
const writeProductDetails = async (tx: Tx, productId: number, input: ProductInput) => {
	await tx.$executeRaw`
		INSERT INTO ${T.product_description}
			(product_id, language_id, name, description, tag, meta_title, meta_description, meta_keyword, meta_h1)
		VALUES (${productId}, ${LANGUAGE_ID}, ${input.name}, ${input.description}, '', ${input.metaTitle},
			${input.metaDescription}, '', ${input.metaH1})
		ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), meta_title = VALUES(meta_title),
			meta_description = VALUES(meta_description), meta_h1 = VALUES(meta_h1)`;

	await tx.$executeRaw`DELETE FROM ${T.product_to_category} WHERE product_id = ${productId}`;
	if (input.categoryIds.length) {
		await tx.$executeRaw`
			INSERT INTO ${T.product_to_category} (product_id, category_id, main_category)
			VALUES ${Prisma.join(
				input.categoryIds.map(categoryId => Prisma.sql`(${productId}, ${categoryId}, ${categoryId === input.mainCategoryId ? 1 : 0})`)
			)}`;
	}

	const attributes = await resolveAttributes(tx, input.attributes);
	await tx.$executeRaw`DELETE FROM ${T.product_attribute} WHERE product_id = ${productId}`;
	if (attributes.size) {
		await tx.$executeRaw`
			INSERT INTO ${T.product_attribute} (product_id, attribute_id, language_id, text)
			VALUES ${Prisma.join([...attributes].map(([attributeId, text]) => Prisma.sql`(${productId}, ${attributeId}, ${LANGUAGE_ID}, ${text})`))}`;
	}

	await tx.$executeRaw`DELETE FROM ${T.product_image} WHERE product_id = ${productId}`;
	if (input.images.length) {
		await tx.$executeRaw`
			INSERT INTO ${T.product_image} (product_id, image, sort_order)
			VALUES ${Prisma.join(input.images.map((image, index) => Prisma.sql`(${productId}, ${image}, ${index})`))}`;
	}

	await tx.$executeRaw`INSERT IGNORE INTO ${T.product_to_store} (product_id, store_id) VALUES (${productId}, ${STORE_ID})`;
	// ocStore: noindex = 1 — індексувати, 0 — ні
	await tx.$executeRaw`UPDATE ${T.product} SET noindex = ${input.indexable ? 1 : 0} WHERE product_id = ${productId}`;
	if (input.imageAlt) {
		await tx.$executeRaw`
			INSERT INTO ${A.product_seo} (product_id, image_alt) VALUES (${productId}, ${input.imageAlt})
			ON DUPLICATE KEY UPDATE image_alt = VALUES(image_alt)`;
	} else {
		await tx.$executeRaw`DELETE FROM ${A.product_seo} WHERE product_id = ${productId}`;
	}
	// Як у старому магазині: адреса товару закінчується його id
	const keyword = input.keyword || `${slugify(input.name) || 'tovar'}-${productId}`;
	await setKeyword(tx, `product_id=${productId}`, keyword);
};

export const saveProduct = async (id: number | null, body: Record<string, unknown>): Promise<{ id: number }> => {
	const input = parseProduct(body);
	await ensureSiteTables();
	await validateReferences(input);

	const productId = await withConnection(async tx => {
		if (id) {
			const updated = await tx.$executeRaw`
				UPDATE ${T.product} SET model = ${input.model}, sku = ${input.sku}, price = ${input.price},
					quantity = ${input.quantity}, minimum = ${input.minimum}, subtract = ${input.subtract ? 1 : 0},
					stock_status_id = ${input.stockStatusId}, status = ${input.status ? 1 : 0}, sort_order = ${input.sortOrder},
					manufacturer_id = ${input.manufacturerId}, image = ${input.image}, date_modified = NOW()
				WHERE product_id = ${id}`;
			if (!updated) throw new AdminError('Товар не знайдено', 404);
			await writeProductDetails(tx, id, input);
			return id;
		}

		await tx.$executeRaw`
			INSERT INTO ${T.product} SET model = ${input.model}, sku = ${input.sku}, upc = '', ean = '', jan = '', isbn = '',
				mpn = '', location = '', quantity = ${input.quantity}, stock_status_id = ${input.stockStatusId},
				image = ${input.image}, manufacturer_id = ${input.manufacturerId}, shipping = 1, price = ${input.price},
				points = 0, tax_class_id = 0, date_available = CURDATE(), weight_class_id = 1, length_class_id = 1,
				subtract = ${input.subtract ? 1 : 0}, minimum = ${input.minimum}, sort_order = ${input.sortOrder},
				status = ${input.status ? 1 : 0}, viewed = 0, date_added = NOW(), date_modified = NOW(),
				unixml_feed = '', unixml_link = '', noindex = 1, oct_stickers = ''`;
		const productId = await lastInsertId(tx);
		try {
			await writeProductDetails(tx, productId, input);
		} catch (error) {
			// MyISAM без транзакцій: прибираємо недостворений товар, щоб не лишати «сиріт»
			await deleteProductRows(tx, [productId]);
			throw error;
		}
		return productId;
	});

	invalidateCatalog();
	return { id: productId };
};

// ---------- видалення та масові дії ----------

const deleteProductRows = async (db: Tx | typeof prisma, ids: number[]) => {
	const list = Prisma.join(ids);
	const queries = Prisma.join(ids.map(id => `product_id=${id}`));
	await db.$executeRaw`DELETE FROM ${T.product} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_description} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_to_category} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_attribute} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_image} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_to_store} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_to_layout} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_special} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_discount} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_option} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${A.product_seo} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_option_value} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_filter} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_reward} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_to_download} WHERE product_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.product_related} WHERE product_id IN (${list}) OR related_id IN (${list})`;
	await db.$executeRaw`DELETE FROM ${T.seo_url} WHERE query IN (${queries})`;
};

/** Видаляє товари. Уже оформлені замовлення зберігають свою копію назви й ціни */
export const deleteProducts = async (ids: number[]) => {
	if (!ids.length) return;
	await ensureSiteTables();
	await deleteProductRows(prisma, ids);
	invalidateCatalog();
};

export const setProductsStatus = async (ids: number[], status: boolean) => {
	if (!ids.length) return;
	await prisma.$executeRaw`
		UPDATE ${T.product} SET status = ${status ? 1 : 0}, date_modified = NOW() WHERE product_id IN (${Prisma.join(ids)})`;
	invalidateCatalog();
};

/**
 * Масове перенесення в категорію.
 * move — товари лишаються лише в цій категорії (вона ж основна);
 * add — категорія додається до наявних (основною стає лише в товарів, у яких основної не було).
 * Старі адреси товарів не ламаються: сторінка знаходить товар за його адресою, canonical веде на нову категорію.
 */
export const setProductsCategory = async (ids: number[], categoryId: number, mode: 'move' | 'add') => {
	if (!ids.length) return { updated: 0 };
	const exists = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT category_id AS id FROM ${T.category} WHERE category_id = ${categoryId} LIMIT 1`;
	if (!exists.length) throw new AdminError('Категорію не знайдено — оновіть сторінку');
	const list = Prisma.join(ids);
	await prisma.$transaction(async tx => {
		if (mode === 'move') {
			await tx.$executeRaw`DELETE FROM ${T.product_to_category} WHERE product_id IN (${list})`;
			await tx.$executeRaw`
				INSERT INTO ${T.product_to_category} (product_id, category_id, main_category)
				VALUES ${Prisma.join(ids.map(id => Prisma.sql`(${id}, ${categoryId}, 1)`))}`;
		} else {
			await tx.$executeRaw`
				INSERT IGNORE INTO ${T.product_to_category} (product_id, category_id, main_category)
				VALUES ${Prisma.join(ids.map(id => Prisma.sql`(${id}, ${categoryId}, 0)`))}`;
			const withMain = await tx.$queryRaw<Array<{ id: number }>>`
				SELECT DISTINCT product_id AS id FROM ${T.product_to_category} WHERE main_category = 1 AND product_id IN (${list})`;
			const has = new Set(withMain.map(row => Number(row.id)));
			const orphans = ids.filter(id => !has.has(id));
			if (orphans.length) {
				await tx.$executeRaw`
					UPDATE ${T.product_to_category} SET main_category = 1
					WHERE category_id = ${categoryId} AND product_id IN (${Prisma.join(orphans)})`;
			}
		}
		await tx.$executeRaw`UPDATE ${T.product} SET date_modified = NOW() WHERE product_id IN (${list})`;
	});
	invalidateCatalog();
	return { updated: ids.length };
};
