import { adminApi } from '@/server/adminAuth';
import { listProfiles, saveProfile } from '@/server/importExport/profiles';

export default adminApi({
	GET: () => listProfiles(),
	POST: async (req, res) => {
		res.status(201).json(await saveProfile(null, req.body ?? {}));
	},
});
