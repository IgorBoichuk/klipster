import { adminApi } from '@/server/adminAuth';
import { deleteUser, updateUser } from '@/server/admin/users';
import { routeId } from '@/server/admin/common';

export default adminApi({
	PUT: (req, _res, user) => updateUser(routeId(req.query.id, 'користувача'), req.body ?? {}, user),
	DELETE: (req, _res, user) => deleteUser(routeId(req.query.id, 'користувача'), user),
});
