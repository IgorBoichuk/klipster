import { adminApi, AdminError } from '@/server/adminAuth';
import { listProducts, saveProduct } from '@/server/admin/products';
import { firstParam, positiveInt } from '@/server/http';

// GET — список з пошуком і фільтрами, POST — новий товар
export default adminApi({
	GET: async req => {
		const page = positiveInt(req.query.page, 1);
		const pageSize = positiveInt(req.query.pageSize, 50, 200);
		const categoryId = positiveInt(req.query.category, 0);
		if (page === null || pageSize === null || categoryId === null) throw new AdminError('Невірні параметри');
		const status = firstParam(req.query.status);
		return listProducts({
			q: firstParam(req.query.q),
			categoryId: categoryId || undefined,
			status: status === 'on' || status === 'off' ? status : undefined,
			page,
			pageSize,
		});
	},
	POST: async (req, res) => {
		res.status(201).json(await saveProduct(null, req.body ?? {}));
	},
});
