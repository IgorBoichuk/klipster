import { adminApi } from '@/server/adminAuth';
import { updateOwnAccount } from '@/server/admin/users';
import { getSiteSettings } from '@/server/siteSettings';
import type { AdminMe } from '@/types/admin';

// Поточний користувач: GET — дані, PUT — зміна імені, логіна, пароля
export default adminApi(
	{
		GET: async (_req, _res, user): Promise<AdminMe> => ({
			id: user.id,
			name: user.name,
			login: user.login,
			mustChangePassword: user.mustChangePassword,
			companyName: (await getSiteSettings()).companyName,
		}),
		PUT: (req, _res, user) => updateOwnAccount(req.body ?? {}, user),
	},
	{ allowBeforePasswordChange: true }
);
