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
import { bool, DEFAULT_ATTRIBUTE_GROUP_ID, escapeLike, int, LANGUAGE_ID, lastInsertId, str, toNumber, withConnection } from './common';
import type { AdminAttributeForm, AdminAttributeGroup, AdminAttributeList, AdminAttributeSort } from '@/types/admin';

const MAX_PAGE_SIZE = 200;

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
			FROM oc_attribute a
			LEFT JOIN oc_attribute_description ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			-- Один прохід по oc_product_attribute: індексу за attribute_id немає, підзапит на кожен рядок дуже повільний
			LEFT JOIN (
				SELECT attribute_id, COUNT(*) AS total FROM oc_product_attribute WHERE language_id = ${LANGUAGE_ID} GROUP BY attribute_id
			) pc ON pc.attribute_id = a.attribute_id
			LEFT JOIN oc_attribute_group_description agd ON agd.attribute_group_id = a.attribute_group_id AND agd.language_id = ${LANGUAGE_ID}
			${where}
			ORDER BY ${SORT_COLUMNS[sort]} ${direction}, ad.name ASC
			LIMIT ${size} OFFSET ${(page - 1) * size}`,
		prisma.$queryRaw<Array<{ total: bigint }>>`
			SELECT COUNT(*) AS total FROM oc_attribute a
			LEFT JOIN oc_attribute_description ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
			${where}`,
	]);

	return {
		attributes: rows.map(row => ({
			id: toNumber(row.id),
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
			(SELECT COUNT(DISTINCT pa.product_id) FROM oc_product_attribute pa WHERE pa.attribute_id = a.attribute_id) AS productCount
		FROM oc_attribute a
		LEFT JOIN oc_attribute_description ad ON ad.attribute_id = a.attribute_id AND ad.language_id = ${LANGUAGE_ID}
		WHERE a.attribute_id = ${id}`;
	const row = rows[0];
	if (!row) throw new AdminError('Характеристику не знайдено', 404);
	return {
		id,
		name: decodeText(row.name ?? ''),
		groupId: toNumber(row.groupId),
		sortOrder: toNumber(row.sortOrder),
		productCount: toNumber(row.productCount),
	};
};

/** Назви характеристик унікальні: форма товару знаходить характеристику саме за назвою */
const assertUniqueAttributeName = async (name: string, exceptId: number) => {
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
		SELECT attribute_id AS id, name FROM oc_attribute_description WHERE language_id = ${LANGUAGE_ID} AND attribute_id <> ${exceptId}`;
	const lower = name.toLowerCase();
	if (rows.some(row => decodeText(row.name).toLowerCase() === lower)) {
		throw new AdminError(`Характеристика «${name}» вже є`, 409);
	}
};

const assertGroupExists = async (groupId: number) => {
	const rows = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT attribute_group_id AS id FROM oc_attribute_group WHERE attribute_group_id = ${groupId}`;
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
				UPDATE oc_attribute SET attribute_group_id = ${groupId}, sort_order = ${sortOrder} WHERE attribute_id = ${id}`;
			// MySQL повертає 0 змінених рядків, якщо значення ті самі, тому перевіряємо існування окремо
			if (!updated) {
				const exists = await tx.$queryRaw<Array<{ id: number }>>`SELECT attribute_id AS id FROM oc_attribute WHERE attribute_id = ${id}`;
				if (!exists.length) throw new AdminError('Характеристику не знайдено', 404);
			}
			await tx.$executeRaw`
				INSERT INTO oc_attribute_description (attribute_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})
				ON DUPLICATE KEY UPDATE name = VALUES(name)`;
			return id;
		}
		await tx.$executeRaw`INSERT INTO oc_attribute (attribute_group_id, sort_order) VALUES (${groupId}, ${sortOrder})`;
		const newId = await lastInsertId(tx);
		await tx.$executeRaw`
			INSERT INTO oc_attribute_description (attribute_id, language_id, name) VALUES (${newId}, ${LANGUAGE_ID}, ${name})`;
		return newId;
	});

	invalidateCatalog();
	return { id: attributeId };
};

export const deleteAttributes = async (ids: number[]) => {
	if (!ids.length) return { deleted: 0 };
	const used = await prisma.$queryRaw<Array<{ id: number; name: string | null; products: bigint }>>`
		SELECT pa.attribute_id AS id, ad.name, COUNT(DISTINCT pa.product_id) AS products
		FROM oc_product_attribute pa
		LEFT JOIN oc_attribute_description ad ON ad.attribute_id = pa.attribute_id AND ad.language_id = ${LANGUAGE_ID}
		WHERE pa.attribute_id IN (${Prisma.join(ids)})
		GROUP BY pa.attribute_id, ad.name`;
	if (used.length) {
		const list = used
			.slice(0, 5)
			.map(row => `«${decodeText(row.name ?? '')}» — ${toNumber(row.products)}`)
			.join(', ');
		throw new AdminError(
			`Не можна видалити: характеристика використовується в товарах (${list}${used.length > 5 ? ', …' : ''}). ` +
				'Спершу приберіть її з товарів.',
			409
		);
	}
	await ensureSiteTables();
	const list = Prisma.join(ids);
	await prisma.$executeRaw`DELETE FROM oc_attribute WHERE attribute_id IN (${list})`;
	await prisma.$executeRaw`DELETE FROM oc_attribute_description WHERE attribute_id IN (${list})`;
	await prisma.$executeRaw`DELETE FROM klip_category_attribute WHERE attribute_id IN (${list})`;
	invalidateCatalog();
	return { deleted: ids.length };
};

// ---------- групи ----------

export const listAttributeGroups = async (): Promise<AdminAttributeGroup[]> => {
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string | null; sortOrder: number; showOnSite: number; attributeCount: bigint }>>`
		SELECT ag.attribute_group_id AS id, agd.name, ag.sort_order AS sortOrder, ag.show_on_site AS showOnSite,
			(SELECT COUNT(*) FROM oc_attribute a WHERE a.attribute_group_id = ag.attribute_group_id) AS attributeCount
		FROM oc_attribute_group ag
		LEFT JOIN oc_attribute_group_description agd ON agd.attribute_group_id = ag.attribute_group_id AND agd.language_id = ${LANGUAGE_ID}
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
				SELECT attribute_group_id AS id FROM oc_attribute_group WHERE attribute_group_id = ${id}`;
			if (!exists.length) throw new AdminError('Групу не знайдено', 404);
			await tx.$executeRaw`
				UPDATE oc_attribute_group SET sort_order = ${sortOrder}, show_on_site = ${showOnSite ? 1 : 0} WHERE attribute_group_id = ${id}`;
			await tx.$executeRaw`
				INSERT INTO oc_attribute_group_description (attribute_group_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})
				ON DUPLICATE KEY UPDATE name = VALUES(name)`;
			return id;
		}
		await tx.$executeRaw`INSERT INTO oc_attribute_group (sort_order, show_on_site) VALUES (${sortOrder}, ${showOnSite ? 1 : 0})`;
		const newId = await lastInsertId(tx);
		await tx.$executeRaw`
			INSERT INTO oc_attribute_group_description (attribute_group_id, language_id, name) VALUES (${newId}, ${LANGUAGE_ID}, ${name})`;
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
		SELECT COUNT(*) AS total FROM oc_attribute WHERE attribute_group_id = ${id}`;
	if (toNumber(count?.total)) {
		throw new AdminError(`Не можна видалити: у групі ${toNumber(count.total)} характеристик. Спершу перенесіть або видаліть їх.`, 409);
	}
	await prisma.$executeRaw`DELETE FROM oc_attribute_group WHERE attribute_group_id = ${id}`;
	await prisma.$executeRaw`DELETE FROM oc_attribute_group_description WHERE attribute_group_id = ${id}`;
	invalidateCatalog();
	return { ok: true };
};
