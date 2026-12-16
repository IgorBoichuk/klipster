'use client';
import { use, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import type { PaymentSection, PaymentSettingsView } from '@/types/payments';

type FieldDef =
	| { key: string; kind: 'text'; label: string; hint?: string; placeholder?: string }
	| { key: string; kind: 'secret'; label: string; hint?: string }
	| { key: string; kind: 'checkbox'; label: string; hint?: string }
	| { key: string; kind: 'select'; label: string; hint?: string; options: Array<[string, string]> };

interface SectionDef {
	title: string;
	enableLabel: string;
	intro: ReactNode;
	fields: FieldDef[];
	online: boolean;
}

const WALLETS_NOTE = 'Google Pay і Apple Pay показуються на сторінці оплати сервісу, якщо їх увімкнено у вашому кабінеті сервісу.';

const SECTIONS: Partial<Record<PaymentSection, SectionDef>> = {
	liqpay: {
		title: 'LiqPay',
		enableLabel: 'Пропонувати покупцям оплату через LiqPay',
		online: true,
		intro: (
			<>
				Ключі — у кабінеті LiqPay: Налаштування → API. Для тестування підійдуть ключі «sandbox_…». {WALLETS_NOTE}{' '}
				<a href='https://www.liqpay.ua/uk/doc' target='_blank' rel='noopener noreferrer' className='text-amber-700 underline'>
					Документація
				</a>
			</>
		),
		fields: [
			{ key: 'publicKey', kind: 'text', label: 'Публічний ключ (public_key)', placeholder: 'i00000000000' },
			{ key: 'privateKey', kind: 'secret', label: 'Приватний ключ (private_key)' },
			{
				key: 'hash',
				kind: 'select',
				label: 'Алгоритм підпису',
				hint: 'Якщо LiqPay відповідає «невірний підпис» — спробуйте інший',
				options: [
					['sha3-256', 'SHA3-256 (за документацією)'],
					['sha1', 'SHA1 (старі ключі)'],
				],
			},
		],
	},
	wayforpay: {
		title: 'WayForPay',
		enableLabel: 'Пропонувати покупцям оплату через WayForPay',
		online: true,
		intro: (
			<>
				Merchant login і Merchant secret key — у кабінеті WayForPay: Налаштування магазину. {WALLETS_NOTE}{' '}
				<a href='https://wiki.wayforpay.com/' target='_blank' rel='noopener noreferrer' className='text-amber-700 underline'>
					Документація
				</a>
			</>
		),
		fields: [
			{ key: 'merchantAccount', kind: 'text', label: 'Merchant login (merchantAccount)' },
			{ key: 'secretKey', kind: 'secret', label: 'Merchant secret key' },
			{
				key: 'domain',
				kind: 'text',
				label: 'Домен магазину',
				hint: 'Як зареєстровано у WayForPay. Порожньо — домен сайту',
				placeholder: 'shop.com.ua',
			},
		],
	},
	monobank: {
		title: 'plata by mono',
		enableLabel: 'Пропонувати покупцям оплату через plata by mono',
		online: true,
		intro: (
			<>
				Токен — у кабінеті monobank для бізнесу (web.monobank.ua). Тестовий токен можна отримати на api.monobank.ua. {WALLETS_NOTE}{' '}
				<a href='https://monobank.ua/api-docs/acquiring' target='_blank' rel='noopener noreferrer' className='text-amber-700 underline'>
					Документація
				</a>
			</>
		),
		fields: [{ key: 'token', kind: 'secret', label: 'Токен (X-Token)' }],
	},
	rozetkapay: {
		title: 'RozetkaPay',
		enableLabel: 'Пропонувати покупцям оплату через RozetkaPay',
		online: true,
		intro: (
			<>
				Логін і пароль API видає RozetkaPay після підключення (business.rozetkapay.com). {WALLETS_NOTE}{' '}
				<a href='https://docs.rozetkapay.com/' target='_blank' rel='noopener noreferrer' className='text-amber-700 underline'>
					Документація
				</a>
			</>
		),
		fields: [
			{ key: 'login', kind: 'text', label: 'Логін' },
			{ key: 'password', kind: 'secret', label: 'Пароль' },
			{
				key: 'sandbox',
				kind: 'checkbox',
				label: 'Тестовий сервер (api-epdev.rozetkapay.com)',
				hint: 'Для тестових логіна й пароля; справжні гроші не списуються',
			},
		],
	},
	transfer: {
		title: 'Оплата за реквізитами',
		enableLabel: 'Пропонувати покупцям переказ на рахунок',
		online: false,
		intro: (
			<>
				Покупець бачить реквізити після оформлення. Реквізити змінюються в{' '}
				<Link href='/admin/settings' className='text-amber-700 underline'>
					Загальних налаштуваннях
				</Link>
				. Після надходження коштів позначте замовлення оплаченим вручну.
			</>
		),
		fields: [],
	},
	cod: {
		title: 'Оплата при отриманні',
		enableLabel: 'Пропонувати покупцям оплату при отриманні (накладений платіж)',
		online: false,
		intro: <>Покупець платить у відділенні під час отримання. Чек за таку оплату видає перевізник.</>,
		fields: [],
	},
};

type Form = Record<string, unknown>;

const PaymentMethodSettings = ({ params }: { params: Promise<{ method: string }> }) => {
	const { method } = use(params);
	const section = method as PaymentSection;
	const def = SECTIONS[section];

	const { data, error: loadError } = useAdminData<PaymentSettingsView>('/payments');
	const [form, setForm] = useState<Form | null>(null);
	const [view, setView] = useState<PaymentSettingsView[PaymentSection] | null>(null);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [isSaving, setIsSaving] = useState(false);

	const accept = (all: PaymentSettingsView) => {
		const current = all[section];
		setView(current);
		const { saved, hints, ...values } = current;
		void saved;
		void hints;
		setForm({ ...values });
	};
	useEffect(() => {
		if (data) accept(data);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [data]);

	if (!def) notFound();
	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form || !view) return <Spinner />;

	const set = (key: string, value: unknown) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const save = async () => {
		setIsSaving(true);
		setMessage(null);
		try {
			accept(await adminFetch<PaymentSettingsView>('PUT', `/payments/${section}`, form));
			setMessage({ kind: 'success', text: `Налаштування «${def.title}» збережено` });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setIsSaving(false);
		}
	};

	const renderField = (field: FieldDef) => {
		const id = `pay-${field.key}`;
		if (field.kind === 'checkbox') {
			return (
				<div key={field.key} className='grid gap-1 md:col-span-2'>
					<Checkbox checked={Boolean(form[field.key])} onChange={value => set(field.key, value)} label={field.label} />
					{field.hint && <p className='text-xs 3xl:text-base text-slate-500'>{field.hint}</p>}
				</div>
			);
		}
		if (field.kind === 'secret') {
			const saved = view.saved[field.key];
			return (
				<div key={field.key} className='grid gap-2'>
					<Field label={field.label} hint={saved ? `Збережено ${view.hints[field.key]}. Введіть новий, лише щоб замінити.` : field.hint} htmlFor={id}>
						<input
							id={id}
							type='password'
							autoComplete='off'
							value={String(form[field.key] ?? '')}
							onChange={event => set(field.key, event.target.value)}
							className={inputClass}
							placeholder={view.hints[field.key]}
						/>
					</Field>
					{saved && (
						<Checkbox
							checked={Boolean(form[`clear_${field.key}`])}
							onChange={value => set(`clear_${field.key}`, value)}
							label='Видалити збережене значення'
						/>
					)}
				</div>
			);
		}
		if (field.kind === 'select') {
			return (
				<Field key={field.key} label={field.label} hint={field.hint} htmlFor={id}>
					<select id={id} value={String(form[field.key] ?? '')} onChange={event => set(field.key, event.target.value)} className={inputClass}>
						{field.options.map(([value, label]) => (
							<option key={value} value={value}>
								{label}
							</option>
						))}
					</select>
				</Field>
			);
		}
		return (
			<Field key={field.key} label={field.label} hint={field.hint} htmlFor={id}>
				<input
					id={id}
					value={String(form[field.key] ?? '')}
					onChange={event => set(field.key, event.target.value)}
					className={inputClass}
					placeholder={field.placeholder}
				/>
			</Field>
		);
	};

	return (
		<div className='grid gap-4'>
			<PageHeader
				title={def.title}
				actions={
					<Button variant='primary' onClick={save} disabled={isSaving}>
						{isSaving ? 'Збереження…' : 'Зберегти'}
					</Button>
				}
			/>
			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Доступність'>
				<Checkbox checked={Boolean(form.enabled)} onChange={value => set('enabled', value)} label={def.enableLabel} />
				<p className='pt-2 text-sm 3xl:text-lg text-slate-600'>{def.intro}</p>
			</Card>

			{def.fields.length > 0 && (
				<Card title='Доступ до API'>
					<div className='grid gap-3 md:grid-cols-2'>{def.fields.map(renderField)}</div>
				</Card>
			)}

			{def.online && (
				<Card title='Як це працює'>
					<ul className='grid gap-1 text-sm 3xl:text-lg text-slate-600 list-disc pl-5'>
						<li>Після оформлення покупець переходить на сторінку оплати {def.title} і повертається на сайт.</li>
						<li>
							Статус оплати приходить автоматично на адресу <code className='rounded bg-slate-100 px-1'>/api/payments/callback/{section}</code> вашого
							сайту — у кабінеті сервісу її вказувати не потрібно. Сайт має бути доступний з інтернету за https.
						</li>
						<li>Статус замовлення при цьому не змінюється — лише статус оплати. Його можна перевірити вручну кнопкою в замовленні.</li>
					</ul>
				</Card>
			)}
		</div>
	);
};

export default PaymentMethodSettings;
