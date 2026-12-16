import { redirect } from 'next/navigation';

// «Методи оплати» відкривають першу вкладку
export default function PaymentSettingsIndex() {
	redirect('/admin/settings/payments/liqpay');
}
