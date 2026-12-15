/**
 * Довідники Нової Пошти, які вже синхронізує модуль OpenCart
 * (oc_novaposhta_cities, oc_novaposhta_departments). Лише читання.
 */
import prisma from '../../prisma/lib/prisma';
import type { NpCity, NpDepartment } from '@/types';

const POSTOMAT_TYPE = 'f9316480-5f2d-425d-bc2c-ac7cd29decf0';

// LIKE-шаблон без спецсимволів користувача
const likePrefix = (text: string) => `${text.replace(/[\\%_]/g, char => `\\${char}`)}%`;

export const searchCities = async (query: string, limit = 15): Promise<NpCity[]> => {
	const text = query.trim();
	if (text.length < 2) return [];

	// Спершу точний збіг, потім міста з більшою кількістю відділень (великі міста вгорі)
	const rows = await prisma.$queryRaw<Array<{ ref: string; name: string; area: string; type: string; departments: bigint }>>`
		SELECT c.Ref AS ref, c.Description AS name, c.AreaDescription AS area,
			c.SettlementTypeDescription AS type,
			(SELECT COUNT(*) FROM oc_novaposhta_departments d WHERE d.CityRef = c.Ref) AS departments
		FROM oc_novaposhta_cities c
		WHERE c.Description LIKE ${likePrefix(text)}
		ORDER BY (c.Description = ${text}) DESC, departments DESC, c.Description
		LIMIT ${limit}`;

	return rows
		.filter(row => Number(row.departments) > 0)
		.map(row => ({ ref: row.ref, name: row.name, area: row.area, type: row.type }));
};

export const getCity = async (ref: string): Promise<NpCity | null> => {
	const rows = await prisma.$queryRaw<Array<{ ref: string; name: string; area: string; type: string }>>`
		SELECT Ref AS ref, Description AS name, AreaDescription AS area, SettlementTypeDescription AS type
		FROM oc_novaposhta_cities WHERE Ref = ${ref} LIMIT 1`;
	return rows[0] ?? null;
};

// Поштоматів у великих містах тисячі, тому за замовчуванням повертаємо тільки відділення
export const getDepartments = async (cityRef: string, includePostomats = false): Promise<NpDepartment[]> => {
	const rows = await prisma.$queryRaw<Array<{ ref: string; number: number; name: string; type: string }>>`
		SELECT Ref AS ref, Number AS number, Description AS name, TypeOfWarehouse AS type
		FROM oc_novaposhta_departments
		WHERE CityRef = ${cityRef} AND WarehouseStatus = 'Working'
			AND (${includePostomats} OR TypeOfWarehouse <> ${POSTOMAT_TYPE})
		ORDER BY (TypeOfWarehouse = ${POSTOMAT_TYPE}), Number`;

	return rows.map(row => ({
		ref: row.ref,
		number: Number(row.number),
		name: row.name,
		isPostomat: row.type === POSTOMAT_TYPE,
	}));
};

export const getDepartment = async (ref: string, cityRef: string): Promise<NpDepartment | null> => {
	const rows = await prisma.$queryRaw<Array<{ ref: string; number: number; name: string; type: string }>>`
		SELECT Ref AS ref, Number AS number, Description AS name, TypeOfWarehouse AS type
		FROM oc_novaposhta_departments WHERE Ref = ${ref} AND CityRef = ${cityRef} LIMIT 1`;
	const row = rows[0];
	return row ? { ref: row.ref, number: Number(row.number), name: row.name, isPostomat: row.type === POSTOMAT_TYPE } : null;
};
