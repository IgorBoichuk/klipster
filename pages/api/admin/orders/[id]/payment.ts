import { adminApi } from '@/server/adminAuth';
import { checkPayment, setOrderPayment } from '@/server/payments/payments';
import { getOrder } from '@/server/admin/orders';
import { orderIdParam } from './index';

// PUT {method?, status?} — змінити спосіб або статус оплати вручну; POST — перевірити оплату в платіжному сервісі
export default adminApi({
	PUT: async (req, _res, user) => {
		const id = orderIdParam(req.query.id);
		await setOrderPayment(id, req.body ?? {}, user.name || user.login);
		return getOrder(id);
	},
	POST: async req => {
		const id = orderIdParam(req.query.id);
		const message = await checkPayment(id);
		return { message, order: await getOrder(id) };
	},
});
