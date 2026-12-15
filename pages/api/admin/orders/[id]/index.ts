import { adminApi, AdminError } from '@/server/adminAuth';
import { getOrder } from '@/server/admin/orders';
import { positiveInt } from '@/server/http';

export const orderIdParam = (value: string | string[] | undefined) => {
	const id = positiveInt(value, 0);
	if (!id) throw new AdminError('Невірний номер замовлення', 400);
	return id;
};

export default adminApi({
	GET: async req => getOrder(orderIdParam(req.query.id)),
});
