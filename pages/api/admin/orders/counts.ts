import prisma from '../../../../prisma/lib/prisma';
import { adminApi } from '@/server/adminAuth';
import { getOrderStatusIds } from '@/server/admin/orderStatuses';

// Лічильник для меню адмінки: скільки замовлень зі статусом «Нове»
export default adminApi({
	GET: async () => {
		const ids = await getOrderStatusIds();
		const [{ count }] = await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*) AS count FROM oc_order WHERE order_status_id = ${ids.new}`;
		return { new: Number(count) };
	},
});
