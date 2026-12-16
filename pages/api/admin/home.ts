import { adminApi } from '@/server/adminAuth';
import { getHomeSettings, parseHomeSettings, saveHomeSettings } from '@/server/home';

export default adminApi({
	GET: () => getHomeSettings(),
	PUT: async req => {
		const settings = parseHomeSettings(req.body ?? {});
		await saveHomeSettings(settings);
		return settings;
	},
});
