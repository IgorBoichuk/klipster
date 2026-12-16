'use client';
import { Card, Checkbox, Field, inputClass } from '@/shared/admin/ui';
import { Alert, ColorField, LayoutHeader, SchemeField, SizesField, Spinner, useLayoutForm } from '@/shared/admin/LayoutFields';
import { DEFAULT_FOOTER } from '@/shared/layoutDefaults';
import type { FooterSettings } from '@/types/layout';

const AdminFooterSettings = () => {
	const { form, set, error, message, isSaving, isDirty, onSubmit, reset } = useLayoutForm<FooterSettings>('footer', DEFAULT_FOOTER);

	if (error) return <Alert>{error}</Alert>;
	if (!form) return <Spinner />;

	return (
		<form onSubmit={onSubmit} className='grid gap-4 3xl:gap-6 max-w-5xl 3xl:max-w-7xl'>
			<LayoutHeader
				title='Футер'
				description='Підвал сайту: розміри, кольори, блоки, текст і копірайт. Контакти й адреса — у «Налаштування → Загальні».'
				isSaving={isSaving}
				isDirty={isDirty}
				onReset={reset}
			/>
			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Розміри'>
				<div className='grid gap-4'>
					<SizesField
						id='paddingY'
						label='Відступ зверху й знизу'
						hint='Від 0 до 120 px — від нього залежить висота футера'
						min={0}
						max={120}
						value={form.paddingY}
						onChange={value => set('paddingY', value)}
					/>
					<SizesField
						id='logoHeight'
						label='Висота логотипу'
						hint='Від 20 до 200 px'
						min={20}
						max={200}
						value={form.logoHeight}
						onChange={value => set('logoHeight', value)}
					/>
				</div>
			</Card>

			<Card title='Кольори'>
				<div className='grid gap-3 md:grid-cols-2 lg:grid-cols-4'>
					<ColorField id='background' label='Фон' value={form.background} onChange={value => set('background', value)} />
					<SchemeField id='scheme' value={form.scheme} onChange={value => set('scheme', value)} />
					<ColorField id='borderColor' label='Лінія зверху' value={form.borderColor} onChange={value => set('borderColor', value)} />
					<Field label='Товщина лінії, px' hint='0 — без лінії' htmlFor='borderWidth'>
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

			<Card title='Блоки'>
				<div className='grid gap-3'>
					<Checkbox checked={form.showLogo} onChange={value => set('showLogo', value)} label='Логотип' />
					<Checkbox checked={form.showMenu} onChange={value => set('showMenu', value)} label='Меню сторінок' />
					<Checkbox checked={form.showContacts} onChange={value => set('showContacts', value)} label='Контакти: телефон, email, Viber, Telegram' />
					<Checkbox checked={form.showAddress} onChange={value => set('showAddress', value)} label='Адреса й графік роботи' />
					<Checkbox
						checked={form.showScrollTop}
						onChange={value => set('showScrollTop', value)}
						label='Кнопка «Нагору» (з’являється при прокрутці)'
					/>
				</div>
			</Card>

			<Card title='Текст'>
				<div className='grid gap-3'>
					<Field
						label='Додатковий текст (HTML)'
						hint='Необов’язковий: короткий опис магазину, юридична інформація, посилання. Абзаци — у <p>…</p>'
						htmlFor='textHtml'
					>
						<textarea
							id='textHtml'
							value={form.textHtml}
							onChange={e => set('textHtml', e.target.value)}
							rows={4}
							className={`${inputClass} font-mono`}
							maxLength={10_000}
						/>
					</Field>
					<Field label='Копірайт' hint='{year} — поточний рік, {company} — назва компанії. Порожньо — не показувати' htmlFor='copyright'>
						<input id='copyright' value={form.copyright} onChange={e => set('copyright', e.target.value)} className={inputClass} maxLength={300} />
					</Field>
				</div>
			</Card>
		</form>
	);
};

export default AdminFooterSettings;
