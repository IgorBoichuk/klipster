import { adminApi, AdminError } from '@/server/adminAuth';
import { setOrderStatus } from '@/server/admin/orderStatuses';
import { getOrder } from '@/server/admin/orders';
import { orderIdParam } from './index';

// PUT {statusId, comment?} — змінити статус (коментар — напр. причина скасування, необов'язковий)
export default adminApi({
	PUT: async req => {
		const id = orderIdParam(req.query.id);
		const body = (req.body ?? {}) as { statusId?: unknown; comment?: unknown };
		const statusId = Number(body.statusId);
		if (!Number.isInteger(statusId) || statusId < 1) throw new AdminError('Оберіть статус');
		const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 2000) : '';
		await setOrderStatus(id, statusId, comment);
		return getOrder(id);
	},
});
