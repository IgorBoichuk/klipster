import { adminApi } from '@/server/adminAuth';
import { refreshOrderTracking } from '@/server/shipping/tracking';
import { getOrder } from '@/server/admin/orders';
import { orderIdParam } from './index';

// POST — перевірити стан доставки ЕН у службі зараз (статус замовлення оновиться автоматично)
export default adminApi({
	POST: async req => {
		const id = orderIdParam(req.query.id);
		await refreshOrderTracking(id);
		return getOrder(id);
	},
});
