import { adminApi } from '@/server/adminAuth';
import { pauseImport } from '@/server/importExport/jobs';

// Пауза ({ pause: true }) або продовження ({ pause: false }) імпорту
export default adminApi({
	POST: async req => ({ job: pauseImport(((req.body ?? {}) as Record<string, unknown>).pause === true) }),
});
