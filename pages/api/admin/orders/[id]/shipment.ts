import { adminApi } from '@/server/adminAuth';
import { createOrderShipment, deleteOrderShipment } from '@/server/shipping/shipments';
import { orderIdParam } from './index';

// POST — створити ЕН у кабінеті служби з параметрами з форми; DELETE — видалити ЕН
export default adminApi({
	POST: async (req, _res, user) => ({ shipment: await createOrderShipment(orderIdParam(req.query.id), req.body ?? {}, user.login) }),
	DELETE: async req => {
		await deleteOrderShipment(orderIdParam(req.query.id));
		return { ok: true };
	},
});
