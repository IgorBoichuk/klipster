import { adminApi } from '@/server/adminAuth';
import { getShippingSettings } from '@/server/shipping/settings';
import { getSenderInfo } from '@/server/shipping/novaposhtaApi';

// Відправник і контактні особи з кабінету НП за збереженим API-ключем
export default adminApi({
	POST: async () => getSenderInfo((await getShippingSettings()).novaposhta.apiKey),
});
