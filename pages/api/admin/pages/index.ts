import { adminApi } from '@/server/adminAuth';
import { listPagesForAdmin, savePage } from '@/server/pages';

export default adminApi({
	GET: () => listPagesForAdmin(),
	POST: async (req, res) => {
		res.status(201).json(await savePage(null, req.body ?? {}));
	},
});
