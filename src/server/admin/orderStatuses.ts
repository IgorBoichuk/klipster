/**
 * Статуси замовлень сайту. Зберігаються в order_status (щоб їх бачив і OpenCart):
 * наявні беруться за назвою, відсутні додаються рядками. Відповідність «ключ → id» — у app_setting.
 */
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { LANGUAGE_ID, toNumber } from './common';
import type { OrderStatusKey, OrderStatusOption } from '@/types/orders';
import { T, A } from '@/server/tables';

export const ORDER_STATUSES: Array<{ key: OrderStatusKey; name: string; auto?: boolean }> = [
	{ key: 'new', name: 'Нове' },
	{ key: 'awaitingPayment', name: 'Очікує оплати' },
	{ key: 'accepted', name: 'Прийнято' },
	{ key: 'awaitingPickup', name: 'Очікує передачу перевізнику', auto: true },
	{ key: 'shipped', name: 'Відправлено', auto: true },
	{ key: 'completed', name: 'Виконано', auto: true },
	{ key: 'cancelled', name: 'Скасовано' },
];

const SETTING_KEY = 'order_statuses';
const memory = globalThis as unknown as { storeOrderStatuses?: Promise<Record<OrderStatusKey, number>> };

const load = async (): Promise<Record<OrderStatusKey, number>> => {
	await ensureSiteTables();
	const existing = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
		SELECT order_status_id AS id, name FROM ${T.order_status} WHERE language_id = ${LANGUAGE_ID}`;
	const byId = new Map(existing.map(row => [toNumber(row.id), row.name]));
	const byName = new Map(existing.map(row => [row.name.trim().toLowerCase(), toNumber(row.id)]));

	const rows = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${A.setting} WHERE name = ${SETTING_KEY}`;
	let saved: Partial<Record<OrderStatusKey, number>> = {};
	try {
		saved = rows[0] ? JSON.parse(rows[0].value) : {};
	} catch {
		// пошкоджено — визначимо заново
	}

	const result = {} as Record<OrderStatusKey, number>;
	let changed = !rows[0];
	for (const status of ORDER_STATUSES) {
		const savedId = saved[status.key];
		if (savedId && byId.has(savedId)) {
			result[status.key] = savedId;
			continue;
		}
		changed = true;
		const found = byName.get(status.name.toLowerCase());
		if (found) {
			result[status.key] = found;
			continue;
		}
		// Немає такого статусу — додаємо (для всіх мов магазину)
		result[status.key] = await prisma.$transaction(async tx => {
			const [{ next }] = await tx.$queryRaw<Array<{ next: bigint }>>`SELECT COALESCE(MAX(order_status_id), 0) + 1 AS next FROM ${T.order_status}`;
			const languages = await tx.$queryRaw<Array<{ id: number }>>`SELECT language_id AS id FROM ${T.language}`;
			for (const language of languages.length ? languages : [{ id: LANGUAGE_ID }]) {
				await tx.$executeRaw`INSERT INTO ${T.order_status} (order_status_id, language_id, name) VALUES (${Number(next)}, ${toNumber(language.id)}, ${status.name})`;
			}
			return Number(next);
		});
	}
	if (changed) {
		await prisma.$executeRaw`
			INSERT INTO ${A.setting} (name, value) VALUES (${SETTING_KEY}, ${JSON.stringify(result)})
			ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	}
	return result;
};

/** id статусів сайту (створюються при першому зверненні) */
export const getOrderStatusIds = () => {
	memory.storeOrderStatuses ??= load().catch(error => {
		memory.storeOrderStatuses = undefined;
		throw error;
	});
	return memory.storeOrderStatuses;
};

export const getOrderStatusOptions = async (): Promise<OrderStatusOption[]> => {
	const ids = await getOrderStatusIds();
	return ORDER_STATUSES.map(status => ({ id: ids[status.key], key: status.key, name: status.name, auto: Boolean(status.auto) }));
};

/**
 * Зміна статусу: запис в історію, а при скасуванні — повернення товарів на склад
 * (і повторне списання, якщо скасоване замовлення відновлюють).
 */
export const setOrderStatus = async (orderId: number, statusId: number, comment = '') => {
	const ids = await getOrderStatusIds();
	const valid = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT order_status_id AS id FROM ${T.order_status} WHERE order_status_id = ${statusId} AND language_id = ${LANGUAGE_ID}`;
	if (!valid.length) throw new AdminError('Невідомий статус');
	const [order] = await prisma.$queryRaw<Array<{ statusId: number }>>`SELECT order_status_id AS statusId FROM ${T.order} WHERE order_id = ${orderId}`;
	if (!order) throw new AdminError('Замовлення не знайдено', 404);
	const current = toNumber(order.statusId);
	if (current === statusId && !comment) return;

	const cancelledNow = statusId === ids.cancelled && current !== ids.cancelled;
	const restoredNow = current === ids.cancelled && statusId !== ids.cancelled;
	await prisma.$executeRaw`UPDATE ${T.order} SET order_status_id = ${statusId}, date_modified = NOW() WHERE order_id = ${orderId}`;
	await prisma.$executeRaw`
		INSERT INTO ${T.order_history} (order_id, order_status_id, notify, comment, date_added)
		VALUES (${orderId}, ${statusId}, 0, ${comment.slice(0, 2000)}, NOW())`;

	if (cancelledNow || restoredNow) {
		const items = await orderStockItems(orderId);
		for (const item of items) {
			const delta = cancelledNow ? toNumber(item.quantity) : -toNumber(item.quantity);
			await prisma.$executeRaw`UPDATE ${T.product} SET quantity = quantity + ${delta} WHERE product_id = ${toNumber(item.productId)}`;
		}
	}
};

/** Що саме списало замовлення зі складу; для старих замовлень (до обліку списань) — як в OpenCart, за позначкою subtract */
export const orderStockItems = async (orderId: number) => {
	const items = await prisma.$queryRaw<Array<{ productId: number; quantity: number }>>`
		SELECT product_id AS productId, quantity FROM ${A.order_stock} WHERE order_id = ${orderId}`;
	if (items.length) return items;
	return prisma.$queryRaw<Array<{ productId: number; quantity: number }>>`
		SELECT op.product_id AS productId, op.quantity FROM ${T.order_product} op
		JOIN ${T.product} p ON p.product_id = op.product_id AND p.subtract = 1
		WHERE op.order_id = ${orderId}`;
};

/** Автоматична зміна (ЕН, відстеження): лише вперед по ланцюжку і не для скасованих */
export const advanceOrderStatus = async (orderId: number, target: 'awaitingPickup' | 'shipped' | 'completed', comment: string) => {
	const ids = await getOrderStatusIds();
	const order = ORDER_STATUSES.map(status => status.key);
	const [row] = await prisma.$queryRaw<Array<{ statusId: number }>>`SELECT order_status_id AS statusId FROM ${T.order} WHERE order_id = ${orderId}`;
	if (!row) return false;
	const currentKey = (Object.entries(ids).find(([, id]) => id === toNumber(row.statusId))?.[0] ?? null) as OrderStatusKey | null;
	if (currentKey === 'cancelled' || currentKey === target) return false;
	if (currentKey && order.indexOf(currentKey) > order.indexOf(target)) return false;
	await setOrderStatus(orderId, ids[target], comment);
	return true;
};
