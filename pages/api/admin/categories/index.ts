import { adminApi } from '@/server/adminAuth';
import { getAdminCategories, saveCategory } from '@/server/admin/categories';

export default adminApi({
	GET: () => getAdminCategories(),
	POST: async (req, res) => {
		res.status(201).json(await saveCategory(null, req.body ?? {}));
	},
});
