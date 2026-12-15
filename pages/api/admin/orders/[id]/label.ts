import { adminApi } from '@/server/adminAuth';
import { getShipmentLabel } from '@/server/shipping/shipments';
import { firstParam } from '@/server/http';
import { orderIdParam } from './index';

// PDF для друку: ?kind=document (накладна) | marking (маркування НП 100×100; для Укрпошти — завжди ярлик)
export default adminApi({
	GET: async (req, res) => {
		const kind = firstParam(req.query.kind) === 'marking' ? 'marking' : 'document';
		const { data, fileName } = await getShipmentLabel(orderIdParam(req.query.id), kind);
		res.setHeader('Content-Type', 'application/pdf');
		res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
		res.status(200).send(data);
	},
});
