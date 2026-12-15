import { adminApi, AdminError } from '@/server/adminAuth';
import { listOrders } from '@/server/admin/orders';
import { firstParam, positiveInt } from '@/server/http';

// Список замовлень: ?page=2&q=пошук&status=1
export default adminApi({
	GET: async req => {
		const page = positiveInt(req.query.page, 1, 100_000);
		if (!page) throw new AdminError('Невірна сторінка');
		return listOrders({ page, query: (firstParam(req.query.q) ?? '').slice(0, 100), statusId: Number(firstParam(req.query.status)) || 0 });
	},
});
