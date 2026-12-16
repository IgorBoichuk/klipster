'use client';
import { Card, Checkbox, Field, inputClass } from '@/shared/admin/ui';
import { Alert, ColorField, LayoutHeader, SchemeField, SizesField, Spinner, useLayoutForm } from '@/shared/admin/LayoutFields';
import { DEFAULT_HEADER } from '@/shared/layoutDefaults';
import type { HeaderSettings } from '@/types/layout';

const AdminHeaderSettings = () => {
	const { form, set, error, message, isSaving, isDirty, onSubmit, reset } = useLayoutForm<HeaderSettings>('header', DEFAULT_HEADER);

	if (error) return <Alert>{error}</Alert>;
	if (!form) return <Spinner />;

	const setTop = <K extends keyof HeaderSettings['topBar']>(key: K, value: HeaderSettings['topBar'][K]) =>
		set('topBar', { ...form.topBar, [key]: value });

	return (
		<form onSubmit={onSubmit} className='grid gap-4 3xl:gap-6 max-w-5xl 3xl:max-w-7xl'>
			<LayoutHeader
				title='Хедер'
				description='Шапка сайту: розміри, кольори, пошук, іконки, меню та смуга-оголошення. Логотип, телефон і назва — у «Налаштування → Загальні».'
				isSaving={isSaving}
				isDirty={isDirty}
				onReset={reset}
			/>
			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Розміри'>
				<div className='grid gap-4'>
					<SizesField
						id='logoHeight'
						label='Висота логотипу'
						hint='Від 20 до 200 px. Від неї залежить і висота шапки'
						min={20}
						max={200}
						value={form.logoHeight}
						onChange={value => set('logoHeight', value)}
					/>
					<SizesField
						id='paddingY'
						label='Відступ зверху й знизу'
						hint='Від 0 до 80 px. Висота шапки = логотип + два відступи (+ меню на комп’ютері)'
						min={0}
						max={80}
						value={form.paddingY}
						onChange={value => set('paddingY', value)}
					/>
					<Checkbox checked={form.sticky} onChange={value => set('sticky', value)} label='Закріпити шапку вгорі під час прокрутки' />
				</div>
			</Card>

			<Card title='Кольори'>
				<div className='grid gap-3 md:grid-cols-2 lg:grid-cols-4'>
					<ColorField id='background' label='Фон' value={form.background} onChange={value => set('background', value)} />
					<SchemeField id='scheme' value={form.scheme} onChange={value => set('scheme', value)} />
					<ColorField
						id='accentColor'
						label='Акцентний колір'
						hint='Лінія знизу й активний пункт меню'
						value={form.accentColor}
						onChange={value => set('accentColor', value)}
					/>
					<Field label='Товщина лінії знизу, px' hint='0 — без лінії' htmlFor='borderWidth'>
						<input
							id='borderWidth'
							type='number'
							min={0}
							max={10}
							value={form.borderWidth}
							onChange={e => set('borderWidth', Number(e.target.value))}
							className={inputClass}
						/>
					</Field>
				</div>
			</Card>

			<Card title='Елементи'>
				<div className='grid gap-3'>
					<Checkbox checked={form.showSearch} onChange={value => set('showSearch', value)} label='Пошук' />
					{form.showSearch && (
						<Field label='Підказка в полі пошуку' htmlFor='searchPlaceholder' className='md:max-w-xl'>
							<input
								id='searchPlaceholder'
								value={form.searchPlaceholder}
								onChange={e => set('searchPlaceholder', e.target.value)}
								className={inputClass}
								maxLength={100}
							/>
						</Field>
					)}
					<Checkbox checked={form.showPhone} onChange={value => set('showPhone', value)} label='Іконка телефону' />
					<Checkbox
						checked={form.showPhoneNumber}
						onChange={value => set('showPhoneNumber', value)}
						disabled={!form.showPhone}
						label='Номер телефону текстом біля іконки (на комп’ютері)'
					/>
					<Checkbox checked={form.showAccount} onChange={value => set('showAccount', value)} label='Іконка кабінету' />
					<Checkbox
						checked={form.showMenu}
						onChange={value => set('showMenu', value)}
						label='Меню сторінок під шапкою (на комп’ютері; на телефоні — в бургер-меню)'
					/>
					<p className='text-xs 3xl:text-base text-slate-500'>
						Кошик і бургер-меню показуються завжди. Які сторінки в меню — у «Сторінки», галочка «Показувати в меню».
					</p>
				</div>
			</Card>

			<Card title='Смуга-оголошення над шапкою'>
				<div className='grid gap-3'>
					<Checkbox checked={form.topBar.enabled} onChange={value => setTop('enabled', value)} label='Показувати' />
					<div className='grid gap-3 md:grid-cols-2'>
						<Field label='Текст' hint='Наприклад: «Безкоштовна доставка від 1000 грн»' htmlFor='topText'>
							<input id='topText' value={form.topBar.text} onChange={e => setTop('text', e.target.value)} className={inputClass} maxLength={300} />
						</Field>
						<Field label='Посилання' hint='Необов’язкове: /сторінка або https://…' htmlFor='topLink'>
							<input
								id='topLink'
								value={form.topBar.link}
								onChange={e => setTop('link', e.target.value)}
								className={inputClass}
								maxLength={500}
								placeholder='/oplata-i-dostavka'
							/>
						</Field>
						<ColorField id='topBackground' label='Фон' value={form.topBar.background} onChange={value => setTop('background', value)} />
						<ColorField id='topColor' label='Колір тексту' value={form.topBar.color} onChange={value => setTop('color', value)} />
					</div>
					<Checkbox
						checked={form.topBar.dismissible}
						onChange={value => setTop('dismissible', value)}
						label='Відвідувач може закрити (знову з’явиться, коли зміните текст)'
					/>
					{form.topBar.text && (
						<div
							style={{ backgroundColor: form.topBar.background, color: form.topBar.color }}
							className='rounded-lg px-4 py-2 text-center text-sm 3xl:text-lg'
						>
							{form.topBar.text}
						</div>
					)}
				</div>
			</Card>
		</form>
	);
};

export default AdminHeaderSettings;
