import { adminApi, AdminError } from '@/server/adminAuth';
import { deleteAttributes, listAttributes, saveAttribute } from '@/server/admin/attributes';
import { idList } from '@/server/admin/common';
import { firstParam, positiveInt } from '@/server/http';
import type { AdminAttributeSort } from '@/types/admin';

const SORTS: AdminAttributeSort[] = ['name', 'group', 'sort', 'products'];

// GET — список з пошуком, фільтром за групою й сортуванням; POST — нова; DELETE — кілька за { ids }
export default adminApi({
	GET: async req => {
		const page = positiveInt(req.query.page, 1);
		const pageSize = positiveInt(req.query.pageSize, 50, 200);
		const groupId = positiveInt(req.query.group, 0);
		if (page === null || pageSize === null || groupId === null) throw new AdminError('Невірні параметри');
		const sort = firstParam(req.query.sort) as AdminAttributeSort;
		return listAttributes({
			q: firstParam(req.query.q),
			groupId: groupId || undefined,
			sort: SORTS.includes(sort) ? sort : 'name',
			order: firstParam(req.query.order) === 'desc' ? 'desc' : 'asc',
			page,
			pageSize,
		});
	},
	POST: async (req, res) => {
		res.status(201).json(await saveAttribute(null, req.body ?? {}));
	},
	DELETE: req => deleteAttributes(idList(req.body?.ids, 'Характеристики', 1000)),
});
