import { adminApi } from '@/server/adminAuth';
import { getShippingSettings, toView } from '@/server/shipping/settings';
import { getSyncStatus } from '@/server/shipping/npSync';

// Налаштування поштових служб без секретів
export default adminApi({
	GET: async () => toView(await getShippingSettings(), await getSyncStatus()),
});
