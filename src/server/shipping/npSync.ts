/**
 * Синхронізація міст і відділень Нової Пошти з API у власні таблиці app_np_city / app_np_warehouse.
 * Запускається раз на добу (якщо увімкнено й задано ключ) і кнопкою в адмінці.
 * Поки власні таблиці порожні, сайт читає таблиці модуля OpenCart (novaposhta_*).
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { npCall } from './novaposhtaApi';
import { getShippingSettings } from './settings';
import type { NpSyncStatus } from '@/types/shipping';
import { A, tableExists, tableName } from '@/server/tables';

const STATUS_KEY = 'np_sync';
const PAGE_SIZE = 500;
const DAY = 24 * 60 * 60 * 1000;
// Захист від «порожньої» відповіді: не видаляємо старі дані, якщо прийшло підозріло мало
const MIN_CITIES = 1000;
const MIN_WAREHOUSES = 5000;

type StoredStatus = Omit<NpSyncStatus, 'running' | 'source'>;

const memory = globalThis as unknown as {
	storeNpSyncRunning?: boolean;
	storeNpSyncTimer?: NodeJS.Timeout;
	storeNpOwnTables?: { value: boolean; at: number };
};

const readStatus = async (): Promise<StoredStatus> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${A.setting} WHERE name = ${STATUS_KEY}`;
	try {
		if (rows[0]) return JSON.parse(rows[0].value) as StoredStatus;
	} catch {
		// пошкоджено — як нова
	}
	return { lastRunAt: null, ok: null, cities: 0, warehouses: 0, error: null };
};

const writeStatus = async (status: StoredStatus) => {
	await prisma.$executeRaw`
		INSERT INTO ${A.setting} (name, value) VALUES (${STATUS_KEY}, ${JSON.stringify(status)})
		ON DUPLICATE KEY UPDATE value = VALUES(value)`;
};

/** Чи читати власні таблиці: в них є дані або таблиць модуля OpenCart немає (перевірка кешується на хвилину) */
export const hasOwnNpTables = async () => {
	const cachedValue = memory.storeNpOwnTables;
	if (cachedValue && Date.now() - cachedValue.at < 60_000) return cachedValue.value;
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ found: number }>>`SELECT EXISTS(SELECT 1 FROM ${A.np_warehouse} LIMIT 1) AS found`;
	const value = Number(rows[0]?.found) === 1 || !(await tableExists(tableName('novaposhta_departments')));
	memory.storeNpOwnTables = { value, at: Date.now() };
	return value;
};

export const getSyncStatus = async (): Promise<NpSyncStatus> => ({
	...(await readStatus()),
	running: Boolean(memory.storeNpSyncRunning),
	source: (await hasOwnNpTables()) ? 'own' : 'opencart',
});

// Довідник великий (~56 тис. відділень по 50+ полів): з кожної сторінки одразу беремо лише потрібні поля,
// інакше синхронізація тримає в пам'яті сотні мегабайт і на хостингу з лімітом пам'яті сервер зависає
const fetchAll = async <T, R>(apiKey: string, method: string, pick: (item: T) => R) => {
	const items: R[] = [];
	for (let page = 1; page < 1000; page++) {
		const response = await npCall<T>(apiKey, 'Address', method, { Page: String(page), Limit: String(PAGE_SIZE) }, 60_000);
		for (const item of response.data) items.push(pick(item));
		if (response.data.length < PAGE_SIZE) break;
	}
	return items;
};

const insertBatches = async <T>(rows: T[], toSql: (row: T) => Prisma.Sql, insert: (values: Prisma.Sql) => Promise<unknown>) => {
	for (let index = 0; index < rows.length; index += 1000) {
		await insert(Prisma.join(rows.slice(index, index + 1000).map(toSql)));
	}
};

interface ApiCity {
	Ref: string;
	Description: string;
	AreaDescription?: string;
	SettlementTypeDescription?: string;
}
interface ApiWarehouse {
	Ref: string;
	CityRef: string;
	Number: string;
	Description: string;
	TypeOfWarehouse: string;
	WarehouseStatus?: string;
}

const runSync = async (): Promise<StoredStatus> => {
	// Довідник доступний і без ключа; з ключем — якщо задано
	const { apiKey } = (await getShippingSettings()).novaposhta;
	await ensureSiteTables();
	const cities = await fetchAll<ApiCity, ApiCity>(apiKey, 'getCities', city => ({
		Ref: city.Ref,
		Description: city.Description ?? '',
		AreaDescription: city.AreaDescription,
		SettlementTypeDescription: city.SettlementTypeDescription,
	}));
	const warehouses = await fetchAll<ApiWarehouse, ApiWarehouse>(apiKey, 'getWarehouses', item => ({
		Ref: item.Ref,
		CityRef: item.CityRef,
		Number: item.Number,
		Description: item.Description ?? '',
		TypeOfWarehouse: item.TypeOfWarehouse,
		WarehouseStatus: item.WarehouseStatus,
	}));
	if (cities.length < MIN_CITIES || warehouses.length < MIN_WAREHOUSES) {
		throw new AdminError(`Нова Пошта повернула замало даних (міст: ${cities.length}, відділень: ${warehouses.length}) — старі дані залишено`);
	}

	// Позначка часу цієї синхронізації: усе, що її не отримало, — закрито й видаляється
	const [{ now }] = await prisma.$queryRaw<Array<{ now: Date }>>`SELECT NOW() AS now`;
	await insertBatches(
		cities,
		city =>
			Prisma.sql`(${city.Ref}, ${city.Description.slice(0, 150)}, ${(city.AreaDescription ?? '').slice(0, 100)}, ${(city.SettlementTypeDescription ?? '').slice(0, 60)}, ${now})`,
		values => prisma.$executeRaw`
			INSERT INTO ${A.np_city} (ref, name, area, type, synced_at) VALUES ${values}
			ON DUPLICATE KEY UPDATE name = VALUES(name), area = VALUES(area), type = VALUES(type), synced_at = VALUES(synced_at)`
	);
	await insertBatches(
		warehouses,
		item =>
			Prisma.sql`(${item.Ref}, ${item.CityRef}, ${Number.parseInt(item.Number, 10) || 0}, ${item.Description.slice(0, 255)}, ${item.TypeOfWarehouse ?? ''}, ${(item.WarehouseStatus ?? '').slice(0, 30)}, ${now})`,
		values => prisma.$executeRaw`
			INSERT INTO ${A.np_warehouse} (ref, city_ref, number, name, type_ref, status, synced_at) VALUES ${values}
			ON DUPLICATE KEY UPDATE city_ref = VALUES(city_ref), number = VALUES(number), name = VALUES(name),
				type_ref = VALUES(type_ref), status = VALUES(status), synced_at = VALUES(synced_at)`
	);
	await prisma.$executeRaw`DELETE FROM ${A.np_city} WHERE synced_at < ${now}`;
	await prisma.$executeRaw`DELETE FROM ${A.np_warehouse} WHERE synced_at < ${now}`;
	memory.storeNpOwnTables = undefined;
	return { lastRunAt: new Date().toISOString(), ok: true, cities: cities.length, warehouses: warehouses.length, error: null };
};

/** Запуск синхронізації у фоні; повторний запуск, поки триває попередній, ігнорується */
export const startNpSync = async () => {
	if (memory.storeNpSyncRunning) return getSyncStatus();
	memory.storeNpSyncRunning = true;
	runSync()
		.then(writeStatus)
		.catch(async error => {
			console.error('Nova Poshta sync failed:', error);
			const previous = await readStatus().catch(() => null);
			await writeStatus({
				lastRunAt: new Date().toISOString(),
				ok: false,
				cities: previous?.cities ?? 0,
				warehouses: previous?.warehouses ?? 0,
				error: error instanceof AdminError ? error.message : 'Помилка синхронізації',
			}).catch(() => undefined);
		})
		.finally(() => {
			memory.storeNpSyncRunning = false;
		});
	return getSyncStatus();
};

/** Щогодини перевіряє, чи минула доба з останньої синхронізації (викликається при старті сервера) */
export const scheduleNpSync = () => {
	if (memory.storeNpSyncTimer) return;
	const tick = async () => {
		try {
			const { novaposhta } = await getShippingSettings();
			if (!novaposhta.autoSync || memory.storeNpSyncRunning) return;
			const status = await readStatus();
			const last = status.lastRunAt ? Date.parse(status.lastRunAt) : 0;
			// Після помилки — повтор через 3 години, а не через добу
			const interval = status.ok === false ? 3 * 60 * 60 * 1000 : DAY;
			if (Date.now() - last >= interval) await startNpSync();
		} catch (error) {
			console.error('Nova Poshta sync scheduler:', error);
		}
	};
	memory.storeNpSyncTimer = setInterval(tick, 60 * 60 * 1000);
	memory.storeNpSyncTimer.unref?.();
	setTimeout(tick, 60_000).unref?.();
};
