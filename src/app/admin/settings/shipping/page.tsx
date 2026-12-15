import { redirect } from 'next/navigation';

// «Поштові сервіси» відкривають першу вкладку
export default function ShippingSettingsIndex() {
	redirect('/admin/settings/shipping/novaposhta');
}
