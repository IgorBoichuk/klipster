import { adminApi, AdminError } from '@/server/adminAuth';
import { listOrders, parseOrderFilter } from '@/server/admin/orders';
import { positiveInt } from '@/server/http';

// Список замовлень: ?page=2&q=пошук&status=1&payment=paid&carrier=novaposhta&from=2026-12-01&to=2026-12-31
export default adminApi({
	GET: async req => {
		const page = positiveInt(req.query.page, 1, 100_000);
		if (!page) throw new AdminError('Невірна сторінка');
		return listOrders(page, parseOrderFilter(req.query));
	},
});
