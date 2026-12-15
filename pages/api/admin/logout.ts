import { adminApi, clearedSessionCookie, deleteSession } from '@/server/adminAuth';

export default adminApi(
	{
		POST: async (_req, res, user) => {
			await deleteSession(user.tokenHash);
			res.setHeader('Set-Cookie', clearedSessionCookie);
		},
	},
	{ allowBeforePasswordChange: true }
);
