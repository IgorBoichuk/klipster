import { adminApi } from '@/server/adminAuth';
import { deleteCategory, getCategoryForm, saveCategory } from '@/server/admin/categories';
import { routeId } from '@/server/admin/common';

export default adminApi({
	GET: req => getCategoryForm(routeId(req.query.id, 'категорії')),
	PUT: req => saveCategory(routeId(req.query.id, 'категорії'), req.body ?? {}),
	DELETE: req => deleteCategory(routeId(req.query.id, 'категорії')),
});
