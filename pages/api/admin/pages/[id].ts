import { adminApi } from '@/server/adminAuth';
import { deletePage, getPageForAdmin, savePage } from '@/server/pages';
import { routeId } from '@/server/admin/common';

export default adminApi({
	GET: req => getPageForAdmin(routeId(req.query.id, 'сторінки')),
	PUT: req => savePage(routeId(req.query.id, 'сторінки'), req.body ?? {}),
	DELETE: async req => {
		await deletePage(routeId(req.query.id, 'сторінки'));
		return { ok: true };
	},
});
