import { adminApi } from '@/server/adminAuth';
import { previewImport } from '@/server/importExport/jobs';
import { parseImportRequest } from '@/server/importExport/request';

// Перевірка без запису в базу
export default adminApi({
	POST: async req => ({ preview: await previewImport(parseImportRequest(req.body ?? {})) }),
});
