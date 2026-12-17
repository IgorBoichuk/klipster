/**
 * Довідники Нової Пошти для оформлення замовлення. Лише читання.
 * Джерело — власна синхронізація з API (app_np_city / app_np_warehouse), а поки її не було —
 * таблиці модуля OpenCart (novaposhta_cities / novaposhta_departments).
 */
import { Prisma } from '@prisma/client';
import prisma from '../../prisma/lib/prisma';
import { hasOwnNpTables } from './shipping/npSync';
import type { NpCity, NpDepartment } from '@/types';
import { T, A } from '@/server/tables';

export const POSTOMAT_TYPE = 'f9316480-5f2d-425d-bc2c-ac7cd29decf0';

// Однакові назви колонок для обох джерел
const tables = async () =>
	(await hasOwnNpTables())
		? {
				city: Prisma.sql`(SELECT ref AS Ref, name AS Description, area AS AreaDescription, type AS SettlementTypeDescription FROM ${A.np_city})`,
				warehouse: Prisma.sql`(SELECT ref AS Ref, city_ref AS CityRef, number AS Number, name AS Description, type_ref AS TypeOfWarehouse, status AS WarehouseStatus FROM ${A.np_warehouse})`,
			}
		: {
				city: Prisma.sql`${T.novaposhta_cities}`,
				warehouse: Prisma.sql`${T.novaposhta_departments}`,
			};

// LIKE-шаблон без спецсимволів користувача
const likePrefix = (text: string) => `${text.replace(/[\\%_]/g, char => `\\${char}`)}%`;

export const searchCities = async (query: string, limit = 15): Promise<NpCity[]> => {
	const text = query.trim();
	if (text.length < 2) return [];
	const { city, warehouse } = await tables();

	// Спершу точний збіг, потім міста з більшою кількістю відділень (великі міста вгорі)
	const rows = await prisma.$queryRaw<Array<{ ref: string; name: string; area: string; type: string; departments: bigint }>>`
		SELECT c.Ref AS ref, c.Description AS name, c.AreaDescription AS area, c.SettlementTypeDescription AS type,
			(SELECT COUNT(*) FROM ${warehouse} d WHERE d.CityRef = c.Ref) AS departments
		FROM ${city} c
		WHERE c.Description LIKE ${likePrefix(text)}
		ORDER BY (c.Description = ${text}) DESC, departments DESC, c.Description
		LIMIT ${limit}`;

	return rows.filter(row => Number(row.departments) > 0).map(row => ({ ref: row.ref, name: row.name, area: row.area, type: row.type }));
};

export const getCity = async (ref: string): Promise<NpCity | null> => {
	const { city } = await tables();
	const rows = await prisma.$queryRaw<Array<{ ref: string; name: string; area: string; type: string }>>`
		SELECT Ref AS ref, Description AS name, AreaDescription AS area, SettlementTypeDescription AS type
		FROM ${city} c WHERE Ref = ${ref} LIMIT 1`;
	return rows[0] ?? null;
};

// Поштоматів у великих містах тисячі, тому за замовчуванням повертаємо тільки відділення
export const getDepartments = async (cityRef: string, includePostomats = false): Promise<NpDepartment[]> => {
	const { warehouse } = await tables();
	const rows = await prisma.$queryRaw<Array<{ ref: string; number: number; name: string; type: string }>>`
		SELECT Ref AS ref, Number AS number, Description AS name, TypeOfWarehouse AS type
		FROM ${warehouse} w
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
	const { warehouse } = await tables();
	const rows = await prisma.$queryRaw<Array<{ ref: string; number: number; name: string; type: string }>>`
		SELECT Ref AS ref, Number AS number, Description AS name, TypeOfWarehouse AS type
		FROM ${warehouse} w WHERE Ref = ${ref} AND CityRef = ${cityRef} LIMIT 1`;
	const row = rows[0];
	return row ? { ref: row.ref, number: Number(row.number), name: row.name, isPostomat: row.type === POSTOMAT_TYPE } : null;
};

/** Для старих замовлень без збережених Ref: пошук міста й відділення за назвами */
export const findDepartmentByName = async (cityName: string, departmentName: string) => {
	const { city, warehouse } = await tables();
	const rows = await prisma.$queryRaw<Array<{ cityRef: string; area: string; ref: string }>>`
		SELECT c.Ref AS cityRef, c.AreaDescription AS area, w.Ref AS ref
		FROM ${warehouse} w JOIN ${city} c ON c.Ref = w.CityRef
		WHERE c.Description = ${cityName} AND w.Description = ${departmentName} LIMIT 2`;
	return rows.length === 1 ? rows[0] : null;
};

export const findCityByName = async (cityName: string) => {
	const { city } = await tables();
	const rows = await prisma.$queryRaw<Array<{ ref: string; area: string }>>`
		SELECT Ref AS ref, AreaDescription AS area FROM ${city} c WHERE Description = ${cityName} LIMIT 1`;
	return rows[0] ?? null;
};
