'use client';
import { useEffect, useState } from 'react';
import { adminFetch, useAdminData } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, inputClass, PageHeader, Spinner } from '@/shared/admin/ui';
import type { ShippingSettingsView } from '@/types/shipping';

type UpForm = ShippingSettingsView['ukrposhta'] & { bearer: string; token: string; clearBearer: boolean; clearToken: boolean };

const EMPTY_SENDER = { type: 'PRIVATE_ENTREPRENEUR', lastName: '', firstName: '', middleName: '', name: '', edrpou: '', tin: '', phone: '', postcode: '', city: '', street: '', houseNumber: '' };

const UkrposhtaSettings = () => {
	const { data, error: loadError } = useAdminData<ShippingSettingsView>('/shipping');
	const [form, setForm] = useState<UpForm | null>(null);
	const [newSender, setNewSender] = useState(EMPTY_SENDER);
	const [showCreate, setShowCreate] = useState(false);
	const [message, setMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
	const [busy, setBusy] = useState<string | null>(null);

	const accept = (view: ShippingSettingsView) => setForm({ ...view.ukrposhta, bearer: '', token: '', clearBearer: false, clearToken: false });
	useEffect(() => {
		if (data) accept(data);
	}, [data]);

	if (loadError) return <Alert>{loadError}</Alert>;
	if (!form) return <Spinner />;

	const set = <K extends keyof UpForm>(key: K, value: UpForm[K]) => setForm(prev => (prev ? { ...prev, [key]: value } : prev));
	const setSenderField = (key: keyof typeof EMPTY_SENDER, value: string) => setNewSender(prev => ({ ...prev, [key]: value }));
	const keysReady = form.hasBearer && form.hasToken && !form.bearer && !form.token;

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
			accept(await adminFetch<ShippingSettingsView>('PUT', '/shipping/ukrposhta', form));
			setMessage({ kind: 'success', text: 'Налаштування Укрпошти збережено' });
		});

	const checkSender = () =>
		run('check', async () => {
			const client = await adminFetch<{ uuid: string; name: string }>('GET', '/shipping/up-sender');
			setForm(prev => (prev ? { ...prev, senderName: client.name } : prev));
			setMessage({ kind: 'success', text: `Ключі працюють. Відправник: ${client.name || client.uuid}. Натисніть «Зберегти», щоб запам’ятати назву.` });
		});

	const createSender = () =>
		run('create', async () => {
			accept(await adminFetch<ShippingSettingsView>('POST', '/shipping/up-sender', newSender));
			setShowCreate(false);
			setMessage({ kind: 'success', text: 'Відправника створено в Укрпошті й збережено' });
		});

	const numberField = (key: 'weight' | 'length' | 'width' | 'height', label: string) => (
		<Field label={label} htmlFor={`up-${key}`}>
			<input id={`up-${key}`} type='number' min={1} value={form[key]} onChange={event => set(key, Number(event.target.value))} className={inputClass} />
		</Field>
	);
	const senderInput = (key: keyof typeof EMPTY_SENDER, label: string, hint?: string) => (
		<Field label={label} hint={hint} htmlFor={`up-new-${key}`}>
			<input id={`up-new-${key}`} value={newSender[key]} onChange={event => setSenderField(key, event.target.value)} className={inputClass} />
		</Field>
	);

	return (
		<div className='grid gap-4'>
			<PageHeader
				title='Укрпошта'
				actions={
					<Button variant='primary' onClick={save} disabled={busy !== null}>
						{busy === 'save' ? 'Збереження…' : 'Зберегти'}
					</Button>
				}
			/>
			{message && <Alert kind={message.kind}>{message.text}</Alert>}

			<Card title='Доступність'>
				<Checkbox checked={form.enabled} onChange={value => set('enabled', value)} label='Пропонувати покупцям доставку Укрпоштою (у відділення за індексом)' />
			</Card>

			<Card title='Доступ до API'>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field
						label='Bearer (eCom)'
						hint={form.hasBearer ? `Збережено ${form.bearerHint}. Введіть новий, лише щоб замінити.` : 'PROD_BEARER_ECOM — видає менеджер Укрпошти після укладення договору'}
						htmlFor='up-bearer'
					>
						<input id='up-bearer' type='password' autoComplete='off' value={form.bearer} onChange={event => set('bearer', event.target.value)} className={inputClass} placeholder={form.bearerHint} />
					</Field>
					<Field
						label='Counterparty token'
						hint={form.hasToken ? `Збережено ${form.tokenHint}. Введіть новий, лише щоб замінити.` : 'PROD_COUNTERPARTY_TOKEN'}
						htmlFor='up-token'
					>
						<input id='up-token' type='password' autoComplete='off' value={form.token} onChange={event => set('token', event.target.value)} className={inputClass} placeholder={form.tokenHint} />
					</Field>
					<div className='grid gap-2'>
						{form.hasBearer && <Checkbox checked={form.clearBearer} onChange={value => set('clearBearer', value)} label='Видалити збережений Bearer' />}
						{form.hasToken && <Checkbox checked={form.clearToken} onChange={value => set('clearToken', value)} label='Видалити збережений token' />}
					</div>
					<div className='grid gap-1'>
						<Checkbox checked={form.sandbox} onChange={value => set('sandbox', value)} label='Тестовий сервер (dev.ukrposhta.ua)' />
						<p className='text-xs 3xl:text-base text-slate-500'>Для тестових ключів SANDBOX. Накладні з тестового сервера не відправляються.</p>
					</div>
				</div>
			</Card>

			<Card
				title='Відправник'
				actions={
					<div className='flex flex-wrap gap-2'>
						<Button onClick={checkSender} disabled={busy !== null || !keysReady || !form.senderUuid}>
							{busy === 'check' ? 'Перевірка…' : 'Перевірити'}
						</Button>
						<Button onClick={() => setShowCreate(value => !value)} disabled={!keysReady}>
							Створити відправника
						</Button>
					</div>
				}
			>
				<div className='grid gap-3 md:grid-cols-2'>
					<Field label='UUID відправника' hint='Якщо відправник уже створений через API — вставте його uuid; інакше створіть нового' htmlFor='up-sender'>
						<input id='up-sender' value={form.senderUuid} onChange={event => set('senderUuid', event.target.value.trim())} className={inputClass} placeholder='xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' />
					</Field>
					<Field label='Назва'>
						<p className='py-2'>{form.senderName || '—'}</p>
					</Field>
				</div>
				{!keysReady && <p className='pt-2 text-xs 3xl:text-base text-slate-500'>Щоб перевірити чи створити відправника, спершу збережіть Bearer і token.</p>}

				{showCreate && (
					<div className='mt-4 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4'>
						<Field label='Тип відправника' htmlFor='up-new-type'>
							<select id='up-new-type' value={newSender.type} onChange={event => setSenderField('type', event.target.value)} className={`${inputClass} max-w-sm`}>
								<option value='PRIVATE_ENTREPRENEUR'>ФОП</option>
								<option value='COMPANY'>Юридична особа</option>
								<option value='INDIVIDUAL'>Фізична особа</option>
							</select>
						</Field>
						<div className='grid gap-3 md:grid-cols-3'>
							{newSender.type === 'COMPANY' ? (
								<>
									{senderInput('name', 'Назва компанії')}
									{senderInput('edrpou', 'ЄДРПОУ')}
								</>
							) : (
								<>
									{senderInput('lastName', 'Прізвище')}
									{senderInput('firstName', "Ім'я")}
									{senderInput('middleName', 'По батькові')}
									{newSender.type === 'PRIVATE_ENTREPRENEUR' && senderInput('tin', 'ІПН (РНОКПП)', '10 цифр')}
								</>
							)}
							{senderInput('phone', 'Телефон', '0XXXXXXXXX')}
							{senderInput('postcode', 'Індекс відділення відправлення', '5 цифр')}
							{senderInput('city', 'Населений пункт')}
							{senderInput('street', 'Вулиця')}
							{senderInput('houseNumber', 'Будинок')}
						</div>
						<div>
							<Button variant='primary' onClick={createSender} disabled={busy !== null}>
								{busy === 'create' ? 'Створення…' : 'Створити в Укрпошті'}
							</Button>
						</div>
					</div>
				)}
			</Card>

			<Card title='Параметри відправлення за замовчуванням'>
				<div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-4'>
					<Field label='Тип відправлення' htmlFor='up-type'>
						<select id='up-type' value={form.shipmentType} onChange={event => set('shipmentType', event.target.value as UpForm['shipmentType'])} className={inputClass}>
							<option value='STANDARD'>Укрпошта Стандарт</option>
							<option value='EXPRESS'>Укрпошта Експрес</option>
						</select>
					</Field>
					<Field label='Хто платить за доставку' hint='Якщо сума замовлення від порогу безкоштовної доставки — завжди відправник' htmlFor='up-payer'>
						<select id='up-payer' value={form.payer} onChange={event => set('payer', event.target.value as UpForm['payer'])} className={inputClass}>
							<option value='Recipient'>Отримувач</option>
							<option value='Sender'>Відправник</option>
						</select>
					</Field>
					{numberField('weight', 'Вага, г')}
					<Field label='Опис вкладення' htmlFor='up-description'>
						<input id='up-description' value={form.description} maxLength={100} onChange={event => set('description', event.target.value)} className={inputClass} />
					</Field>
					{numberField('length', 'Довжина, см (до 120)')}
					{numberField('width', 'Ширина, см (до 70)')}
					{numberField('height', 'Висота, см (до 70)')}
				</div>
				<p className='pt-2 text-xs 3xl:text-base text-slate-500'>Оголошена цінність — сума замовлення. Усе можна змінити в замовленні перед створенням накладної.</p>
			</Card>
		</div>
	);
};

export default UkrposhtaSettings;
