import { adminApi } from '@/server/adminAuth';
import { getReceiptPdf, issueReceipt, refreshReceipt } from '@/server/payments/checkbox';
import { getOrder } from '@/server/admin/orders';
import { orderIdParam } from './index';

// POST — видати чек Checkbox; PUT — оновити стан чека; GET — PDF чека
export default adminApi({
	POST: async (req, _res, user) => {
		const id = orderIdParam(req.query.id);
		await issueReceipt(id, user.name || user.login);
		return getOrder(id);
	},
	PUT: async req => {
		const id = orderIdParam(req.query.id);
		await refreshReceipt(id);
		return getOrder(id);
	},
	GET: async (req, res) => {
		const { data, fileName } = await getReceiptPdf(orderIdParam(req.query.id));
		res.setHeader('Content-Type', 'application/pdf');
		res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
		res.status(200).send(data);
	},
});
