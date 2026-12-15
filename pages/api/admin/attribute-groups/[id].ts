import { adminApi } from '@/server/adminAuth';
import { deleteAttributeGroup, getAttributeGroup, saveAttributeGroup } from '@/server/admin/attributes';
import { routeId } from '@/server/admin/common';

export default adminApi({
	GET: req => getAttributeGroup(routeId(req.query.id, 'групи')),
	PUT: req => saveAttributeGroup(routeId(req.query.id, 'групи'), req.body ?? {}),
	DELETE: req => deleteAttributeGroup(routeId(req.query.id, 'групи')),
});
