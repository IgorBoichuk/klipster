/**
 * Налаштування оплати й чеків (app_setting, ключ «payments»).
 * Ключі й паролі зберігаються в базі й ніколи не віддаються в браузер — лише останні 4 символи.
 */
import prisma from '../../../prisma/lib/prisma';
import { cached, invalidateCache } from '../cache';
import { ensureSiteTables } from '../schema';
import { AdminError } from '../adminAuth';
import { bool, str } from '../admin/common';
import { ONLINE_PROVIDERS, PAYMENT_METHOD_NAMES } from '@/shared/paymentLabels';
import type { PaymentSection, PaymentSettings, PaymentSettingsView, PublicPaymentOption } from '@/types/payments';
import { A } from '@/server/tables';

const KEY = 'payments';

/** Назви форми оплати в чеку для переказу (з довідника Checkbox) */
export const TRANSFER_LABELS = ['З поточного рахунку', 'Інтернет банкінг', 'Переказ через ПТКС банку'] as const;

export const DEFAULT_PAYMENTS: PaymentSettings = {
	liqpay: { enabled: false, publicKey: '', privateKey: '', hash: 'sha3-256' },
	wayforpay: { enabled: false, merchantAccount: '', secretKey: '', domain: '' },
	monobank: { enabled: false, token: '' },
	rozetkapay: { enabled: false, sandbox: false, login: '', password: '' },
	transfer: { enabled: true },
	cod: { enabled: false },
	checkbox: { enabled: false, licenseKey: '', pinCode: '', autoReceipts: false, sendEmail: true, transferLabel: TRANSFER_LABELS[0] },
};

/** Поля, які не віддаються в адмінку */
const SECRETS: { [K in PaymentSection]: Array<keyof PaymentSettings[K]> } = {
	liqpay: ['privateKey'],
	wayforpay: ['secretKey'],
	monobank: ['token'],
	rozetkapay: ['password'],
	transfer: [],
	cod: [],
	checkbox: ['licenseKey', 'pinCode'],
};

export const PAYMENT_SECTIONS = Object.keys(DEFAULT_PAYMENTS) as PaymentSection[];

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

export const getPaymentSettings = cached('site', async (): Promise<PaymentSettings> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${A.setting} WHERE name = ${KEY}`;
	let saved: Partial<PaymentSettings> = {};
	try {
		saved = rows[0] ? JSON.parse(rows[0].value) : {};
	} catch {
		console.error('app_setting.payments is not valid JSON — using defaults');
	}
	const result = {} as PaymentSettings;
	for (const section of PAYMENT_SECTIONS) (result as unknown as Record<string, unknown>)[section] = merge(DEFAULT_PAYMENTS[section], saved[section]);
	return result;
});

const store = async (settings: PaymentSettings) => {
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT INTO ${A.setting} (name, value) VALUES (${KEY}, ${JSON.stringify(settings)})
		ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	invalidateCache('site');
};

const hint = (secret: string) => (secret ? `••••${secret.slice(-4)}` : '');

export const toView = (settings: PaymentSettings): PaymentSettingsView => {
	const view = {} as PaymentSettingsView;
	for (const section of PAYMENT_SECTIONS) {
		const values: Record<string, unknown> = { ...settings[section] };
		const saved: Record<string, boolean> = {};
		const hints: Record<string, string> = {};
		for (const key of SECRETS[section] as string[]) {
			const secret = String(values[key] ?? '');
			saved[key] = Boolean(secret);
			hints[key] = hint(secret);
			delete values[key];
		}
		view[section] = { ...values, saved, hints };
	}
	return view;
};

/** Чи заповнено все потрібне для роботи сервісу */
export const isConfigured = (settings: PaymentSettings, section: PaymentSection): boolean => {
	switch (section) {
		case 'liqpay':
			return Boolean(settings.liqpay.publicKey && settings.liqpay.privateKey);
		case 'wayforpay':
			return Boolean(settings.wayforpay.merchantAccount && settings.wayforpay.secretKey);
		case 'monobank':
			return Boolean(settings.monobank.token);
		case 'rozetkapay':
			return Boolean(settings.rozetkapay.login && settings.rozetkapay.password);
		case 'checkbox':
			return Boolean(settings.checkbox.licenseKey && settings.checkbox.pinCode);
		default:
			return true;
	}
};

const ONLINE_HINTS: Record<(typeof ONLINE_PROVIDERS)[number], string> = {
	liqpay: 'Картка Visa / Mastercard, Google Pay, Apple Pay, Privat24',
	wayforpay: 'Картка Visa / Mastercard, Google Pay, Apple Pay',
	monobank: 'Картка Visa / Mastercard, Google Pay, Apple Pay',
	rozetkapay: 'Картка Visa / Mastercard, Google Pay, Apple Pay',
};

/** Способи оплати для покупця. Хоча б один є завжди: якщо все вимкнено — переказ за реквізитами */
export const getPublicPayments = async (): Promise<PublicPaymentOption[]> => {
	const settings = await getPaymentSettings();
	const options: PublicPaymentOption[] = [];
	for (const provider of ONLINE_PROVIDERS) {
		if (settings[provider].enabled && isConfigured(settings, provider)) {
			options.push({ method: provider, title: `Оплата онлайн — ${PAYMENT_METHOD_NAMES[provider]}`, hint: ONLINE_HINTS[provider], online: true });
		}
	}
	if (settings.transfer.enabled || !options.length) {
		options.push({
			method: 'transfer',
			title: 'Переказ на рахунок ФОП',
			hint: 'Реквізити й номер замовлення для призначення платежу покажемо після оформлення. Відправляємо після повної оплати.',
			online: false,
		});
	}
	if (settings.cod.enabled) {
		options.push({
			method: 'cod',
			title: 'Оплата при отриманні',
			hint: 'Накладений платіж у відділенні під час отримання; перевізник бере комісію за переказ',
			online: false,
		});
	}
	return options;
};

// ---------- перевірка форми ----------

const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback);

/** Новий секрет — якщо введено; clear — стерти; інакше лишається збережений */
const secret = (body: Record<string, unknown>, key: string, current: string, field: string) => {
	if (bool(body[`clear_${key}`])) return '';
	const text = str(body[key], 500, field).trim();
	if (text && /\s/.test(text)) throw new AdminError(`«${field}» не може містити пробілів`);
	return text || current;
};

const ascii = (value: unknown, max: number, field: string) => {
	const text = str(value, max, field);
	if (text && !/^[\x21-\x7e]+$/.test(text)) throw new AdminError(`Невірне значення «${field}»`);
	return text;
};

const parsers: { [K in PaymentSection]: (body: Record<string, unknown>, current: PaymentSettings[K]) => PaymentSettings[K] } = {
	liqpay: (body, current) => ({
		enabled: bool(body.enabled),
		publicKey: ascii(body.publicKey, 100, 'Публічний ключ'),
		privateKey: secret(body, 'privateKey', current.privateKey, 'Приватний ключ'),
		hash: oneOf(body.hash, ['sha3-256', 'sha1'] as const, 'sha3-256'),
	}),
	wayforpay: (body, current) => {
		const domain = str(body.domain, 255, 'Домен магазину')
			.replace(/^https?:\/\//i, '')
			.replace(/\/.*$/, '')
			.toLowerCase();
		if (domain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw new AdminError('Невірний домен магазину');
		return {
			enabled: bool(body.enabled),
			merchantAccount: ascii(body.merchantAccount, 100, 'Merchant login'),
			secretKey: secret(body, 'secretKey', current.secretKey, 'Merchant secret key'),
			domain,
		};
	},
	monobank: (body, current) => ({ enabled: bool(body.enabled), token: secret(body, 'token', current.token, 'Токен') }),
	rozetkapay: (body, current) => ({
		enabled: bool(body.enabled),
		sandbox: bool(body.sandbox),
		login: ascii(body.login, 100, 'Логін'),
		password: secret(body, 'password', current.password, 'Пароль'),
	}),
	transfer: body => ({ enabled: bool(body.enabled) }),
	cod: body => ({ enabled: bool(body.enabled) }),
	checkbox: (body, current) => {
		const pinCode = secret(body, 'pinCode', current.pinCode, 'PIN-код касира');
		if (pinCode && !/^\d{4,10}$/.test(pinCode)) throw new AdminError('PIN-код касира — лише цифри');
		return {
			enabled: bool(body.enabled),
			licenseKey: secret(body, 'licenseKey', current.licenseKey, 'Ключ ліцензії каси'),
			pinCode,
			autoReceipts: bool(body.autoReceipts),
			sendEmail: bool(body.sendEmail),
			transferLabel: oneOf(body.transferLabel, TRANSFER_LABELS, TRANSFER_LABELS[0]),
		};
	},
};

const SECTION_TITLES: Record<PaymentSection, string> = {
	...PAYMENT_METHOD_NAMES,
	checkbox: 'Checkbox',
};

/** Зберігає налаштування одного розділу; решта лишається як є */
export const savePaymentSection = async (section: PaymentSection, body: Record<string, unknown>) => {
	const current = await getPaymentSettings();
	const parsed = (parsers[section] as (body: Record<string, unknown>, current: unknown) => PaymentSettings[PaymentSection])(body, current[section]);
	const next = { ...current, [section]: parsed } as PaymentSettings;
	if ((next[section] as { enabled: boolean }).enabled && !isConfigured(next, section)) {
		throw new AdminError(`Щоб увімкнути ${SECTION_TITLES[section]}, заповніть ключі доступу`);
	}
	await store(next);
	return next;
};
