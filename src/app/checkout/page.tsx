'use client';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCart } from '@/app/providers/CartContext';
import { createOrder } from '@/helpers/api';
import { saveLastOrder } from '@/helpers/lastOrder';
import { SectionTitle } from '@/shared/SectionTitle';
import { CityAutocomplete } from '@/shared/checkout/CityAutocomplete';
import { StreetAutocomplete } from '@/shared/checkout/StreetAutocomplete';
import { DepartmentPicker } from '@/shared/checkout/DepartmentPicker';
import { cn, formatPrice } from '@/config';
import { useSite } from '@/app/providers/SiteProvider';
import type { CarrierChoice, DeliveryMethod, NpCity, NpDepartment } from '@/types';
import type { PaymentMethod, PublicPaymentOption } from '@/types/payments';

const FALLBACK_PAYMENTS: PublicPaymentOption[] = [
	{
		method: 'transfer',
		title: 'Переказ на рахунок ФОП',
		hint: 'Реквізити й номер замовлення для призначення платежу покажемо після оформлення. Відправляємо після повної оплати.',
		online: false,
	},
];

const CONTACT_KEY = 'checkout-contact';

const inputClass = 'w-full rounded-lg border border-slate-300 px-3 py-2 3xl:py-3 focus:outline-none focus:ring-2 focus:ring-amber-400 bg-cwhite';
const labelClass = 'block mb-1 text-sm 3xl:text-lg font-medium';

const Section = ({ number, title, children }: { number: number; title: string; children: React.ReactNode }) => (
	<fieldset className='rounded-xl border p-4 3xl:p-8 grid gap-4 3xl:gap-6'>
		<legend className='px-2 text-lg 3xl:text-2xl font-semibold'>
			<span className='inline-flex items-center justify-center w-7 h-7 3xl:w-10 3xl:h-10 mr-2 rounded-full bg-cyellow text-cblack'>{number}</span>
			{title}
		</legend>
		{children}
	</fieldset>
);

const Checkout = () => {
	const router = useRouter();
	const { partsInCart, isReady, totalPrice, clearCart } = useCart();
	// Кошик живе в localStorage: до монтування рендеримо те саме, що й сервер
	const [isMounted, setIsMounted] = useState(false);
	useEffect(() => setIsMounted(true), []);

	const [firstname, setFirstname] = useState('');
	const [lastname, setLastname] = useState('');
	const [telephone, setTelephone] = useState('+380');
	const [email, setEmail] = useState('');
	// Якщо сторінку відкрито з макетом, завантаженим до появи вибору служб, — лише Нова Пошта, як раніше
	const shipping = useSite().shipping ?? { novaposhta: true, ukrposhta: false };
	const [carrier, setCarrier] = useState<CarrierChoice>(shipping.novaposhta ? 'novaposhta' : 'ukrposhta');
	const [delivery, setDelivery] = useState<DeliveryMethod>('department');
	// Сторінка, відкрита з макетом без способів оплати, — лише переказ, як раніше
	const payments = useSite().payments ?? FALLBACK_PAYMENTS;
	const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(payments[0]?.method ?? 'transfer');
	const selectedPayment = payments.find(option => option.method === paymentMethod) ?? payments[0];
	const [upCity, setUpCity] = useState('');
	const [upPostcode, setUpPostcode] = useState('');
	const [city, setCity] = useState<NpCity | null>(null);
	const [department, setDepartment] = useState<NpDepartment | null>(null);
	// Кур'єр НП: вулиця з підказок довідника, будинок, квартира → «вул. Хрещатик, буд. 1, кв. 5»
	const [street, setStreet] = useState('');
	const [house, setHouse] = useState('');
	const [flat, setFlat] = useState('');
	const address = [street.trim(), house.trim() && `буд. ${house.trim()}`, flat.trim() && `кв. ${flat.trim()}`].filter(Boolean).join(', ');
	const [comment, setComment] = useState('');
	const [website, setWebsite] = useState(''); // пастка для ботів
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// Підставляємо контакти з попереднього замовлення
	useEffect(() => {
		try {
			const saved = JSON.parse(localStorage.getItem(CONTACT_KEY) ?? 'null');
			if (saved) {
				setFirstname(saved.firstname ?? '');
				setLastname(saved.lastname ?? '');
				setTelephone(saved.telephone ?? '+380');
				setEmail(saved.email ?? '');
			}
		} catch {
			// пошкоджені дані — просто ігноруємо
		}
	}, []);

	const { minOrderSum, freeShippingFrom } = useSite().settings;
	const canOrder = partsInCart.length > 0 && totalPrice >= minOrderSum;

	const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setError(null);

		if (carrier === 'novaposhta') {
			if (!city) return setError('Оберіть місто зі списку');
			if (delivery === 'department' && !department) return setError('Оберіть відділення Нової Пошти');
			if (delivery === 'courier' && (street.trim().length < 2 || !house.trim())) return setError('Вкажіть вулицю й номер будинку');
		} else {
			if (upCity.trim().length < 2) return setError('Вкажіть населений пункт');
			if (!/^\d{5}$/.test(upPostcode.trim())) return setError('Вкажіть індекс відділення Укрпошти — 5 цифр');
		}

		setIsSubmitting(true);
		try {
			const result = await createOrder({
				firstname,
				lastname,
				telephone,
				email,
				carrier,
				delivery,
				cityRef: city?.ref ?? '',
				departmentRef: department?.ref,
				upCity,
				upPostcode,
				address,
				comment,
				paymentMethod: selectedPayment?.method ?? 'transfer',
				website,
				items: partsInCart.map(item => ({
					id: item.id,
					quantity: item.quantity,
				})),
			});

			localStorage.setItem(CONTACT_KEY, JSON.stringify({ firstname, lastname, telephone, email }));
			saveLastOrder({
				...result,
				delivery:
					carrier === 'ukrposhta'
						? `Укрпошта: ${upCity.trim()}, відділення ${upPostcode.trim()}`
						: delivery === 'department'
							? `Нова Пошта: ${city?.name}, ${department?.name}`
							: `Нова Пошта: ${city?.name}, ${address}`,
			});
			clearCart();
			// Онлайн-оплата — одразу на сторінку платіжного сервісу; якщо не вдалося, на «Дякуємо» буде кнопка «Оплатити»
			if (result.payUrl) window.location.assign(result.payUrl);
			else router.push('/checkout/success');
		} catch (submitError) {
			setError(submitError instanceof Error ? submitError.message : 'Не вдалося оформити замовлення');
			setIsSubmitting(false);
		}
	};

	if (!isMounted || !isReady) {
		return (
			<div className='py-10 3xl:text-xl'>
				<SectionTitle title='Оформлення замовлення' />
				<p className='text-slate-500'>Завантаження кошика…</p>
			</div>
		);
	}

	if (partsInCart.length === 0 && !isSubmitting) {
		return (
			<div className='py-10 3xl:text-xl'>
				<SectionTitle title='Оформлення замовлення' />
				<p className='pb-6'>Кошик порожній.</p>
				<Link href='/categories' className='rounded-xl bg-cyellow px-4 py-2 3xl:px-6 3xl:py-3'>
					Перейти до каталогу
				</Link>
			</div>
		);
	}

	return (
		<div className='pb-10 3xl:text-xl'>
			<SectionTitle title='Оформлення замовлення' />

			<form onSubmit={onSubmit} noValidate className='grid lg:grid-cols-[1fr_380px] 3xl:grid-cols-[1fr_560px] gap-6 3xl:gap-12 items-start'>
				<div className='grid gap-6 3xl:gap-10'>
					<Section number={1} title='Контактні дані'>
						<div className='grid sm:grid-cols-2 gap-4'>
							<div>
								<label htmlFor='lastname' className={labelClass}>
									Прізвище *
								</label>
								<input
									id='lastname'
									required
									maxLength={32}
									autoComplete='family-name'
									value={lastname}
									onChange={e => setLastname(e.target.value)}
									className={inputClass}
								/>
							</div>
							<div>
								<label htmlFor='firstname' className={labelClass}>
									Ім&apos;я *
								</label>
								<input
									id='firstname'
									required
									maxLength={32}
									autoComplete='given-name'
									value={firstname}
									onChange={e => setFirstname(e.target.value)}
									className={inputClass}
								/>
							</div>
							<div>
								<label htmlFor='telephone' className={labelClass}>
									Телефон *
								</label>
								<input
									id='telephone'
									type='tel'
									required
									maxLength={19}
									autoComplete='tel'
									placeholder='+380XXXXXXXXX'
									value={telephone}
									onChange={e => setTelephone(e.target.value)}
									className={inputClass}
								/>
							</div>
							<div>
								<label htmlFor='email' className={labelClass}>
									Email <span className='font-normal text-slate-500'>(необов&apos;язково)</span>
								</label>
								<input
									id='email'
									type='email'
									maxLength={96}
									autoComplete='email'
									value={email}
									onChange={e => setEmail(e.target.value)}
									className={inputClass}
								/>
							</div>
						</div>
						<p className='text-sm 3xl:text-lg text-slate-500'>Прізвище та ім&apos;я — як у паспорті: вони потрібні для отримання посилки.</p>
					</Section>

					<Section number={2} title='Доставка'>
						{shipping.novaposhta && shipping.ukrposhta && (
							<div className='grid sm:grid-cols-2 gap-3' role='radiogroup' aria-label='Служба доставки'>
								{(
									[
										['novaposhta', 'Нова Пошта', "Відділення, поштомат або кур'єр"],
										['ukrposhta', 'Укрпошта', 'У відділення Укрпошти за індексом'],
									] as const
								).map(([value, label, hint]) => (
									<label
										key={value}
										className={cn(
											'flex items-start gap-3 rounded-lg border px-4 py-3 cursor-pointer',
											carrier === value && 'border-amber-400 bg-amber-50'
										)}
									>
										<input
											type='radio'
											name='carrier'
											value={value}
											checked={carrier === value}
											onChange={() => setCarrier(value)}
											className='mt-1 accent-amber-500'
										/>
										<span>
											<span className='font-medium'>{label}</span>
											<span className='block text-sm 3xl:text-lg text-slate-600'>{hint}</span>
										</span>
									</label>
								))}
							</div>
						)}

						{carrier === 'ukrposhta' ? (
							<>
								<div className='grid sm:grid-cols-2 gap-4'>
									<div>
										<label htmlFor='up-city' className={labelClass}>
											Населений пункт *
										</label>
										<input
											id='up-city'
											required
											maxLength={100}
											autoComplete='address-level2'
											value={upCity}
											onChange={e => setUpCity(e.target.value)}
											className={inputClass}
											placeholder='Напр.: Житомир'
										/>
									</div>
									<div>
										<label htmlFor='up-postcode' className={labelClass}>
											Індекс відділення *
										</label>
										<input
											id='up-postcode'
											required
											inputMode='numeric'
											maxLength={5}
											autoComplete='postal-code'
											value={upPostcode}
											onChange={e => setUpPostcode(e.target.value.replace(/\D/g, '').slice(0, 5))}
											className={inputClass}
											placeholder='10001'
										/>
									</div>
								</div>
								<p className='text-sm 3xl:text-lg text-slate-500'>
									Індекс свого відділення можна знайти на{' '}
									<a href='https://offices.ukrposhta.ua/' target='_blank' rel='noopener noreferrer' className='underline'>
										offices.ukrposhta.ua
									</a>
									. Доставка — за тарифами Укрпошти, оплачується при отриманні. Безкоштовно від {formatPrice(freeShippingFrom)}.
								</p>
							</>
						) : (
							<>
								<div className='flex flex-wrap gap-4'>
									{(
										[
											['department', 'У відділення або поштомат'],
											['courier', "Кур'єром на адресу"],
										] as const
									).map(([method, label]) => (
										<label
											key={method}
											className={cn(
												'flex items-center gap-2 rounded-lg border px-4 py-2 cursor-pointer',
												delivery === method && 'border-amber-400 bg-amber-50'
											)}
										>
											<input
												type='radio'
												name='delivery'
												value={method}
												checked={delivery === method}
												onChange={() => setDelivery(method)}
												className='accent-amber-500'
											/>
											{label}
										</label>
									))}
								</div>

								<div>
									<label htmlFor='city' className={labelClass}>
										Місто *
									</label>
									<CityAutocomplete
										value={city}
										onChange={selected => {
											setCity(selected);
											setDepartment(null);
											setStreet('');
										}}
										inputClassName={inputClass}
									/>
								</div>

								{city && delivery === 'department' && (
									<div>
										<label htmlFor='department' className={labelClass}>
											Відділення *
										</label>
										<DepartmentPicker cityRef={city.ref} value={department} onChange={setDepartment} inputClassName={inputClass} />
									</div>
								)}

								{city && delivery === 'courier' && (
									<div className='flex flex-col gap-3 3xl:gap-5'>
										<div>
											<label htmlFor='street' className={labelClass}>
												Вулиця *
											</label>
											<StreetAutocomplete cityRef={city.ref} value={street} onChange={setStreet} inputClassName={inputClass} />
										</div>
										<div className='grid grid-cols-2 gap-3 3xl:gap-5'>
											<div>
												<label htmlFor='house' className={labelClass}>
													Будинок *
												</label>
												<input
													id='house'
													required
													maxLength={10}
													autoComplete='off'
													placeholder='12-А'
													value={house}
													onChange={e => setHouse(e.target.value)}
													className={inputClass}
												/>
											</div>
											<div>
												<label htmlFor='flat' className={labelClass}>
													Квартира
												</label>
												<input
													id='flat'
													maxLength={10}
													autoComplete='off'
													placeholder='5'
													value={flat}
													onChange={e => setFlat(e.target.value)}
													className={inputClass}
												/>
											</div>
										</div>
									</div>
								)}

								<p className='text-sm 3xl:text-lg text-slate-500'>
									Доставка — за тарифами Нової Пошти, оплачується при отриманні. Безкоштовно від {formatPrice(freeShippingFrom)}.
								</p>
							</>
						)}
						<p className='text-sm 3xl:text-lg text-slate-500'>Відправляємо в будні; замовлення, оплачені до 10:00, — того ж дня.</p>
					</Section>

					<Section number={3} title='Оплата'>
						<div className='grid gap-3' role='radiogroup' aria-label='Спосіб оплати'>
							{payments.map(option => (
								<label
									key={option.method}
									className={cn(
										'flex items-start gap-3 rounded-lg border px-4 py-3 cursor-pointer',
										selectedPayment?.method === option.method && 'border-amber-400 bg-amber-50'
									)}
								>
									<input
										type='radio'
										name='payment'
										value={option.method}
										checked={selectedPayment?.method === option.method}
										onChange={() => setPaymentMethod(option.method)}
										className='mt-1 accent-amber-500'
									/>
									<span>
										<span className='font-medium'>{option.title}</span>
										<span className='block text-sm 3xl:text-lg text-slate-600'>{option.hint}</span>
										{option.online && (
											<span className='mt-1 flex flex-wrap gap-1.5' aria-hidden='true'>
												{['Visa', 'Mastercard', 'Google Pay', 'Apple Pay'].map(name => (
													<span
														key={name}
														className='rounded border border-slate-300 bg-white px-1.5 py-0.5 text-xs 3xl:text-base font-medium text-slate-700'
													>
														{name}
													</span>
												))}
											</span>
										)}
									</span>
								</label>
							))}
						</div>
					</Section>

					<div>
						<label htmlFor='comment' className={labelClass}>
							Коментар до замовлення
						</label>
						<textarea id='comment' rows={3} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} className={inputClass} />
					</div>

					{/* Пастка для ботів: поле приховане від людей */}
					<div aria-hidden='true' className='absolute -left-[9999px] w-px h-px overflow-hidden'>
						<label htmlFor='website'>Не заповнюйте це поле</label>
						<input id='website' tabIndex={-1} autoComplete='off' value={website} onChange={e => setWebsite(e.target.value)} />
					</div>
				</div>

				{/* Підсумок */}
				<aside className='rounded-xl shadow-md bg-cwhite p-4 3xl:p-8 grid gap-4 lg:sticky lg:top-40 3xl:top-64'>
					<h2 className='text-lg 3xl:text-2xl font-semibold'>Ваше замовлення</h2>
					<ul className='grid gap-3 max-h-96 overflow-y-auto'>
						{partsInCart.map(item => (
							<li key={item.id} className='grid grid-cols-[56px_1fr_auto] 3xl:grid-cols-[80px_1fr_auto] gap-3 items-center text-sm 3xl:text-lg'>
								<Image src={item.image} alt='' width={80} height={80} className='rounded object-contain w-14 h-14 3xl:w-20 3xl:h-20' />
								<span>
									<span className='line-clamp-2'>{item.title}</span>
									<span className='text-slate-500'>
										{item.quantity} × {formatPrice(item.price)}
									</span>
								</span>
								<span className='font-medium text-nowrap'>{formatPrice(item.quantity * item.price)}</span>
							</li>
						))}
					</ul>
					<div className='border-t pt-3 flex justify-between text-lg 3xl:text-2xl font-semibold'>
						<span>Разом</span>
						<span>{formatPrice(totalPrice)}</span>
					</div>
					{!canOrder && <p className='text-red-600'>Мінімальна сума замовлення — {formatPrice(minOrderSum)}</p>}
					{error && (
						<p role='alert' className='rounded-lg bg-red-50 border border-red-300 px-3 py-2 text-red-700'>
							{error}
						</p>
					)}
					<button
						type='submit'
						disabled={!canOrder || isSubmitting}
						className='w-full rounded-lg bg-cyellow py-3 3xl:py-4 text-lg 3xl:text-2xl font-medium hover:bg-amber-500 disabled:bg-cgray disabled:cursor-not-allowed'
					>
						{isSubmitting ? 'Оформлюємо…' : selectedPayment?.online ? 'Підтвердити й оплатити' : 'Підтвердити замовлення'}
					</button>
					<p className='text-xs 3xl:text-base text-slate-500'>
						Ціни й наявність перевіряються під час оформлення. Ми зателефонуємо, якщо щось зміниться.
					</p>
				</aside>
			</form>
		</div>
	);
};

export default Checkout;
