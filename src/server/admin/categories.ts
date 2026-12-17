/**
 * Категорії в адмінці: дерево, створення, редагування, видалення
 * і налаштування характеристик категорії (що показувати в товарі, що є фільтром).
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeEntities, decodeText } from '../html';
import { invalidateCatalog } from '../catalog';
import { ensureSiteTables } from '../schema';
import { FILTER_ALIASES } from '@/config';
import { bool, getKeyword, imagePath, int, LANGUAGE_ID, lastInsertId, setKeyword, slugify, STORE_ID, str, toNumber, withConnection } from './common';
import type { AdminCategory, AdminCategoryAttribute, AdminCategoryAttributes, AdminCategoryAttributeSetting, AdminCategoryForm } from '@/types/admin';
import { T, A } from '@/server/tables';

interface RawCategory {
	id: number;
	parentId: number;
	sortOrder: number;
	status: number;
	name: string | null;
	keyword: string | null;
	products: bigint | number;
}

const loadCategories = () =>
	prisma.$queryRaw<RawCategory[]>`
		SELECT c.category_id AS id, c.parent_id AS parentId, c.sort_order AS sortOrder, c.status, cd.name, su.keyword,
			(SELECT COUNT(*) FROM ${T.product_to_category} pc WHERE pc.category_id = c.category_id) AS products
		FROM ${T.category} c
		LEFT JOIN ${T.category_description} cd ON cd.category_id = c.category_id AND cd.language_id = ${LANGUAGE_ID}
		LEFT JOIN ${T.seo_url} su ON su.query = CONCAT('category_id=', c.category_id)
			AND su.store_id = ${STORE_ID} AND su.language_id = ${LANGUAGE_ID}`;

/** Усі категорії (і вимкнені) у порядку дерева */
export const getAdminCategories = async (): Promise<AdminCategory[]> => {
	const rows = await loadCategories();
	const children = new Map<number, RawCategory[]>();
	const ids = new Set(rows.map(row => toNumber(row.id)));
	for (const row of rows) {
		// Категорії з неіснуючим батьком показуємо в корені, щоб їх можна було виправити
		const parentId = ids.has(toNumber(row.parentId)) ? toNumber(row.parentId) : 0;
		children.set(parentId, [...(children.get(parentId) ?? []), row]);
	}

	const result: AdminCategory[] = [];
	const visit = (parentId: number, level: number, seen: Set<number>): number => {
		let total = 0;
		const list = (children.get(parentId) ?? []).sort(
			(a, b) => toNumber(a.sortOrder) - toNumber(b.sortOrder) || (a.name ?? '').localeCompare(b.name ?? '', 'uk')
		);
		for (const row of list) {
			const id = toNumber(row.id);
			if (seen.has(id)) continue; // захист від циклів у даних
			seen.add(id);
			const category: AdminCategory = {
				id,
				parentId,
				level,
				name: decodeText(row.name ?? '') || `Категорія ${id}`,
				keyword: row.keyword ?? '',
				status: Boolean(toNumber(row.status)),
				sortOrder: toNumber(row.sortOrder),
				productCount: toNumber(row.products),
				branchCount: 0,
			};
			result.push(category);
			category.branchCount = category.productCount + visit(id, level + 1, seen);
			total += category.branchCount;
		}
		return total;
	};
	visit(0, 0, new Set());
	return result;
};

/** id категорії та всіх її підкатегорій */
export const getBranchIds = async (categoryId: number): Promise<number[]> => {
	const rows = await prisma.$queryRaw<Array<{ id: number; parentId: number }>>`
		SELECT category_id AS id, parent_id AS parentId FROM ${T.category}`;
	const children = new Map<number, number[]>();
	for (const row of rows) {
		const parentId = toNumber(row.parentId);
		children.set(parentId, [...(children.get(parentId) ?? []), toNumber(row.id)]);
	}
	const branch = new Set<number>();
	const queue = [categoryId];
	while (queue.length) {
		const id = queue.pop()!;
		if (branch.has(id)) continue;
		branch.add(id);
		queue.push(...(children.get(id) ?? []));
	}
	return [...branch];
};

// ---------- форма категорії ----------

export const getCategoryForm = async (id: number): Promise<AdminCategoryForm> => {
	const rows = await prisma.$queryRaw<
		Array<{
			parentId: number;
			status: number;
			sortOrder: number;
			image: string | null;
			name: string | null;
			description: string | null;
			metaTitle: string | null;
			metaDescription: string | null;
			metaH1: string | null;
			noindex: number;
		}>
	>`
		SELECT c.parent_id AS parentId, c.status, c.noindex, c.sort_order AS sortOrder, c.image,
			cd.name, cd.description, cd.meta_title AS metaTitle, cd.meta_description AS metaDescription, cd.meta_h1 AS metaH1
		FROM ${T.category} c
		LEFT JOIN ${T.category_description} cd ON cd.category_id = c.category_id AND cd.language_id = ${LANGUAGE_ID}
		WHERE c.category_id = ${id}`;
	const row = rows[0];
	if (!row) throw new AdminError('Категорію не знайдено', 404);

	return {
		id,
		parentId: toNumber(row.parentId),
		name: decodeText(row.name ?? ''),
		status: Boolean(toNumber(row.status)),
		sortOrder: toNumber(row.sortOrder),
		image: row.image ?? '',
		description: decodeEntities(row.description ?? ''),
		metaTitle: decodeText(row.metaTitle ?? ''),
		metaDescription: decodeText(row.metaDescription ?? ''),
		metaH1: decodeText(row.metaH1 ?? ''),
		indexable: toNumber(row.noindex) !== 0,
		keyword: await getKeyword(`category_id=${id}`),
	};
};

const parseCategoryForm = (body: Record<string, unknown>) => ({
	parentId: int(body.parentId, 'Батьківська категорія'),
	name: str(body.name, 255, 'Назва', true),
	status: bool(body.status),
	sortOrder: int(body.sortOrder, 'Порядок', { min: -100000, max: 100000 }),
	image: imagePath(body.image, 'Зображення'),
	description: str(body.description, 60000, 'Опис'),
	metaTitle: str(body.metaTitle, 255, 'Meta title'),
	metaDescription: str(body.metaDescription, 255, 'Meta description'),
	metaH1: str(body.metaH1, 255, 'H1'),
	indexable: body.indexable === undefined ? true : bool(body.indexable),
	keyword: str(body.keyword, 200, 'SEO-адреса').toLowerCase(),
});

/** Перебудовує category_path (шляхи від кореня), як це робить OpenCart */
const rebuildCategoryPaths = async () => {
	const rows = await prisma.$queryRaw<Array<{ id: number; parentId: number }>>`
		SELECT category_id AS id, parent_id AS parentId FROM ${T.category}`;
	const parentOf = new Map(rows.map(row => [toNumber(row.id), toNumber(row.parentId)]));
	const values: Prisma.Sql[] = [];
	for (const id of parentOf.keys()) {
		const path: number[] = [];
		for (let current = id; current && !path.includes(current) && parentOf.has(current); current = parentOf.get(current)!) {
			path.unshift(current);
		}
		path.forEach((pathId, level) => values.push(Prisma.sql`(${id}, ${pathId}, ${level})`));
	}
	await prisma.$executeRaw`DELETE FROM ${T.category_path}`;
	for (let start = 0; start < values.length; start += 500) {
		await prisma.$executeRaw`
			INSERT INTO ${T.category_path} (category_id, path_id, level) VALUES ${Prisma.join(values.slice(start, start + 500))}`;
	}
};

export const saveCategory = async (id: number | null, body: Record<string, unknown>): Promise<{ id: number }> => {
	const form = parseCategoryForm(body);

	if (form.parentId) {
		const parent = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT category_id AS id FROM ${T.category} WHERE category_id = ${form.parentId}`;
		if (!parent.length) throw new AdminError('Батьківську категорію не знайдено');
		if (id && (await getBranchIds(id)).includes(form.parentId)) {
			throw new AdminError('Категорію не можна вкласти саму в себе або в її підкатегорію');
		}
	}

	const categoryId = await withConnection(async tx => {
		let categoryId = id;
		if (categoryId) {
			const updated = await tx.$executeRaw`
				UPDATE ${T.category} SET parent_id = ${form.parentId}, status = ${form.status ? 1 : 0},
					sort_order = ${form.sortOrder}, image = ${form.image}, noindex = ${form.indexable ? 1 : 0}, date_modified = NOW()
				WHERE category_id = ${categoryId}`;
			if (!updated) throw new AdminError('Категорію не знайдено', 404);
		} else {
			await tx.$executeRaw`
				INSERT INTO ${T.category} SET image = ${form.image}, parent_id = ${form.parentId}, top = 0, \`column\` = 1,
					sort_order = ${form.sortOrder}, status = ${form.status ? 1 : 0}, page_group_links = '', noindex = ${form.indexable ? 1 : 0},
					date_added = NOW(), date_modified = NOW()`;
			categoryId = await lastInsertId(tx);
			await tx.$executeRaw`INSERT IGNORE INTO ${T.category_to_store} (category_id, store_id) VALUES (${categoryId}, ${STORE_ID})`;
		}

		await tx.$executeRaw`
			INSERT INTO ${T.category_description}
				(category_id, language_id, name, description, meta_title, meta_description, meta_keyword, meta_h1)
			VALUES (${categoryId}, ${LANGUAGE_ID}, ${form.name}, ${form.description}, ${form.metaTitle},
				${form.metaDescription}, '', ${form.metaH1})
			ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), meta_title = VALUES(meta_title),
				meta_description = VALUES(meta_description), meta_h1 = VALUES(meta_h1)`;

		await setKeyword(tx, `category_id=${categoryId}`, form.keyword || slugify(form.name) || `category-${categoryId}`);
		return categoryId;
	});

	await rebuildCategoryPaths();
	invalidateCatalog();
	return { id: categoryId };
};

export const deleteCategory = async (id: number) => {
	const children = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT category_id AS id FROM ${T.category} WHERE parent_id = ${id} LIMIT 1`;
	if (children.length) throw new AdminError('Спершу видаліть або перенесіть підкатегорії', 409);

	await ensureSiteTables();
	await prisma.$executeRaw`DELETE FROM ${T.category} WHERE category_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.category_description} WHERE category_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.category_to_store} WHERE category_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.category_to_layout} WHERE category_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.category_filter} WHERE category_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.category_path} WHERE category_id = ${id} OR path_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.product_to_category} WHERE category_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.seo_url} WHERE query = ${`category_id=${id}`}`;
	await prisma.$executeRaw`DELETE FROM ${A.category_attribute} WHERE category_id = ${id}`;
	invalidateCatalog();
};

// ---------- характеристики категорії ----------

const DEFAULT_FILTER_IDS = new Set(Object.values(FILTER_ALIASES));

const loadSettings = async (categoryId: number) => {
	const rows = await prisma.$queryRaw<Array<{ attributeId: number; isShown: number; isFilter: number; sortOrder: number }>>`
		SELECT attribute_id AS attributeId, show_in_product AS isShown, is_filter AS isFilter, sort_order AS sortOrder
		FROM ${A.category_attribute} WHERE category_id = ${categoryId}`;
	return new Map(
		rows.map(row => [
			toNumber(row.attributeId),
			{ showInProduct: Boolean(toNumber(row.isShown)), isFilter: Boolean(toNumber(row.isFilter)), sortOrder: toNumber(row.sortOrder) },
		])
	);
};

export const getCategoryAttributes = async (categoryId: number): Promise<AdminCategoryAttributes> => {
	await ensureSiteTables();
	const categories = await getAdminCategories();
	const byId = new Map(categories.map(category => [category.id, category]));
	const category = byId.get(categoryId);
	if (!category) throw new AdminError('Категорію не знайдено', 404);

	// Свої налаштування або найближчого батька
	let settings = await loadSettings(categoryId);
	let source: AdminCategoryAttributes['source'] = settings.size ? 'own' : 'default';
	let inheritedFrom: AdminCategoryAttributes['inheritedFrom'] = null;
	for (let parent = byId.get(category.parentId); !settings.size && parent; parent = byId.get(parent.parentId)) {
		const parentSettings = await loadSettings(parent.id);
		if (parentSettings.size) {
			settings = parentSettings;
			source = 'inherited';
			inheritedFrom = { id: parent.id, name: parent.name };
		}
	}

	const branch = await getBranchIds(categoryId);
	const [stats, totals, attributes] = await Promise.all([
		prisma.$queryRaw<Array<{ attributeId: number; products: bigint; valueCount: bigint; samples: string | null }>>`
			SELECT pa.attribute_id AS attributeId, COUNT(DISTINCT pa.product_id) AS products,
				COUNT(DISTINCT pa.text) AS valueCount,
				SUBSTRING_INDEX(GROUP_CONCAT(DISTINCT pa.text ORDER BY pa.text SEPARATOR '||'), '||', 6) AS samples
			FROM ${T.product_attribute} pa
			JOIN ${T.product_to_category} pc ON pc.product_id = pa.product_id AND pc.category_id IN (${Prisma.join(branch)})
			WHERE pa.language_id = ${LANGUAGE_ID}
			GROUP BY pa.attribute_id`,
		prisma.$queryRaw<Array<{ total: bigint }>>`
			SELECT COUNT(DISTINCT product_id) AS total FROM ${T.product_to_category}
			WHERE category_id IN (${Prisma.join(branch)})`,
		prisma.$queryRaw<Array<{ id: number; name: string; groupId: number; groupName: string | null; sortOrder: number; shown: number }>>`
			SELECT a.attribute_id AS id, ad.name, a.attribute_group_id AS groupId, agd.name AS groupName, a.sort_order AS sortOrder,
				IFNULL(ag.show_on_site, 1) AS shown
			FROM ${T.attribute} a
			JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			LEFT JOIN ${T.attribute_group} ag ON ag.attribute_group_id = a.attribute_group_id
			LEFT JOIN ${T.attribute_group_description} agd ON agd.attribute_group_id = a.attribute_group_id
				AND agd.language_id = ${LANGUAGE_ID}`,
	]);

	const attributeById = new Map(attributes.map(row => [toNumber(row.id), row]));
	const statsById = new Map(stats.map(row => [toNumber(row.attributeId), row]));
	// Характеристики товарів категорії + ті, що вже є в налаштуваннях
	const ids = new Set([...statsById.keys(), ...settings.keys()].filter(id => attributeById.has(id)));

	const list: AdminCategoryAttribute[] = [...ids].map(attributeId => {
		const attribute = attributeById.get(attributeId)!;
		const stat = statsById.get(attributeId);
		const setting = settings.get(attributeId);
		const hidden = !toNumber(attribute.shown);
		return {
			attributeId,
			name: decodeText(attribute.name),
			groupName: decodeText(attribute.groupName ?? ''),
			productCount: toNumber(stat?.products),
			valueCount: toNumber(stat?.valueCount),
			samples: (stat?.samples ?? '')
				.split('||')
				.map(value => decodeText(value).slice(0, 60))
				.filter(Boolean)
				.slice(0, 5),
			// Без налаштувань — як працює сайт за замовчуванням
			showInProduct: setting ? setting.showInProduct : !hidden,
			isFilter: setting ? setting.isFilter : source === 'default' && DEFAULT_FILTER_IDS.has(attributeId),
			sortOrder: setting?.sortOrder ?? 0,
		};
	});

	list.sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name, 'uk'));

	return {
		categoryId,
		categoryName: category.name,
		productCount: toNumber(totals[0]?.total),
		source,
		inheritedFrom,
		attributes: list,
	};
};

/** Зберігає налаштування характеристик категорії; порожній список — успадковувати від батька */
export const saveCategoryAttributes = async (categoryId: number, body: Record<string, unknown>) => {
	await ensureSiteTables();
	const exists = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT category_id AS id FROM ${T.category} WHERE category_id = ${categoryId}`;
	if (!exists.length) throw new AdminError('Категорію не знайдено', 404);

	const raw = Array.isArray(body.attributes) ? body.attributes : null;
	if (!raw || raw.length > 2000) throw new AdminError('Невірний список характеристик');

	const settings = new Map<number, AdminCategoryAttributeSetting>();
	for (const item of raw as Array<Record<string, unknown>>) {
		const attributeId = int(item?.attributeId, 'Характеристика', { min: 1 });
		settings.set(attributeId, {
			attributeId,
			showInProduct: bool(item.showInProduct),
			isFilter: bool(item.isFilter),
			sortOrder: int(item.sortOrder, 'Порядок фільтра', { min: -10000, max: 10000 }),
		});
	}

	if (settings.size) {
		const known = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT attribute_id AS id FROM ${T.attribute} WHERE attribute_id IN (${Prisma.join([...settings.keys()])})`;
		if (known.length !== settings.size) throw new AdminError('Деяких характеристик уже немає — оновіть сторінку');
	}

	await prisma.$transaction([
		prisma.$executeRaw`DELETE FROM ${A.category_attribute} WHERE category_id = ${categoryId}`,
		...(settings.size
			? [
					prisma.$executeRaw`
						INSERT INTO ${A.category_attribute} (category_id, attribute_id, show_in_product, is_filter, sort_order)
						VALUES ${Prisma.join(
							[...settings.values()].map(
								setting => Prisma.sql`(${categoryId}, ${setting.attributeId}, ${setting.showInProduct ? 1 : 0},
									${setting.isFilter ? 1 : 0}, ${setting.sortOrder})`
							)
						)}`,
				]
			: []),
	]);
	invalidateCatalog();
};
