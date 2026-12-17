import { adminApi, AdminError } from '@/server/adminAuth';
import { deleteOrders, listOrderIds, parseOrderFilter } from '@/server/admin/orders';

const MAX_IDS = 100_000;
const idList = (value: unknown) =>
	Array.isArray(value)
		? [
				...new Set(
					value
						.slice(0, MAX_IDS)
						.map(Number)
						.filter(id => Number.isInteger(id) && id > 0)
				),
			]
		: [];

/**
 * Видалення замовлень, обраних галками у списку:
 * { ids: [1, 2], restock } — ці замовлення;
 * { filter: { q, status, payment, carrier, from, to }, exclude: [3], restock } — усі за фільтром, крім знятих галок
 */
export default adminApi({
	POST: async req => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		let ids: number[];
		if (body.filter && typeof body.filter === 'object') {
			const exclude = new Set(idList(body.exclude));
			ids = (await listOrderIds(parseOrderFilter(body.filter as Record<string, unknown>))).filter(id => !exclude.has(id));
		} else {
			ids = idList(body.ids);
		}
		if (!ids.length) throw new AdminError('Оберіть хоча б одне замовлення');
		return deleteOrders(ids, body.restock !== false);
	},
});
