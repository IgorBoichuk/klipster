import { adminApi } from '@/server/adminAuth';
import { getSiteSettings, parseSiteSettings, saveSiteSettings } from '@/server/siteSettings';

export default adminApi({
	GET: () => getSiteSettings(),
	PUT: async req => {
		const settings = parseSiteSettings(req.body ?? {});
		await saveSiteSettings(settings);
		return settings;
	},
});
