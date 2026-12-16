// Оплата замовлень: платіжні сервіси, реквізити, чеки (Checkbox)

export type OnlineProvider = 'liqpay' | 'wayforpay' | 'monobank' | 'rozetkapay';
export type PaymentMethod = OnlineProvider | 'transfer' | 'cod';
/** unpaid — не оплачено; pending — очікує оплати; failed — оплата не пройшла; paid — оплачено; refunded — повернено */
export type PaymentStatus = 'unpaid' | 'pending' | 'failed' | 'paid' | 'refunded';

export interface LiqPaySettings {
	enabled: boolean;
	publicKey: string;
	privateKey: string; // в адмінку не віддається
	hash: 'sha3-256' | 'sha1'; // алгоритм підпису
}

export interface WayForPaySettings {
	enabled: boolean;
	merchantAccount: string;
	secretKey: string; // в адмінку не віддається
	domain: string; // merchantDomainName; порожньо — домен сайту
}

export interface MonobankSettings {
	enabled: boolean;
	token: string; // X-Token, в адмінку не віддається
}

export interface RozetkaPaySettings {
	enabled: boolean;
	sandbox: boolean; // тестовий сервер api-epdev.rozetkapay.com
	login: string;
	password: string; // в адмінку не віддається
}

export interface TransferSettings {
	enabled: boolean; // переказ за реквізитами з «Загальних» налаштувань
}

export interface CodSettings {
	enabled: boolean; // оплата при отриманні (накладений платіж)
}

export interface CheckboxSettings {
	enabled: boolean;
	licenseKey: string; // ключ ліцензії каси (X-License-Key), в адмінку не віддається
	pinCode: string; // PIN-код касира, в адмінку не віддається
	autoReceipts: boolean; // видавати чек автоматично після успішної онлайн-оплати
	sendEmail: boolean; // надсилати чек покупцю на email (якщо вказано)
	transferLabel: string; // назва форми оплати в чеку для переказу за реквізитами
}

export interface PaymentSettings {
	liqpay: LiqPaySettings;
	wayforpay: WayForPaySettings;
	monobank: MonobankSettings;
	rozetkapay: RozetkaPaySettings;
	transfer: TransferSettings;
	cod: CodSettings;
	checkbox: CheckboxSettings;
}

export type PaymentSection = keyof PaymentSettings;

/** Налаштування для адмінки: замість секретів — ознака «збережено» й останні 4 символи */
export type SecretFlags = { saved: Record<string, boolean>; hints: Record<string, string> };
export type PaymentSettingsView = {
	[K in PaymentSection]: Record<string, unknown> & SecretFlags;
};

/** Спосіб оплати для покупця на сторінці оформлення */
export interface PublicPaymentOption {
	method: PaymentMethod;
	title: string;
	hint: string;
	online: boolean;
}

export interface OrderReceipt {
	id: string;
	status: 'CREATING' | 'CREATED' | 'DONE' | 'ERROR';
	fiscalCode: string;
	taxUrl: string;
	error: string;
	createdAt: string;
	createdBy: string;
}

export interface OrderPayment {
	method: PaymentMethod | 'other';
	methodName: string; // назва способу (для старих замовлень — як в OpenCart)
	status: PaymentStatus;
	providerStatus: string; // статус у платіжному сервісі, як є
	amount: number;
	paidAt: string | null;
	details: PaymentDetails;
	autoReceipt: boolean; // замовлення створене, коли автоматичні чеки були увімкнені
	receipt: OrderReceipt | null;
	receiptsEnabled: boolean; // Checkbox налаштовано
}

export interface PaymentDetails {
	cardMask?: string;
	paymentSystem?: string; // VISA, MasterCard…
	wallet?: string; // Google Pay / Apple Pay / Privat24…
	rrn?: string;
	authCode?: string;
	transactionId?: string; // id платежу в сервісі
}

/** Що бачить покупець за посиланням з токеном */
export interface PublicPaymentState {
	orderId: number;
	method: PaymentMethod | 'other';
	methodName: string;
	status: PaymentStatus;
	total: number;
	online: boolean;
}
