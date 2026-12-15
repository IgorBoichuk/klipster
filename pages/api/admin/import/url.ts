import { adminApi } from '@/server/adminAuth';
import { analyzeSource, storeUrl } from '@/server/importExport/source';
import { entityParam } from '@/server/importExport/request';

// Завантажує файл за посиланням (прайс постачальника) і повертає його колонки
export default adminApi({
	POST: async req => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		const token = await storeUrl(String(body.url ?? ''));
		return analyzeSource(token, entityParam(body.entity), typeof body.xmlItemPath === 'string' ? body.xmlItemPath : undefined);
	},
});
