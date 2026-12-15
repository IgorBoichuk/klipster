import { adminApi } from '@/server/adminAuth';
import { cancelImport } from '@/server/importExport/jobs';

// Зупинка імпорту, що виконується
export default adminApi({
	POST: async () => ({ job: cancelImport() }),
});
