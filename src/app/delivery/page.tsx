import { SectionTitle } from '@/shared/SectionTitle';
import { Requisites } from '@/shared/Requisites';
import { FREE_SHIPPING_FROM } from '@/config';

const Delivery = () => {
	return (
		<div className='pb-6 text-base 3xl:text-xl'>
			<SectionTitle title='Оплата і доставка' />
			<p className='font-bold'>Доставка:</p>
			<p className='p-1'>
				Відправка по будням. При замовленні і оплаті замовлення до 10:00 відправка відбудеться в той же день, якщо
				пізніше то відправимо на наступний день.
			</p>
			<p className='p-1'>Всі замовлення збираються та упаковуються на нашому складі.</p>
			<p className='p-1'>Використовуємо власні пакувальні матеріали.</p>
			<p className='p-1 font-bold'>Післяплата - відсутня.</p>
			<p className='p-1'>
				Відправляємо тільки по факту повної оплати згідно реквізитів на рахунок ФОП, або через LiqPay на сайті.
			</p>
			<p className='p-1'>
				Усі тарифи згідно з умовами доставки поштового оператора. Нова Пошта. Безкоштовно при вартості замовлення від
				{FREE_SHIPPING_FROM} грн.
			</p>
			<p className='font-bold'>Способи оплати:</p>
			<p className='p-1'>Оплата на рахунок. Оплата по реквізитах для фізичних та юридичних осіб Реквізити на оплату:</p>
			<div className='p-1'>
				<Requisites purpose='За автотовари (або «Оплата замовлення №…» — номер буде після оформлення)' />
			</div>
			<p className='p-1'>Після оплати по реквізитам обов&apos;язково скинути скрін оплати на вайбер.</p>
		</div>
	);
};

export default Delivery;
