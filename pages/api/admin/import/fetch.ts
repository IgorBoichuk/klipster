import { adminApi } from '@/server/adminAuth';
import { analyzeSource, fetchSource } from '@/server/importExport/source';
import { parseImportSettings } from '@/server/importExport/profiles';

// Завантажує файл із джерела профілю (посилання, FTP, API, папка на сервері) і повертає його колонки
export default adminApi({
	POST: async req => {
		const settings = parseImportSettings(((req.body ?? {}) as Record<string, unknown>).settings);
		const token = await fetchSource(settings.source);
		return analyzeSource(token, settings.entity, settings);
	},
});
