/**
 * Налаштування поштових служб (app_setting, ключ «shipping»).
 * API-ключі та токени зберігаються в базі й ніколи не віддаються в браузер — лише останні 4 символи.
 */
import prisma from '../../../prisma/lib/prisma';
import { cached, invalidateCache } from '../cache';
import { ensureSiteTables } from '../schema';
import { AdminError } from '../adminAuth';
import { bool, str } from '../admin/common';
import type { NovaPoshtaSettings, NpSyncStatus, ShippingSettings, ShippingSettingsView, UkrposhtaSettings } from '@/types/shipping';
import { A } from '@/server/tables';

const KEY = 'shipping';

export const DEFAULT_SHIPPING: ShippingSettings = {
	novaposhta: {
		enabled: true,
		apiKey: '',
		senderRef: '',
		senderName: '',
		contactRef: '',
		contactName: '',
		senderPhone: '',
		senderCityRef: '',
		senderCityName: '',
		senderWarehouseRef: '',
		senderWarehouseName: '',
		payer: 'Recipient',
		paymentMethod: 'Cash',
		cargoType: 'Parcel',
		weight: 0.5,
		length: 20,
		width: 15,
		height: 10,
		description: 'Автозапчастини',
		autoSync: true,
	},
	ukrposhta: {
		enabled: true,
		sandbox: false,
		bearer: '',
		token: '',
		senderUuid: '',
		senderName: '',
		shipmentType: 'STANDARD',
		payer: 'Recipient',
		weight: 500,
		length: 20,
		width: 15,
		height: 10,
		description: 'Автозапчастини',
	},
};

/** Лише відомі ключі потрібного типу */
const merge = <T extends object>(defaults: T, saved: unknown): T => {
	const result = { ...defaults };
	if (!saved || typeof saved !== 'object') return result;
	for (const key of Object.keys(defaults) as Array<keyof T>) {
		const value = (saved as Record<string, unknown>)[key as string];
		if (value !== undefined && typeof value === typeof defaults[key]) result[key] = value as T[keyof T];
	}
	return result;
};

export const getShippingSettings = cached('site', async (): Promise<ShippingSettings> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${A.setting} WHERE name = ${KEY}`;
	let saved: Partial<ShippingSettings> = {};
	try {
		saved = rows[0] ? JSON.parse(rows[0].value) : {};
	} catch {
		console.error('app_setting.shipping is not valid JSON — using defaults');
	}
	return {
		novaposhta: merge(DEFAULT_SHIPPING.novaposhta, saved.novaposhta),
		ukrposhta: merge(DEFAULT_SHIPPING.ukrposhta, saved.ukrposhta),
	};
});

const store = async (settings: ShippingSettings) => {
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT INTO ${A.setting} (name, value) VALUES (${KEY}, ${JSON.stringify(settings)})
		ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	invalidateCache('site');
};

/** Які служби показувати покупцям */
export const getPublicShipping = async () => {
	const settings = await getShippingSettings();
	const novaposhta = settings.novaposhta.enabled;
	const ukrposhta = settings.ukrposhta.enabled;
	// Хоча б одна служба має бути доступна
	return { novaposhta: novaposhta || !ukrposhta, ukrposhta };
};

const hint = (secret: string) => (secret ? `••••${secret.slice(-4)}` : '');

export const toView = (settings: ShippingSettings, sync: NpSyncStatus): ShippingSettingsView => {
	const { apiKey, ...novaposhta } = settings.novaposhta;
	const { bearer, token, ...ukrposhta } = settings.ukrposhta;
	return {
		novaposhta: { ...novaposhta, hasApiKey: Boolean(apiKey), apiKeyHint: hint(apiKey) },
		ukrposhta: { ...ukrposhta, hasBearer: Boolean(bearer), hasToken: Boolean(token), bearerHint: hint(bearer), tokenHint: hint(token) },
		sync,
	};
};

// ---------- перевірка форми ----------

const number = (value: unknown, field: string, min: number, max: number) => {
	const parsed = Number(String(value ?? '').replace(',', '.'));
	if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new AdminError(`Невірне значення «${field}» (від ${min} до ${max})`);
	return Math.round(parsed * 1000) / 1000;
};
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback);
const ref = (value: unknown, field: string) => {
	const text = str(value, 36, field);
	if (text && !/^[0-9a-f-]{36}$/i.test(text)) throw new AdminError(`Невірне значення «${field}»`);
	return text;
};
/** Новий секрет — якщо введено; «clear» — стерти; інакше лишається збережений */
const secret = (value: unknown, clear: unknown, current: string, field: string) => {
	if (bool(clear)) return '';
	const text = str(value, 200, field).replace(/\s+/g, '');
	if (text && !/^[\w-]+$/.test(text)) throw new AdminError(`Невірне значення «${field}»`);
	return text || current;
};

const parseNovaPoshta = (body: Record<string, unknown>, current: NovaPoshtaSettings): NovaPoshtaSettings => ({
	enabled: bool(body.enabled),
	apiKey: secret(body.apiKey, body.clearApiKey, current.apiKey, 'API-ключ'),
	senderRef: ref(body.senderRef, 'Відправник'),
	senderName: str(body.senderName, 255, 'Відправник'),
	contactRef: ref(body.contactRef, 'Контактна особа'),
	contactName: str(body.contactName, 255, 'Контактна особа'),
	senderPhone: str(body.senderPhone, 20, 'Телефон відправника'),
	senderCityRef: ref(body.senderCityRef, 'Місто відправлення'),
	senderCityName: str(body.senderCityName, 150, 'Місто відправлення'),
	senderWarehouseRef: ref(body.senderWarehouseRef, 'Відділення відправлення'),
	senderWarehouseName: str(body.senderWarehouseName, 255, 'Відділення відправлення'),
	payer: oneOf(body.payer, ['Recipient', 'Sender'] as const, 'Recipient'),
	paymentMethod: oneOf(body.paymentMethod, ['Cash', 'NonCash'] as const, 'Cash'),
	cargoType: oneOf(body.cargoType, ['Parcel', 'Cargo'] as const, 'Parcel'),
	weight: number(body.weight, 'Вага', 0.1, 1000),
	length: number(body.length, 'Довжина', 1, 300),
	width: number(body.width, 'Ширина', 1, 300),
	height: number(body.height, 'Висота', 1, 300),
	description: str(body.description, 100, 'Опис вантажу', true),
	autoSync: bool(body.autoSync),
});

const parseUkrposhta = (body: Record<string, unknown>, current: UkrposhtaSettings): UkrposhtaSettings => ({
	enabled: bool(body.enabled),
	sandbox: bool(body.sandbox),
	bearer: secret(body.bearer, body.clearBearer, current.bearer, 'Bearer'),
	token: secret(body.token, body.clearToken, current.token, 'Counterparty token'),
	senderUuid: ref(body.senderUuid, 'UUID відправника'),
	senderName: str(body.senderName, 255, 'Відправник'),
	shipmentType: oneOf(body.shipmentType, ['STANDARD', 'EXPRESS'] as const, 'STANDARD'),
	payer: oneOf(body.payer, ['Recipient', 'Sender'] as const, 'Recipient'),
	weight: number(body.weight, 'Вага', 10, 30000),
	length: number(body.length, 'Довжина', 1, 120),
	width: number(body.width, 'Ширина', 1, 70),
	height: number(body.height, 'Висота', 1, 70),
	description: str(body.description, 100, 'Опис вкладення', true),
});

/** Зберігає налаштування однієї служби; решта лишається як є */
export const saveCarrierSettings = async (carrier: 'novaposhta' | 'ukrposhta', body: Record<string, unknown>) => {
	const current = await getShippingSettings();
	const next: ShippingSettings =
		carrier === 'novaposhta'
			? { ...current, novaposhta: parseNovaPoshta(body, current.novaposhta) }
			: { ...current, ukrposhta: parseUkrposhta(body, current.ukrposhta) };
	if (!next.novaposhta.enabled && !next.ukrposhta.enabled) throw new AdminError('Хоча б одна поштова служба має бути увімкнена для покупців');
	await store(next);
	return next;
};

/** Часткове оновлення (напр., дані відправника, отримані з API) */
export const patchCarrierSettings = async <C extends 'novaposhta' | 'ukrposhta'>(carrier: C, patch: Partial<ShippingSettings[C]>) => {
	const current = await getShippingSettings();
	const next = { ...current, [carrier]: { ...current[carrier], ...patch } };
	await store(next);
	return next;
};
