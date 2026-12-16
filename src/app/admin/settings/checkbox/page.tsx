'use client';
import { useEffect, useState } from 'react';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import type { PaymentSettingsView } from '@/types/payments';

const TRANSFER_LABELS = ['З поточного рахунку', 'Інтернет банкінг', 'Переказ через ПТКС банку'];

interface Form {
	enabled: boolean;
	autoReceipts: boolean;
	sendEmail: boolean;
	transferLabel: string;
	licenseKey: string;
	pinCode: string;
	clear_licenseKey: boolean;
	clear_pinCode: boolean;
}

// Фіскальні чеки через Checkbox
const CheckboxSettings = () => {
	const { data, error: loadError } = useAdminData<PaymentSettingsView>('/payments');
	const [form, setForm] = useState<Form | null>(null);
	const [view, setView] = useState<PaymentSettingsView['checkbox'] | null>(null);
	const [wasAuto, setWasAuto] = useState(false);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [busy, setBusy] = useState<'save' | 'test' | null>(null);

	const accept = (all: PaymentSettingsView) => {
		const current = all.checkbox;
		setView(current);
		setWasAuto(Boolean(current.autoReceipts));
		setForm({
			enabled: Boolean(current.enabled),
			autoReceipts: Boolean(current.autoReceipts),
			sendEmail: Boolean(current.sendEmail),
			transferLabel: String(current.transferLabel ?? TRANSFER_LABELS[0]),
			licenseKey: '',
			pinCode: '',
			clear_licenseKey: false,
			clear_pinCode: false,
		});
	};
	useEffect(() => {
		if (data) accept(data);
	}, [data]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form || !view) return <Spinner />;

	const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));
	const keysSaved = view.saved.licenseKey && view.saved.pinCode;

	const save = async () => {
		setBusy('save');
		setMessage(null);
		try {
			accept(await adminFetch<PaymentSettingsView>('PUT', '/payments/checkbox', form));
			setMessage({ kind: 'success', text: 'Налаштування Checkbox збережено' });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setBusy(null);
		}
	};

	const test = async () => {
		setBusy('test');
		setMessage(null);
		try {
			const result = await adminFetch<{ cashier: string; shift: string }>('POST', '/payments/checkbox-test');
			setMessage({ kind: 'success', text: `Підключення працює. Касир: ${result.cashier}; ${result.shift}.` });
		} catch (error) {
			setMessage({ kind: 'error', text: (error as Error).message });
		} finally {
			setBusy(null);
		}
	};

	const secret = (key: 'licenseKey' | 'pinCode', label: string, hint: string) => (
		<div className='grid gap-2'>
			<Field label={label} hint={view.saved[key] ? `Збережено ${view.hints[key]}. Введіть новий, лише щоб замінити.` : hint} htmlFor={`cb-${key}`}>
				<input
					id={`cb-${key}`}
					type='password'
					autoComplete='off'
					inputMode={key === 'pinCode' ? 'numeric' : undefined}
					value={form[key]}
					onChange={event => set(key, event.target.value)}
					className={inputClass}
					placeholder={view.hints[key]}
				/>
			</Field>
			{view.saved[key] && (
				<Checkbox checked={form[`clear_${key}`]} onChange={value => set(`clear_${key}`, value)} label='Видалити збережене значення' />
			)}
		</div>
	);

	return (
		<div className='grid gap-4'>
			<p className='text-sm 3xl:text-lg text-slate-500'>Налаштування → Чеки (Checkbox)</p>
			<PageHeader
				title='Чеки (Checkbox)'
				actions={
					<Button variant='primary' onClick={save} disabled={busy !== null}>
						{busy === 'save' ? 'Збереження…' : 'Зберегти'}
					</Button>
				}
			/>
			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Фіскалізація'>
				<div className='grid gap-2'>
					<Checkbox checked={form.enabled} onChange={value => set('enabled', value)} label='Видавати фіскальні чеки через Checkbox' />
					<p className='text-sm 3xl:text-lg text-slate-600'>
						Чек видається кнопкою «Видати чек» в оплаченому замовленні. У чек передається спосіб оплати: платіжний інтегратор (LiqPay, WayForPay,
						plata by mono, RozetkaPay) з маскою картки й RRN або безготівковий переказ за реквізитами.
					</p>
				</div>
			</Card>

			<Card
				title='Доступ до каси'
				actions={
					<Button onClick={test} disabled={busy !== null || !keysSaved}>
						{busy === 'test' ? 'Перевірка…' : 'Перевірити'}
					</Button>
				}
			>
				<div className='grid gap-3 md:grid-cols-2'>
					{secret('licenseKey', 'Ключ ліцензії каси (X-License-Key)', 'Кабінет Checkbox → Каси → ваша каса → ключ ліцензії')}
					{secret('pinCode', 'PIN-код касира', 'Кабінет Checkbox → Касири → PIN-код')}
				</div>
				<p className='pt-2 text-xs 3xl:text-base text-slate-500'>
					Якщо зміна закрита, вона відкриється автоматично перед першим чеком. Щоб перевірити підключення, спершу збережіть ключ і PIN-код.
				</p>
			</Card>

			<Card title='Автоматична видача'>
				<div className='grid gap-2'>
					<Checkbox
						checked={form.autoReceipts}
						onChange={value => set('autoReceipts', value)}
						label='Видавати чек автоматично після успішної онлайн-оплати'
					/>
					<p className='text-sm 3xl:text-lg text-slate-600'>
						Працює лише для замовлень, оформлених після збереження цього налаштування. Для попередніх замовлень чек видається тільки кнопкою.
					</p>
					{form.autoReceipts && !wasAuto && (
						<Alert kind='info'>Після збереження автоматичні чеки будуть видаватися для нових замовлень, оформлених з цього моменту.</Alert>
					)}
				</div>
			</Card>

			<Card title='Параметри чека'>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field label='Форма оплати в чеку для переказу за реквізитами' hint='Назва з довідника Checkbox' htmlFor='cb-transfer-label'>
						<select
							id='cb-transfer-label'
							value={form.transferLabel}
							onChange={event => set('transferLabel', event.target.value)}
							className={inputClass}
						>
							{TRANSFER_LABELS.map(label => (
								<option key={label} value={label}>
									{label}
								</option>
							))}
						</select>
					</Field>
					<div className='grid content-center'>
						<Checkbox
							checked={form.sendEmail}
							onChange={value => set('sendEmail', value)}
							label='Надсилати чек покупцю на email (якщо вказаний у замовленні)'
						/>
					</div>
				</div>
			</Card>
		</div>
	);
};

export default CheckboxSettings;
