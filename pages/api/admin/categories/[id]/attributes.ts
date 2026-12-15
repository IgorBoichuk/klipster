import { adminApi } from '@/server/adminAuth';
import { getCategoryAttributes, saveCategoryAttributes } from '@/server/admin/categories';
import { routeId } from '@/server/admin/common';

// Характеристики категорії: що показувати в товарі і що є фільтром
export default adminApi({
	GET: req => getCategoryAttributes(routeId(req.query.id, 'категорії')),
	PUT: req => saveCategoryAttributes(routeId(req.query.id, 'категорії'), req.body ?? {}),
});
