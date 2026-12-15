/** Запити до API Нової Пошти v2.0 (https://api.novaposhta.ua/v2.0/json/) */
import { AdminError } from '../adminAuth';
import type { NovaPoshtaSettings, NpSenderInfo, Payer } from '@/types/shipping';

const API_URL = 'https://api.novaposhta.ua/v2.0/json/';

interface NpResponse<T> {
	success: boolean;
	data: T[];
	errors: string[];
	warnings: string[];
	info?: { totalCount?: number };
}

export const npCall = async <T = Record<string, unknown>>(
	apiKey: string,
	modelName: string,
	calledMethod: string,
	methodProperties: Record<string, unknown> = {},
	timeoutMs = 30_000
): Promise<NpResponse<T>> => {
	// Довідники адрес (Address) доступні й без ключа; решта — лише з ключем
	if (!apiKey && modelName !== 'Address') throw new AdminError('Вкажіть API-ключ Нової Пошти в Налаштуваннях → Поштові сервіси → Нова Пошта');
	let response: Response;
	try {
		response = await fetch(API_URL, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ apiKey, modelName, calledMethod, methodProperties }),
			signal: AbortSignal.timeout(timeoutMs),
			cache: 'no-store',
		});
	} catch {
		throw new AdminError('Сервер Нової Пошти не відповідає — спробуйте пізніше', 502);
	}
	const json = (await response.json().catch(() => null)) as NpResponse<T> | null;
	if (!json) throw new AdminError(`Нова Пошта повернула помилку ${response.status}`, 502);
	if (!json.success) {
		const errors = [...(json.errors ?? [])].filter(Boolean);
		throw new AdminError(`Нова Пошта: ${errors.join('; ') || 'невідома помилка'}`, 502);
	}
	return json;
};

/** Відправник і його контактні особи за API-ключем */
export const getSenderInfo = async (apiKey: string): Promise<NpSenderInfo> => {
	const senders = await npCall<{ Ref: string; Description: string }>(apiKey, 'Counterparty', 'getCounterparties', { CounterpartyProperty: 'Sender', Page: '1' });
	const sender = senders.data[0];
	if (!sender) throw new AdminError('У кабінеті Нової Пошти не знайдено відправника для цього ключа');
	const contacts = await npCall<{ Ref: string; Description: string; Phones: string }>(apiKey, 'Counterparty', 'getCounterpartyContactPersons', { Ref: sender.Ref, Page: '1' });
	return {
		senderRef: sender.Ref,
		senderName: sender.Description,
		contacts: contacts.data.map(contact => ({ ref: contact.Ref, name: contact.Description, phone: contact.Phones ?? '' })),
	};
};

// ---------- ЕН ----------

export interface NpRecipient {
	firstName: string;
	lastName: string;
	phone: string; // 380XXXXXXXXX
	service: 'warehouse' | 'courier';
	cityRef: string;
	cityName: string;
	area: string;
	warehouseRef: string;
	street: string;
	house: string;
	flat: string;
}

export interface NpDocumentParams {
	payer: Payer;
	weight: number;
	length: number;
	width: number;
	height: number;
	declaredPrice: number;
	description: string;
}

const kyivDate = () => {
	const parts = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date());
	const get = (type: string) => parts.find(part => part.type === type)?.value ?? '';
	return `${get('day')}.${get('month')}.${get('year')}`;
};

const assertSender = (settings: NovaPoshtaSettings) => {
	const missing = [
		!settings.senderRef && 'відправник',
		!settings.contactRef && 'контактна особа',
		!settings.senderPhone && 'телефон відправника',
		!settings.senderCityRef && 'місто відправлення',
		!settings.senderWarehouseRef && 'відділення відправлення',
	].filter(Boolean);
	if (missing.length) throw new AdminError(`Заповніть у Налаштуваннях → Поштові сервіси → Нова Пошта: ${missing.join(', ')}`);
};

/** Створює ЕН у кабінеті Нової Пошти; повертає номер і Ref */
export const createNpDocument = async (settings: NovaPoshtaSettings, recipient: NpRecipient, params: NpDocumentParams) => {
	assertSender(settings);
	const apiKey = settings.apiKey;
	const volume = (params.length * params.width * params.height) / 1_000_000; // м³
	const common = {
		PayerType: params.payer,
		PaymentMethod: params.payer === 'Sender' ? settings.paymentMethod : 'Cash',
		DateTime: kyivDate(),
		CargoType: settings.cargoType,
		Weight: String(params.weight),
		VolumeGeneral: volume.toFixed(4),
		SeatsAmount: '1',
		// Габарити місця — обов'язкові для поштоматів
		OptionsSeat: [
			{
				volumetricVolume: volume.toFixed(4),
				volumetricWidth: String(params.width),
				volumetricLength: String(params.length),
				volumetricHeight: String(params.height),
				weight: String(params.weight),
			},
		],
		Description: params.description,
		Cost: String(Math.max(1, Math.round(params.declaredPrice))),
		CitySender: settings.senderCityRef,
		Sender: settings.senderRef,
		SenderAddress: settings.senderWarehouseRef,
		ContactSender: settings.contactRef,
		SendersPhone: settings.senderPhone.replace(/\D/g, ''),
		RecipientsPhone: recipient.phone,
	};

	let properties: Record<string, unknown>;
	if (recipient.service === 'warehouse') {
		// Отримувач — приватна особа; НП повертає його Ref і Ref контактної особи
		const created = await npCall<{ Ref: string; ContactPerson?: { data?: Array<{ Ref: string }> } }>(apiKey, 'Counterparty', 'save', {
			FirstName: recipient.firstName,
			MiddleName: '',
			LastName: recipient.lastName,
			Phone: recipient.phone,
			Email: '',
			CounterpartyType: 'PrivatePerson',
			CounterpartyProperty: 'Recipient',
		});
		const counterparty = created.data[0];
		const contactRef = counterparty?.ContactPerson?.data?.[0]?.Ref;
		if (!counterparty?.Ref || !contactRef) throw new AdminError('Нова Пошта не повернула дані отримувача');
		properties = {
			...common,
			ServiceType: 'WarehouseWarehouse', // і для відділень, і для поштоматів
			CityRecipient: recipient.cityRef,
			Recipient: counterparty.Ref,
			RecipientAddress: recipient.warehouseRef,
			ContactRecipient: contactRef,
		};
	} else {
		// Кур'єрська доставка: адреса текстом, без попереднього створення контрагента
		if (!recipient.street || !recipient.house) throw new AdminError("Для кур'єрської доставки вкажіть вулицю й номер будинку");
		properties = {
			...common,
			ServiceType: 'WarehouseDoors',
			NewAddress: '1',
			RecipientCityName: recipient.cityName,
			RecipientArea: recipient.area,
			RecipientAreaRegions: '',
			RecipientAddressName: recipient.street,
			RecipientHouse: recipient.house,
			RecipientFlat: recipient.flat,
			RecipientName: `${recipient.lastName} ${recipient.firstName}`,
			RecipientType: 'PrivatePerson',
		};
	}

	const result = await npCall<{ Ref: string; IntDocNumber: string; CostOnSite?: number | string }>(apiKey, 'InternetDocument', 'save', properties);
	const document = result.data[0];
	if (!document?.IntDocNumber) throw new AdminError('Нова Пошта не повернула номер ЕН');
	return { number: document.IntDocNumber, ref: document.Ref, cost: document.CostOnSite != null ? Number(document.CostOnSite) : null };
};

export const deleteNpDocument = async (apiKey: string, ref: string) => {
	await npCall(apiKey, 'InternetDocument', 'delete', { DocumentRefs: ref });
};

/** PDF накладної або маркування 100×100 з кабінету НП */
export const fetchNpPrintForm = async (apiKey: string, ref: string, kind: 'document' | 'marking') => {
	const path = kind === 'document' ? 'printDocument' : 'printMarking100x100';
	const url = `https://my.novaposhta.ua/orders/${path}/orders[]/${encodeURIComponent(ref)}/type/pdf/apiKey/${encodeURIComponent(apiKey)}`;
	let response: Response;
	try {
		response = await fetch(url, { signal: AbortSignal.timeout(30_000), cache: 'no-store' });
	} catch {
		throw new AdminError('Кабінет Нової Пошти не відповідає', 502);
	}
	const type = response.headers.get('content-type') ?? '';
	if (!response.ok || !type.includes('pdf')) throw new AdminError('Нова Пошта не віддала PDF для друку', 502);
	return Buffer.from(await response.arrayBuffer());
};
