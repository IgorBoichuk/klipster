import { adminApi } from '@/server/adminAuth';
import { deleteProfile, getProfile, saveProfile } from '@/server/importExport/profiles';
import { routeId } from '@/server/admin/common';

export default adminApi({
	GET: req => getProfile(routeId(req.query.id, 'профілю')),
	PUT: req => saveProfile(routeId(req.query.id, 'профілю'), req.body ?? {}),
	DELETE: req => deleteProfile(routeId(req.query.id, 'профілю')),
});
