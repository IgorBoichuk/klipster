// Методи оплати: сервіси вибираються в меню зліва
export default function PaymentSettingsLayout({ children }: { children: React.ReactNode }) {
	return (
		<div>
			<p className='pb-2 text-sm 3xl:text-lg text-slate-500'>Налаштування → Методи оплати</p>
			{children}
		</div>
	);
}
