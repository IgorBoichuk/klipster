import { adminApi } from '@/server/adminAuth';
import { columnValues } from '@/server/importExport/source';
import { parseImportSettings } from '@/server/importExport/profiles';
import { tokenParam } from '@/server/importExport/request';

// Різні значення колонок файлу (категорії постачальника для прив’язки)
export default adminApi({
	POST: async req => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		const columns = Array.isArray(body.columns) ? body.columns.filter((item): item is string => typeof item === 'string').slice(0, 20) : [];
		return { values: await columnValues(tokenParam(body.token), parseImportSettings(body.settings), columns) };
	},
});
