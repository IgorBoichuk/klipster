import { adminApi, AdminError } from '@/server/adminAuth';
import { feedsDir, listFeeds, publishFeed, siteOrigin } from '@/server/importExport/exporter';
import { getProfile } from '@/server/importExport/profiles';
import { requestOrigin } from '@/server/importExport/request';

// Прайси на сайті: список файлів і публікація профілю експорту зараз
export default adminApi({
	GET: async req => ({ folder: feedsDir(), files: await listFeeds(await siteOrigin(requestOrigin(req))) }),
	POST: async req => {
		const profile = await getProfile(Number(((req.body ?? {}) as Record<string, unknown>).profileId) || 0);
		if (profile.kind !== 'export') throw new AdminError('Оберіть профіль експорту');
		if (!profile.settings.publish.fileName) throw new AdminError('У профілі не вказано назву файлу прайсу');
		return publishFeed(profile.settings, await siteOrigin(requestOrigin(req)));
	},
});
