import { adminApi } from '@/server/adminAuth';
import { analyzeSource } from '@/server/importExport/source';
import { parseImportSettings } from '@/server/importExport/profiles';
import { tokenParam } from '@/server/importExport/request';

// Повторний аналіз уже завантаженого файлу з налаштуваннями читання й функціями
export default adminApi({
	POST: async req => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		const settings = parseImportSettings(body.settings);
		return analyzeSource(tokenParam(body.token), settings.entity, settings);
	},
});
