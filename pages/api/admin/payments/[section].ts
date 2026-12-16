import { adminApi, AdminError } from '@/server/adminAuth';
import { PAYMENT_SECTIONS, savePaymentSection, toView } from '@/server/payments/settings';
import { firstParam } from '@/server/http';
import type { PaymentSection } from '@/types/payments';

// PUT /api/admin/payments/liqpay | wayforpay | monobank | rozetkapay | transfer | cod | checkbox — зберегти розділ
export default adminApi({
	PUT: async req => {
		const section = firstParam(req.query.section) as PaymentSection;
		if (!PAYMENT_SECTIONS.includes(section)) throw new AdminError('Невідомий розділ', 404);
		return toView(await savePaymentSection(section, req.body ?? {}));
	},
});
