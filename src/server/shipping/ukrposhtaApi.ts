/**
 * Запити до eCom API Укрпошти (документація: https://dev.ukrposhta.ua/documentation).
 * Авторизація: заголовок «Authorization: Bearer <eCom bearer>» + параметр ?token=<counterparty token> для клієнтів і відправлень.
 */
import { AdminError } from '../adminAuth';
import type { Payer, UkrposhtaSettings } from '@/types/shipping';

const hosts = (sandbox: boolean) =>
	sandbox
		? { api: 'https://dev.ukrposhta.ua/ecom/0.0.1', forms: 'https://dev.ukrposhta.ua/forms/ecom/0.0.1' }
		: { api: 'https://www.ukrposhta.ua/ecom/0.0.1', forms: 'https://www.ukrposhta.ua/forms/ecom/0.0.1' };

const assertKeys = (settings: UkrposhtaSettings) => {
	if (!settings.bearer || !settings.token) throw new AdminError('Вкажіть Bearer і Counterparty token Укрпошти в Налаштуваннях → Поштові сервіси → Укрпошта');
};

/** Текст помилки з відповіді Укрпошти (формат різниться між методами) */
const errorText = (body: unknown, status: number) => {
	if (body && typeof body === 'object') {
		const record = body as Record<string, unknown>;
		const message = record.message ?? record.errorMessage ?? record.error ?? record.Message;
		if (typeof message === 'string' && message) return message;
		if (Array.isArray(record.errors)) return record.errors.map(String).join('; ');
	}
	if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 300);
	return `помилка ${status}`;
};

const request = async <T>(
	settings: UkrposhtaSettings,
	method: 'GET' | 'POST' | 'DELETE',
	path: string,
	{ body, withToken = true, forms = false, binary = false }: { body?: unknown; withToken?: boolean; forms?: boolean; binary?: boolean } = {}
): Promise<T> => {
	assertKeys(settings);
	const base = hosts(settings.sandbox)[forms ? 'forms' : 'api'];
	const url = `${base}${path}${withToken ? `${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(settings.token)}` : ''}`;
	let response: Response;
	try {
		response = await fetch(url, {
			method,
			headers: { authorization: `Bearer ${settings.bearer}`, ...(body ? { 'content-type': 'application/json' } : {}) },
			body: body ? JSON.stringify(body) : undefined,
			signal: AbortSignal.timeout(30_000),
			cache: 'no-store',
		});
	} catch {
		throw new AdminError('Сервер Укрпошти не відповідає — спробуйте пізніше', 502);
	}
	if (binary) {
		if (!response.ok) throw new AdminError(`Укрпошта: ${errorText(await response.text().catch(() => ''), response.status)}`, 502);
		return Buffer.from(await response.arrayBuffer()) as T;
	}
	const text = await response.text();
	let parsed: unknown = text;
	try {
		parsed = text ? JSON.parse(text) : null;
	} catch {
		// не JSON — лишаємо текст
	}
	if (response.status === 401 || response.status === 403) throw new AdminError('Укрпошта: невірний Bearer або token (перевірте також перемикач «тестовий сервер»)', 502);
	if (!response.ok) throw new AdminError(`Укрпошта: ${errorText(parsed, response.status)}`, 502);
	return parsed as T;
};

// ---------- адреси й клієнти ----------

export const createAddress = async (settings: UkrposhtaSettings, address: { postcode: string; city?: string; region?: string; street?: string; houseNumber?: string; apartmentNumber?: string }) => {
	if (!/^\d{5}$/.test(address.postcode)) throw new AdminError('Індекс Укрпошти — 5 цифр');
	const result = await request<{ id: number }>(settings, 'POST', '/addresses', { body: address, withToken: false });
	if (!result?.id) throw new AdminError('Укрпошта не повернула id адреси');
	return result.id;
};

/** Телефон у форматі Укрпошти: 0XXXXXXXXX */
export const upPhone = (phone: string) => {
	const digits = phone.replace(/\D/g, '');
	if (/^380\d{9}$/.test(digits)) return digits.slice(2);
	if (/^0\d{9}$/.test(digits)) return digits;
	throw new AdminError('Невірний номер телефону');
};

export type UpClientType = 'INDIVIDUAL' | 'PRIVATE_ENTREPRENEUR' | 'COMPANY';

export interface UpClientInput {
	type: UpClientType;
	firstName?: string;
	lastName?: string;
	middleName?: string;
	name?: string; // для COMPANY
	edrpou?: string; // для COMPANY
	tin?: string; // для PRIVATE_ENTREPRENEUR
	phone: string;
	addressId: number;
}

export const createClient = async (settings: UkrposhtaSettings, input: UpClientInput) => {
	const body: Record<string, unknown> = { type: input.type, addressId: input.addressId, phoneNumber: upPhone(input.phone) };
	if (input.type === 'COMPANY') Object.assign(body, { name: input.name, edrpou: input.edrpou });
	else Object.assign(body, { firstName: input.firstName, lastName: input.lastName, ...(input.middleName ? { middleName: input.middleName } : {}) });
	if (input.type === 'PRIVATE_ENTREPRENEUR') body.tin = input.tin;
	const result = await request<{ uuid: string; name?: string }>(settings, 'POST', '/clients', { body });
	if (!result?.uuid) throw new AdminError('Укрпошта не повернула uuid клієнта');
	return { uuid: result.uuid, name: result.name ?? [input.lastName, input.firstName].filter(Boolean).join(' ') };
};

export const getClient = async (settings: UkrposhtaSettings, uuid: string) => {
	const result = await request<{ uuid: string; name?: string; firstName?: string; lastName?: string }>(settings, 'GET', `/clients/${encodeURIComponent(uuid)}`);
	return { uuid: result.uuid, name: result.name || [result.lastName, result.firstName].filter(Boolean).join(' ') };
};

// ---------- відправлення ----------

export interface UpShipmentParams {
	payer: Payer;
	weight: number; // г
	length: number; // см
	width: number;
	height: number;
	declaredPrice: number;
	description: string;
}

export const createShipment = async (
	settings: UkrposhtaSettings,
	recipient: { firstName: string; lastName: string; middleName: string; phone: string; postcode: string; city: string },
	params: UpShipmentParams
) => {
	if (!settings.senderUuid) throw new AdminError('Вкажіть або створіть відправника в Налаштуваннях → Поштові сервіси → Укрпошта');
	// Доставка у відділення: адреса отримувача — лише індекс потрібного відділення
	const addressId = await createAddress(settings, { postcode: recipient.postcode, city: recipient.city.slice(0, 45) });
	const client = await createClient(settings, {
		type: 'INDIVIDUAL',
		firstName: recipient.firstName,
		lastName: recipient.lastName,
		middleName: recipient.middleName,
		phone: recipient.phone,
		addressId,
	});
	const result = await request<{ uuid: string; barcode: string; deliveryPrice?: number }>(settings, 'POST', '/shipments', {
		body: {
			sender: { uuid: settings.senderUuid },
			recipient: { uuid: client.uuid },
			deliveryType: 'W2W',
			type: settings.shipmentType,
			paidByRecipient: params.payer === 'Recipient',
			description: params.description,
			parcels: [
				{
					weight: Math.round(params.weight),
					length: Math.round(params.length),
					width: Math.round(params.width),
					height: Math.round(params.height),
					declaredPrice: Math.max(0, Math.round(params.declaredPrice)),
				},
			],
		},
	});
	if (!result?.barcode) throw new AdminError('Укрпошта не повернула номер відправлення');
	return { number: result.barcode, ref: result.uuid, cost: typeof result.deliveryPrice === 'number' ? result.deliveryPrice : null };
};

export const deleteShipment = async (settings: UkrposhtaSettings, uuid: string) => {
	await request(settings, 'DELETE', `/shipments/${encodeURIComponent(uuid)}`);
};

/** Поточний стан відправлення: CREATED, REGISTERED, DELIVERING, IN_DEPARTMENT, DELIVERED… */
export const getShipmentLifecycle = async (settings: UkrposhtaSettings, uuid: string) => {
	const result = await request<{ status?: string }>(settings, 'GET', `/shipments/${encodeURIComponent(uuid)}/lifecycle`);
	return result?.status ?? '';
};

/** Адресний ярлик 100×100 мм (PDF) */
export const fetchSticker = (settings: UkrposhtaSettings, uuid: string) =>
	request<Buffer>(settings, 'GET', `/shipments/${encodeURIComponent(uuid)}/sticker`, { forms: true, binary: true });
