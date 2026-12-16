import { adminApi } from '@/server/adminAuth';
import { getPaymentSettings, toView } from '@/server/payments/settings';

// Налаштування оплати й чеків без секретів
export default adminApi({
	GET: async () => toView(await getPaymentSettings()),
});
