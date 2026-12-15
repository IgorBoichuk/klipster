import { adminApi } from '@/server/adminAuth';
import { deleteAttributes, getAttributeForm, saveAttribute } from '@/server/admin/attributes';
import { routeId } from '@/server/admin/common';

export default adminApi({
	GET: req => getAttributeForm(routeId(req.query.id, 'характеристики')),
	PUT: req => saveAttribute(routeId(req.query.id, 'характеристики'), req.body ?? {}),
	DELETE: req => deleteAttributes([routeId(req.query.id, 'характеристики')]),
});
