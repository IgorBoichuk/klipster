import { adminApi } from '@/server/adminAuth';
import { getSyncStatus, startNpSync } from '@/server/shipping/npSync';

// GET — стан синхронізації міст і відділень; POST — запустити зараз
export default adminApi({
	GET: () => getSyncStatus(),
	POST: () => startNpSync(),
});
