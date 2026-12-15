import { adminApi, AdminError } from '@/server/adminAuth';
import { analyzeSource } from '@/server/importExport/source';
import { entityParam } from '@/server/importExport/request';

// Повторний аналіз уже завантаженого файлу (інший елемент XML або тип даних)
export default adminApi({
	POST: async req => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		if (typeof body.token !== 'string') throw new AdminError('Спершу завантажте файл');
		return analyzeSource(body.token, entityParam(body.entity), typeof body.xmlItemPath === 'string' ? body.xmlItemPath : undefined);
	},
});
