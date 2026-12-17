import { adminApi } from '@/server/adminAuth';
import { startImport } from '@/server/importExport/jobs';
import { parseImportRequest } from '@/server/importExport/request';

// Запуск запису в базу (у фоні)
export default adminApi({
	POST: async (req, _res, user) => ({ job: (await startImport(parseImportRequest(req.body ?? {}), user.login)).job }),
});
