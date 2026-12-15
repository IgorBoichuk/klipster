import { adminApi } from '@/server/adminAuth';
import { getImportJob } from '@/server/importExport/jobs';

// Стан поточного (або останнього) імпорту
export default adminApi({
	GET: async () => ({ job: getImportJob() }),
});
