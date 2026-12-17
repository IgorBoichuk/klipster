import { adminApi } from '@/server/adminAuth';
import { importDir, listServerFiles } from '@/server/importExport/source';

// Файли в папці імпорту на сервері (storage/import)
export default adminApi({
	GET: async () => ({ folder: importDir(), files: await listServerFiles() }),
});
