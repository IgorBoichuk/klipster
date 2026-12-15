import { adminApi } from '@/server/adminAuth';
import { listAttributeGroups, saveAttributeGroup } from '@/server/admin/attributes';

export default adminApi({
	GET: () => listAttributeGroups(),
	POST: async (req, res) => {
		res.status(201).json(await saveAttributeGroup(null, req.body ?? {}));
	},
});
