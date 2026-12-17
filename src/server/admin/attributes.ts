/**
 * Характеристики (атрибути) і групи характеристик — як у OpenCart:
 * назва до 64 символів, обов'язкова група, порядок сортування.
 * Характеристику, яка є в товарах, і групу, в якій є характеристики, видалити не можна.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeText } from '../html';
import { invalidateCatalog } from '../catalog';
import { ensureSiteTables } from '../schema';
import { FILTER_ALIASES } from '@/config';
import { bool, DEFAULT_ATTRIBUTE_GROUP_ID, escapeLike, int, LANGUAGE_ID, lastInsertId, str, toNumber, withConnection } from './common';
import type { AdminAttributeForm, AdminAttributeGroup, AdminAttributeList, AdminAttributeSort, AdminAttributeValue } from '@/types/admin';
import { T, A } from '@/server/tables';

const MAX_PAGE_SIZE = 200;
const PREVIEW_VALUES = 6;

// Значення в товарі зберігаються текстом; кілька значень — через кому ("Audi, BMW"), як і у фільтрах сайту
const splitRaw = (text: string) =>
	text
		.split(',')
		.map(part => part.trim())
		.filter(Boolean);

/** Значення характеристик з кількістю товарів, найчастіші першими */
const collectValues = async (attributeIds: number[]): Promise<Map<number, AdminAttributeValue[]>> => {
	const result = new Map<number, AdminAttributeValue[]>();
	if (!attributeIds.length) return result;
	const rows = await prisma.$queryRaw<Array<{ attributeId: number; text: string }>>`
		SELECT attribute_id AS attributeId, text FROM ${T.product_attribute}
		WHERE language_id = ${LANGUAGE_ID} AND attribute_id IN (${Prisma.join(attributeIds)})`;
	const counts = new Map<number, Map<string, number>>();
	for (const row of rows) {
		const id = toNumber(row.attributeId);
		const byValue = counts.get(id) ?? new Map<string, number>();
		counts.set(id, byValue);
		for (const value of new Set(splitRaw(decodeText(row.text)))) byValue.set(value, (byValue.get(value) ?? 0) + 1);
	}
	for (const [id, byValue] of counts) {
		result.set(
			id,
			[...byValue]
				.map(([value, productCount]) => ({ value, productCount }))
				.sort((a, b) => b.productCount - a.productCount || a.value.localeCompare(b.value, 'uk'))
		);
	}
	return result;
};

// ---------- характеристики ----------

export interface AttributeListQuery {
	q?: string;
	groupId?: number;
	sort: AdminAttributeSort;
	order: 'asc' | 'desc';
	page: number;
	pageSize: number;
}

const SORT_COLUMNS: Record<AdminAttributeSort, Prisma.Sql> = {
	name: Prisma.sql`ad.name`,
	group: Prisma.sql`agd.name`,
	sort: Prisma.sql`a.sort_order`,
	products: Prisma.sql`productCount`,
};

export const listAttributes = async ({ q, groupId, sort, order, page, pageSize }: AttributeListQuery): Promise<AdminAttributeList> => {
	const size = Math.min(Math.max(pageSize, 1), MAX_PAGE_SIZE);
	const conditions: Prisma.Sql[] = [];
	const search = q?.trim().slice(0, 64);
	if (search) conditions.push(Prisma.sql`ad.name LIKE ${`%${escapeLike(search)}%`}`);
	if (groupId) conditions.push(Prisma.sql`a.attribute_group_id = ${groupId}`);
	const where = conditions.length ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
	const direction = order === 'desc' ? Prisma.sql`DESC` : Prisma.sql`ASC`;

	const [rows, totals] = await Promise.all([
		prisma.$queryRaw<Array<{ id: number; name: string | null; groupId: number; groupName: string | null; sortOrder: number; productCount: bigint }>>`
			SELECT a.attribute_id AS id, ad.name, a.attribute_group_id AS groupId, agd.name AS groupName, a.sort_order AS sortOrder,
				IFNULL(pc.total, 0) AS productCount
			FROM ${T.attribute} a
			LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			-- Один прохід по ${T.product_attribute}: індексу за attribute_id немає, підзапит на кожен рядок дуже повільний
			LEFT JOIN (
				SELECT attribute_id, COUNT(*) AS total FROM ${T.product_attribute} WHERE language_id = ${LANGUAGE_ID} GROUP BY attribute_id
			) pc ON pc.attribute_id = a.attribute_id
			LEFT JOIN ${T.attribute_group_description} agd ON agd.attribute_group_id = a.attribute_group_id AND agd.language_id = ${LANGUAGE_ID}
			${where}
			ORDER BY ${SORT_COLUMNS[sort]} ${direction}, ad.name ASC
			LIMIT ${size} OFFSET ${(page - 1) * size}`,
		prisma.$queryRaw<Array<{ total: bigint }>>`
			SELECT COUNT(*) AS total FROM ${T.attribute} a
			LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			${where}`,
	]);

	const values = await collectValues(rows.map(row => toNumber(row.id)));

	return {
		attributes: rows.map(row => ({
			id: toNumber(row.id),
			values: (values.get(toNumber(row.id)) ?? []).slice(0, PREVIEW_VALUES).map(item => item.value),
			valueCount: values.get(toNumber(row.id))?.length ?? 0,
			name: decodeText(row.name ?? '') || `Характеристика ${row.id}`,
			groupId: toNumber(row.groupId),
			groupName: decodeText(row.groupName ?? ''),
			sortOrder: toNumber(row.sortOrder),
			productCount: toNumber(row.productCount),
		})),
		totalCount: toNumber(totals[0]?.total),
		page,
		pageSize: size,
	};
};

export const getAttributeForm = async (id: number): Promise<AdminAttributeForm> => {
	const rows = await prisma.$queryRaw<Array<{ name: string | null; groupId: number; sortOrder: number; productCount: bigint }>>`
		SELECT ad.name, a.attribute_group_id AS groupId, a.sort_order AS sortOrder,
			(SELECT COUNT(DISTINCT pa.product_id) FROM ${T.product_attribute} pa WHERE pa.attribute_id = a.attribute_id) AS productCount
		FROM ${T.attribute} a
		LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
		WHERE a.attribute_id = ${id}`;
	const row = rows[0];
	if (!row) throw new AdminError('Характеристику не знайдено', 404);
	const values = await collectValues([id]);
	return {
		id,
		values: values.get(id) ?? [],
		name: decodeText(row.name ?? ''),
		groupId: toNumber(row.groupId),
		sortOrder: toNumber(row.sortOrder),
		productCount: toNumber(row.productCount),
	};
};

/** Назви характеристик унікальні: форма товару знаходить характеристику саме за назвою */
const assertUniqueAttributeName = async (name: string, exceptId: number) => {
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
		SELECT attribute_id AS id, name FROM ${T.attribute_description} WHERE language_id = ${LANGUAGE_ID} AND attribute_id <> ${exceptId}`;
	const lower = name.toLowerCase();
	if (rows.some(row => decodeText(row.name).toLowerCase() === lower)) {
		throw new AdminError(`Характеристика «${name}» вже є`, 409);
	}
};

const assertGroupExists = async (groupId: number) => {
	const rows = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT attribute_group_id AS id FROM ${T.attribute_group} WHERE attribute_group_id = ${groupId}`;
	if (!rows.length) throw new AdminError('Оберіть групу характеристик');
};

export const saveAttribute = async (id: number | null, body: Record<string, unknown>): Promise<{ id: number }> => {
	const name = str(body.name, 64, 'Назва', true);
	const groupId = int(body.groupId, 'Група', { min: 1 });
	const sortOrder = int(body.sortOrder, 'Порядок сортування', { min: -100000, max: 100000 });
	await assertGroupExists(groupId);
	await assertUniqueAttributeName(name, id ?? 0);

	const attributeId = await withConnection(async tx => {
		if (id) {
			const updated = await tx.$executeRaw`
				UPDATE ${T.attribute} SET attribute_group_id = ${groupId}, sort_order = ${sortOrder} WHERE attribute_id = ${id}`;
			// MySQL повертає 0 змінених рядків, якщо значення ті самі, тому перевіряємо існування окремо
			if (!updated) {
				const exists = await tx.$queryRaw<Array<{ id: number }>>`SELECT attribute_id AS id FROM ${T.attribute} WHERE attribute_id = ${id}`;
				if (!exists.length) throw new AdminError('Характеристику не знайдено', 404);
			}
			await tx.$executeRaw`
				INSERT INTO ${T.attribute_description} (attribute_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})
				ON DUPLICATE KEY UPDATE name = VALUES(name)`;
			return id;
		}
		await tx.$executeRaw`INSERT INTO ${T.attribute} (attribute_group_id, sort_order) VALUES (${groupId}, ${sortOrder})`;
		const newId = await lastInsertId(tx);
		await tx.$executeRaw`
			INSERT INTO ${T.attribute_description} (attribute_id, language_id, name) VALUES (${newId}, ${LANGUAGE_ID}, ${name})`;
		return newId;
	});

	invalidateCatalog();
	return { id: attributeId };
};

/**
 * Перейменовує значення в усіх товарах (якщо нове вже є — значення зливаються).
 * В інших значеннях того ж товару нічого не змінюється.
 */
export const renameAttributeValue = async (attributeId: number, body: Record<string, unknown>) => {
	const from = str(body.from, 255, 'Значення', true);
	const to = str(body.to, 255, 'Нове значення', true);
	if (to.includes(',')) throw new AdminError('Значення не може містити кому: кома розділяє кілька значень');
	if (from === to) return { updated: 0 };

	const rows = await prisma.$queryRaw<Array<{ productId: number; text: string }>>`
		SELECT product_id AS productId, text FROM ${T.product_attribute}
		WHERE language_id = ${LANGUAGE_ID} AND attribute_id = ${attributeId}`;
	const byText = new Map<string, number[]>();
	for (const row of rows) {
		const values = valuesOf(row.text);
		if (!values.includes(from)) continue;
		groupByText(byText, joinValues(values.map(value => (value === from ? to : value))), toNumber(row.productId));
	}
	if (!byText.size) throw new AdminError(`Значення «${from}» не знайдено`, 404);
	const updated = await updateTexts(attributeId, byText);
	invalidateCatalog();
	return { updated };
};

/** Значення з тексту товару: розкодовані, без повторів */
const valuesOf = (text: string) => [...new Set(splitRaw(decodeText(text)))];
const joinValues = (values: string[]) => [...new Set(values)].join(', ');

// Групуємо товари за новим текстом, щоб оновити кожну групу одним запитом
const groupByText = (byText: Map<string, number[]>, text: string, productId: number) => {
	const ids = byText.get(text) ?? [];
	ids.push(productId);
	byText.set(text, ids);
};

const updateTexts = async (attributeId: number, byText: Map<string, number[]>) => {
	let updated = 0;
	for (const [text, ids] of byText) {
		for (let start = 0; start < ids.length; start += 1000) {
			updated += await prisma.$executeRaw`
				UPDATE ${T.product_attribute} SET text = ${text}
				WHERE language_id = ${LANGUAGE_ID} AND attribute_id = ${attributeId} AND product_id IN (${Prisma.join(ids.slice(start, start + 1000))})`;
		}
	}
	return updated;
};

const PROTECTED_ATTRIBUTE_IDS = new Set(Object.values(FILTER_ALIASES));

/**
 * Видаляє характеристику, перенісши її значення в іншу зі збереженням прив'язки до товарів.
 * Якщо товар уже має цільову характеристику — значення об'єднуються ("Audi" + "BMW" → "Audi, BMW").
 * Налаштування категорій (показ, фільтр) переносяться туди, де для цільової їх ще немає.
 * Таблиці OpenCart без транзакцій (MyISAM), тому кроки впорядковані так, щоб повторний запуск після збою доводив справу до кінця.
 */
export const mergeAttribute = async (sourceId: number, body: Record<string, unknown>) => {
	const targetId = int(body.targetId, 'Характеристика, куди перенести значення', { min: 1 });
	if (targetId === sourceId) throw new AdminError('Оберіть іншу характеристику');
	if (PROTECTED_ATTRIBUTE_IDS.has(sourceId)) {
		throw new AdminError('Цю характеристику видалити не можна: на неї посилаються адреси фільтрів сайту (марка, модель, місце, колір)');
	}
	const existing = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT attribute_id AS id FROM ${T.attribute} WHERE attribute_id IN (${sourceId}, ${targetId})`;
	if (!existing.some(row => toNumber(row.id) === sourceId)) throw new AdminError('Характеристику не знайдено', 404);
	if (!existing.some(row => toNumber(row.id) === targetId)) throw new AdminError('Характеристику, куди переносити значення, не знайдено');

	const rows = await prisma.$queryRaw<Array<{ productId: number; attributeId: number; languageId: number; text: string }>>`
		SELECT product_id AS productId, attribute_id AS attributeId, language_id AS languageId, text FROM ${T.product_attribute}
		WHERE attribute_id IN (${sourceId}, ${targetId})`;
	const targetTexts = new Map<string, string>();
	for (const row of rows) if (toNumber(row.attributeId) === targetId) targetTexts.set(`${row.productId}:${row.languageId}`, row.text);

	// 1. Товари з обома характеристиками: дописуємо значення в цільову
	const conflicts: Array<{ productId: number; languageId: number; text: string }> = [];
	for (const row of rows) {
		if (toNumber(row.attributeId) !== sourceId) continue;
		const targetText = targetTexts.get(`${row.productId}:${row.languageId}`);
		if (targetText === undefined) continue;
		conflicts.push({
			productId: toNumber(row.productId),
			languageId: toNumber(row.languageId),
			text: joinValues([...valuesOf(targetText), ...valuesOf(row.text)]),
		});
	}
	for (const item of conflicts) {
		await prisma.$executeRaw`
			UPDATE ${T.product_attribute} SET text = ${item.text}
			WHERE product_id = ${item.productId} AND attribute_id = ${targetId} AND language_id = ${item.languageId}`;
		await prisma.$executeRaw`
			DELETE FROM ${T.product_attribute} WHERE product_id = ${item.productId} AND attribute_id = ${sourceId} AND language_id = ${item.languageId}`;
	}
	// 2. Решта товарів: просто переприв'язуємо рядки до цільової характеристики
	const moved = await prisma.$executeRaw`UPDATE ${T.product_attribute} SET attribute_id = ${targetId} WHERE attribute_id = ${sourceId}`;

	// 3. Налаштування в категоріях і сама характеристика
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT IGNORE INTO ${A.category_attribute} (category_id, attribute_id, show_in_product, is_filter, sort_order)
		SELECT category_id, ${targetId}, show_in_product, is_filter, sort_order FROM ${A.category_attribute} WHERE attribute_id = ${sourceId}`;
	await prisma.$executeRaw`DELETE FROM ${A.category_attribute} WHERE attribute_id = ${sourceId}`;
	await prisma.$executeRaw`DELETE FROM ${T.attribute} WHERE attribute_id = ${sourceId}`;
	await prisma.$executeRaw`DELETE FROM ${T.attribute_description} WHERE attribute_id = ${sourceId}`;

	invalidateCatalog();
	return { targetId, moved, merged: conflicts.length };
};

export const deleteAttributes = async (ids: number[]) => {
	if (!ids.length) return { deleted: 0 };
	const used = await prisma.$queryRaw<Array<{ id: number; name: string | null; products: bigint }>>`
		SELECT pa.attribute_id AS id, ad.name, COUNT(DISTINCT pa.product_id) AS products
		FROM ${T.product_attribute} pa
		LEFT JOIN ${T.attribute_description} ad ON ad.attribute_id = pa.attribute_id AND ad.language_id = ${LANGUAGE_ID}
		WHERE pa.attribute_id IN (${Prisma.join(ids)})
		GROUP BY pa.attribute_id, ad.name`;
	if (used.length) {
		const list = used
			.slice(0, 5)
			.map(row => `«${decodeText(row.name ?? '')}» — ${toNumber(row.products)}`)
			.join(', ');
		throw new AdminError(
			`Не можна видалити: характеристика використовується в товарах (${list}${used.length > 5 ? ', …' : ''}). ` +
				'Відкрийте характеристику й видаліть її з перенесенням значень в іншу.',
			409
		);
	}
	await ensureSiteTables();
	const list = Prisma.join(ids);
	await prisma.$executeRaw`DELETE FROM ${T.attribute} WHERE attribute_id IN (${list})`;
	await prisma.$executeRaw`DELETE FROM ${T.attribute_description} WHERE attribute_id IN (${list})`;
	await prisma.$executeRaw`DELETE FROM ${A.category_attribute} WHERE attribute_id IN (${list})`;
	invalidateCatalog();
	return { deleted: ids.length };
};

// ---------- групи ----------

export const listAttributeGroups = async (): Promise<AdminAttributeGroup[]> => {
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string | null; sortOrder: number; showOnSite: number; attributeCount: bigint }>>`
		SELECT ag.attribute_group_id AS id, agd.name, ag.sort_order AS sortOrder, ag.show_on_site AS showOnSite,
			(SELECT COUNT(*) FROM ${T.attribute} a WHERE a.attribute_group_id = ag.attribute_group_id) AS attributeCount
		FROM ${T.attribute_group} ag
		LEFT JOIN ${T.attribute_group_description} agd ON agd.attribute_group_id = ag.attribute_group_id AND agd.language_id = ${LANGUAGE_ID}
		ORDER BY agd.name`;
	return rows.map(row => ({
		id: toNumber(row.id),
		name: decodeText(row.name ?? '') || `Група ${row.id}`,
		sortOrder: toNumber(row.sortOrder),
		showOnSite: Boolean(toNumber(row.showOnSite)),
		attributeCount: toNumber(row.attributeCount),
		isDefault: toNumber(row.id) === DEFAULT_ATTRIBUTE_GROUP_ID,
	}));
};

export const getAttributeGroup = async (id: number): Promise<AdminAttributeGroup> => {
	const group = (await listAttributeGroups()).find(item => item.id === id);
	if (!group) throw new AdminError('Групу не знайдено', 404);
	return group;
};

export const saveAttributeGroup = async (id: number | null, body: Record<string, unknown>): Promise<{ id: number }> => {
	const name = str(body.name, 64, 'Назва групи', true);
	const sortOrder = int(body.sortOrder, 'Порядок сортування', { min: -100000, max: 100000 });
	const showOnSite = body.showOnSite === undefined ? true : bool(body.showOnSite);

	const groupId = await withConnection(async tx => {
		if (id) {
			const exists = await tx.$queryRaw<Array<{ id: number }>>`
				SELECT attribute_group_id AS id FROM ${T.attribute_group} WHERE attribute_group_id = ${id}`;
			if (!exists.length) throw new AdminError('Групу не знайдено', 404);
			await tx.$executeRaw`
				UPDATE ${T.attribute_group} SET sort_order = ${sortOrder}, show_on_site = ${showOnSite ? 1 : 0} WHERE attribute_group_id = ${id}`;
			await tx.$executeRaw`
				INSERT INTO ${T.attribute_group_description} (attribute_group_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})
				ON DUPLICATE KEY UPDATE name = VALUES(name)`;
			return id;
		}
		await tx.$executeRaw`INSERT INTO ${T.attribute_group} (sort_order, show_on_site) VALUES (${sortOrder}, ${showOnSite ? 1 : 0})`;
		const newId = await lastInsertId(tx);
		await tx.$executeRaw`
			INSERT INTO ${T.attribute_group_description} (attribute_group_id, language_id, name) VALUES (${newId}, ${LANGUAGE_ID}, ${name})`;
		return newId;
	});

	invalidateCatalog();
	return { id: groupId };
};

export const deleteAttributeGroup = async (id: number) => {
	if (id === DEFAULT_ATTRIBUTE_GROUP_ID) {
		throw new AdminError('Цю групу видалити не можна: у неї потрапляють нові характеристики з форми товару');
	}
	const [count] = await prisma.$queryRaw<Array<{ total: bigint }>>`
		SELECT COUNT(*) AS total FROM ${T.attribute} WHERE attribute_group_id = ${id}`;
	if (toNumber(count?.total)) {
		throw new AdminError(`Не можна видалити: у групі ${toNumber(count.total)} характеристик. Спершу перенесіть або видаліть їх.`, 409);
	}
	await prisma.$executeRaw`DELETE FROM ${T.attribute_group} WHERE attribute_group_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM ${T.attribute_group_description} WHERE attribute_group_id = ${id}`;
	invalidateCatalog();
	return { ok: true };
};
