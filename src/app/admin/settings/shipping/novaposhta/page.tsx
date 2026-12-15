'use client';
import { useEffect, useState } from 'react';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import { CityAutocomplete } from '@/shared/checkout/CityAutocomplete';
import { DepartmentPicker } from '@/shared/checkout/DepartmentPicker';
import type { NpSenderInfo, NpSyncStatus, ShippingSettingsView } from '@/types/shipping';

type NpForm = ShippingSettingsView['novaposhta'] & { apiKey: string; clearApiKey: boolean };

const NovaPoshtaSettings = () => {
	const { data, error: loadError } = useAdminData<ShippingSettingsView>('/shipping');
	const [form, setForm] = useState<NpForm | null>(null);
	const [sync, setSync] = useState<NpSyncStatus | null>(null);
	const [sender, setSender] = useState<NpSenderInfo | null>(null);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [busy, setBusy] = useState<string | null>(null);

	const accept = (view: ShippingSettingsView) => {
		setForm({ ...view.novaposhta, apiKey: '', clearApiKey: false });
		setSync(view.sync);
	};
	useEffect(() => {
		if (data) accept(data);
	}, [data]);

	// Поки триває синхронізація — оновлюємо стан
	useEffect(() => {
		if (!sync?.running) return;
		const timer = setInterval(() => {
			adminFetch<NpSyncStatus>('GET', '/shipping/np-sync')
				.then(setSync)
				.catch(() => undefined);
		}, 3000);
		return () => clearInterval(timer);
	}, [sync?.running]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form || !sync) return <Spinner />;

	const set = <K extends keyof NpForm>(key: K, value: NpForm[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));

	const run = async (name: string, action: () => Promise<void>) => {
		setBusy(name);
		setMessage(null);
		try {
			await action();
		} catch (err) {
			setMessage({ kind: 'error', text: (err as Error).message });
		} finally {
			setBusy(null);
		}
	};

	const save = () =>
		run('save', async () => {
			accept(await adminFetch<ShippingSettingsView>('PUT', '/shipping/novaposhta', form));
			setMessage({ kind: 'success', text: 'Налаштування Нової Пошти збережено' });
		});

	const loadSender = () =>
		run('sender', async () => {
			if (form.apiKey) throw new Error('Спершу збережіть новий API-ключ');
			const info = await adminFetch<NpSenderInfo>('POST', '/shipping/np-sender');
			setSender(info);
			setForm(prev => {
				if (!prev) return prev;
				const contact = info.contacts.find(item => item.ref === prev.contactRef) ?? info.contacts[0];
				return {
					...prev,
					senderRef: info.senderRef,
					senderName: info.senderName,
					contactRef: contact?.ref ?? '',
					contactName: contact?.name ?? '',
					senderPhone: prev.senderPhone || contact?.phone || '',
				};
			});
			setMessage({ kind: 'success', text: `Відправник: ${info.senderName}. Перевірте контактну особу й натисніть «Зберегти».` });
		});

	const startSync = () =>
		run('sync', async () => {
			setSync(await adminFetch<NpSyncStatus>('POST', '/shipping/np-sync'));
		});

	const contacts = sender?.contacts ?? (form.contactRef ? [{ ref: form.contactRef, name: form.contactName, phone: form.senderPhone }] : []);
	const numberField = (key: 'weight' | 'length' | 'width' | 'height', label: string, step = '1') => (
		<Field label={label} htmlFor={`np-${key}`}>
			<input id={`np-${key}`} type='number' min={0} step={step} value={form[key]} onChange={event => set(key, Number(event.target.value))} className={inputClass} />
		</Field>
	);

	return (
		<div className='grid gap-4'>
			<PageHeader
				title='Нова Пошта'
				actions={
					<Button variant='primary' onClick={save} disabled={busy !== null}>
						{busy === 'save' ? 'Збереження…' : 'Зберегти'}
					</Button>
				}
			/>
			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Доступність'>
				<Checkbox checked={form.enabled} onChange={value => set('enabled', value)} label='Пропонувати покупцям доставку Новою Поштою' />
			</Card>

			<Card title='API-ключ'>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field
						label='API-ключ'
						hint={
							form.hasApiKey
								? `Збережено ключ ${form.apiKeyHint}. Введіть новий, лише щоб замінити.`
								: 'Створіть ключ у кабінеті Нової Пошти: Налаштування → Безпека → API-ключі.'
						}
						htmlFor='np-key'
					>
						<input id='np-key' type='password' autoComplete='off' value={form.apiKey} onChange={event => set('apiKey', event.target.value)} className={inputClass} placeholder={form.hasApiKey ? form.apiKeyHint : ''} />
					</Field>
					{form.hasApiKey && (
						<div className='content-end grid'>
							<Checkbox checked={form.clearApiKey} onChange={value => set('clearApiKey', value)} label='Видалити збережений ключ' />
						</div>
					)}
				</div>
			</Card>

			<Card
				title='Відправник'
				actions={
					<Button onClick={loadSender} disabled={busy !== null || !form.hasApiKey}>
						{busy === 'sender' ? 'Завантаження…' : 'Отримати з кабінету НП'}
					</Button>
				}
			>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field label='Відправник' hint='Береться з кабінету за API-ключем'>
						<p className='py-2'>{form.senderName || '—'}</p>
					</Field>
					<Field label='Контактна особа' htmlFor='np-contact'>
						<select
							id='np-contact'
							value={form.contactRef}
							onChange={event => {
								const contact = contacts.find(item => item.ref === event.target.value);
								setForm(prev => (prev ? { ...prev, contactRef: contact?.ref ?? '', contactName: contact?.name ?? '', senderPhone: contact?.phone || prev.senderPhone } : prev));
							}}
							className={inputClass}
						>
							<option value=''>— оберіть —</option>
							{contacts.map(contact => (
								<option key={contact.ref} value={contact.ref}>
									{contact.name}
								</option>
							))}
						</select>
					</Field>
					<Field label='Телефон відправника' htmlFor='np-phone'>
						<input id='np-phone' value={form.senderPhone} onChange={event => set('senderPhone', event.target.value)} className={inputClass} placeholder='380XXXXXXXXX' />
					</Field>
					<div />
					<Field label='Місто відправлення'>
						{form.senderCityRef ? (
							<div className='flex items-start justify-between gap-4 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2'>
								<span>{form.senderCityName}</span>
								<button
									type='button'
									onClick={() => setForm(prev => (prev ? { ...prev, senderCityRef: '', senderCityName: '', senderWarehouseRef: '', senderWarehouseName: '' } : prev))}
									className='shrink-0 text-sm text-amber-700 underline'
								>
									Змінити
								</button>
							</div>
						) : (
							<CityAutocomplete
								value={null}
								onChange={city => setForm(prev => (prev && city ? { ...prev, senderCityRef: city.ref, senderCityName: `${city.name} (${city.area} обл.)`, senderWarehouseRef: '', senderWarehouseName: '' } : prev))}
								inputClassName={inputClass}
							/>
						)}
					</Field>
					<Field label='Відділення відправлення'>
						{form.senderCityRef ? (
							<DepartmentPicker
								cityRef={form.senderCityRef}
								value={form.senderWarehouseRef ? { ref: form.senderWarehouseRef, number: 0, name: form.senderWarehouseName, isPostomat: false } : null}
								onChange={department => setForm(prev => (prev ? { ...prev, senderWarehouseRef: department?.ref ?? '', senderWarehouseName: department?.name ?? '' } : prev))}
								inputClassName={inputClass}
							/>
						) : (
							<p className='py-2 text-slate-500'>Спершу оберіть місто</p>
						)}
					</Field>
				</div>
			</Card>

			<Card title='Параметри ЕН за замовчуванням'>
				<div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-4'>
					<Field label='Хто платить за доставку' hint='Якщо сума замовлення від порогу безкоштовної доставки — завжди відправник' htmlFor='np-payer'>
						<select id='np-payer' value={form.payer} onChange={event => set('payer', event.target.value as NpForm['payer'])} className={inputClass}>
							<option value='Recipient'>Отримувач</option>
							<option value='Sender'>Відправник</option>
						</select>
					</Field>
					<Field label='Оплата, коли платить відправник' htmlFor='np-payment'>
						<select id='np-payment' value={form.paymentMethod} onChange={event => set('paymentMethod', event.target.value as NpForm['paymentMethod'])} className={inputClass}>
							<option value='Cash'>Готівка</option>
							<option value='NonCash'>Безготівково (за договором)</option>
						</select>
					</Field>
					<Field label='Тип вантажу' htmlFor='np-cargo'>
						<select id='np-cargo' value={form.cargoType} onChange={event => set('cargoType', event.target.value as NpForm['cargoType'])} className={inputClass}>
							<option value='Parcel'>Посилка</option>
							<option value='Cargo'>Вантаж</option>
						</select>
					</Field>
					{numberField('weight', 'Вага, кг', '0.1')}
					{numberField('length', 'Довжина, см')}
					{numberField('width', 'Ширина, см')}
					{numberField('height', 'Висота, см')}
					<Field label='Опис вантажу' htmlFor='np-description'>
						<input id='np-description' value={form.description} maxLength={100} onChange={event => set('description', event.target.value)} className={inputClass} />
					</Field>
				</div>
				<p className='pt-2 text-xs 3xl:text-base text-slate-500'>Оголошена вартість — сума замовлення. Усе можна змінити в замовленні перед створенням ЕН.</p>
			</Card>

			<Card
				title='Міста й відділення'
				actions={
					<Button onClick={startSync} disabled={busy !== null || sync.running}>
						{sync.running ? 'Оновлюється…' : 'Оновити зараз'}
					</Button>
				}
			>
				<div className='grid gap-2 text-sm 3xl:text-lg'>
					<Checkbox checked={form.autoSync} onChange={value => set('autoSync', value)} label='Оновлювати автоматично раз на добу' />
					<p>
						Джерело на сайті:{' '}
						<span className='font-medium'>{sync.source === 'own' ? 'власний довідник (з API Нової Пошти)' : 'таблиці модуля OpenCart (до першого оновлення)'}</span>
					</p>
					{sync.lastRunAt && (
						<p>
							Останнє оновлення: {new Date(sync.lastRunAt).toLocaleString('uk-UA')} —{' '}
							{sync.ok ? (
								<span className='text-green-700'>
									успішно (міст: {sync.cities.toLocaleString('uk-UA')}, відділень і поштоматів: {sync.warehouses.toLocaleString('uk-UA')})
								</span>
							) : (
								<span className='text-red-700'>помилка: {sync.error}</span>
							)}
						</p>
					)}
					{sync.running && <p className='text-slate-500'>Завантаження довідника займає кілька хвилин…</p>}
				</div>
			</Card>
		</div>
	);
};

export default NovaPoshtaSettings;
