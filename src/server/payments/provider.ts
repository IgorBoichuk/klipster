/** Спільне для платіжних сервісів: що передаємо, що отримуємо, запити з тайм-аутом */
import { timingSafeEqual } from 'crypto';
import type { IncomingHttpHeaders } from 'http';
import { AdminError } from '../adminAuth';
import type { PaymentDetails, PaymentSettings, PaymentStatus } from '@/types/payments';

export interface PaymentRequest {
	orderId: number;
	reference: string; // номер платежу в сервісі: «123» або «123-2» для повторної спроби
	amount: number; // грн
	description: string;
	items: Array<{ name: string; quantity: number; price: number }>;
	resultUrl: string; // куди повернути покупця
	callbackUrl: string; // куди сервіс надсилає статус
	email: string;
	phone: string;
}

export interface PaymentStart {
	url: string; // сторінка оплати сервісу
	invoiceId: string; // id платежу в сервісі, якщо видається одразу
}

export interface ProviderUpdate {
	reference: string;
	invoiceId?: string;
	status: PaymentStatus;
	providerStatus: string;
	amount?: number;
	details: PaymentDetails;
}

export interface CallbackResult {
	update: ProviderUpdate | null;
	/** Відповідь, яку чекає сервіс (WayForPay — підписане «accept») */
	response?: unknown;
}

export interface Provider {
	create(settings: PaymentSettings, request: PaymentRequest): Promise<PaymentStart>;
	/** Перевіряє підпис; кидає помилку, якщо запит підроблений */
	callback(settings: PaymentSettings, raw: Buffer, headers: IncomingHttpHeaders): Promise<CallbackResult>;
	status(settings: PaymentSettings, payment: { reference: string; invoiceId: string }): Promise<ProviderUpdate | null>;
}

export class PaymentError extends AdminError {}

const TIMEOUT = 20_000;

/** Запит до сервісу; помилки — зрозумілим текстом */
export const request = async (service: string, url: string, init: RequestInit): Promise<{ status: number; text: string; json: unknown }> => {
	let response: Response;
	try {
		response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT), cache: 'no-store' });
	} catch (error) {
		console.error(`${service} request failed:`, error);
		throw new PaymentError(`${service} не відповідає. Спробуйте пізніше.`, 502);
	}
	const text = await response.text();
	let json: unknown = null;
	try {
		json = text ? JSON.parse(text) : null;
	} catch {
		json = null;
	}
	return { status: response.status, text, json };
};

export const header = (headers: IncomingHttpHeaders, name: string) => {
	const value = headers[name.toLowerCase()];
	return (Array.isArray(value) ? value[0] : value) ?? '';
};

/** Порівняння підписів без витоку часу */
export const sameSignature = (a: string, b: string) => {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
};

export const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});
export const asString = (value: unknown) => (value === undefined || value === null ? '' : String(value));
