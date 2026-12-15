import { adminApi } from '@/server/adminAuth';
import { createUser, listUsers } from '@/server/admin/users';

export default adminApi({
	GET: () => listUsers(),
	POST: async (req, res) => {
		res.status(201).json(await createUser(req.body ?? {}));
	},
});
