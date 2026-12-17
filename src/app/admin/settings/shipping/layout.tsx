// Поштові сервіси: служби вибираються в меню зліва
export default function ShippingSettingsLayout({ children }: { children: React.ReactNode }) {
	return (
		<div>
			<p className='pb-2 text-sm 3xl:text-lg text-slate-500'>Налаштування → Поштові сервіси</p>
			{children}
		</div>
	);
}
