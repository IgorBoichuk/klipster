/**
 * RozetkaPay (https://docs.rozetkapay.com/): платіж payments/v1/new у режимі hosted → action.value (сторінка оплати),
 * callback з підписом X-ROZETKAPAY-SIGNATURE-256 = base64url(HMAC-SHA256(пароль, base64url(сире тіло))),
 * інформація про платіж payments/v1/info. Доступ — Basic (логін і пароль магазину).
 */
import { createHmac } from 'crypto';
import { asRecord, asString, header, PaymentError, request, sameSignature, type Provider, type ProviderUpdate } from './provider';
import type { PaymentDetails, PaymentSettings, PaymentStatus } from '@/types/payments';

const baseUrl = (settings: PaymentSettings) => (settings.rozetkapay.sandbox ? 'https://api-epdev.rozetkapay.com' : 'https://api.rozetkapay.com');

const base64url = (data: Buffer | string) => Buffer.from(data).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');

const statusOf = (status: string): PaymentStatus => {
	if (status === 'success') return 'paid';
	if (status === 'failure') return 'failed';
	return 'pending'; // init, pending
};

const WALLETS: Record<string, string> = { apple_pay: 'Apple Pay', google_pay: 'Google Pay', wallet: 'Гаманець', cc: '', cc_token: '' };

const toUpdate = (payload: Record<string, unknown>): ProviderUpdate => {
	const details = asRecord(payload.details);
	const method = asRecord(payload.payment_method);
	const type = asString(method.type);
	const card = asRecord(method[type] ?? method.cc_token ?? method.cc);
	// Статус — у details (за описом callback), у прикладах інколи на верхньому рівні
	const status = asString(details.status) || asString(payload.status);
	const info: PaymentDetails = {
		cardMask: asString(card.mask) || undefined,
		paymentSystem: asString(card.payment_system) || undefined,
		wallet: WALLETS[type] ?? (type || undefined),
		rrn: asString(details.rrn) || undefined,
		authCode: asString(details.auth_code) || undefined,
		transactionId: asString(details.payment_id) || asString(payload.id) || undefined,
	};
	return {
		reference: asString(payload.external_id),
		invoiceId: asString(payload.id) || undefined,
		status: statusOf(status),
		providerStatus: [status, asString(details.status_code)].filter(Boolean).join(': '),
		amount: details.amount === undefined ? undefined : Number(details.amount),
		details: info,
	};
};

const call = async (settings: PaymentSettings, path: string, init: RequestInit = {}) => {
	const { login, password } = settings.rozetkapay;
	const result = await request('RozetkaPay', `${baseUrl(settings)}${path}`, {
		...init,
		headers: {
			Authorization: `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`,
			'Content-Type': 'application/json',
			...init.headers,
		},
	});
	const payload = asRecord(result.json);
	if (result.status >= 400) {
		throw new PaymentError(
			`RozetkaPay: ${asString(payload.message) || asString(payload.code) || `помилка ${result.status}`}`,
			result.status === 404 ? 404 : 502
		);
	}
	return payload;
};

export const rozetkapay: Provider = {
	async create(settings, req) {
		const payload = await call(settings, '/api/payments/v1/new', {
			method: 'POST',
			body: JSON.stringify({
				amount: req.amount,
				currency: 'UAH',
				external_id: req.reference,
				mode: 'hosted',
				confirm: true,
				description: req.description.slice(0, 255),
				callback_url: req.callbackUrl,
				result_url: req.resultUrl,
				customer: { email: req.email || undefined, phone: req.phone || undefined },
			}),
		});
		const url = asString(asRecord(payload.action).value);
		if (!url)
			throw new PaymentError(`RozetkaPay не повернув сторінку оплати${asString(payload.message) ? `: ${asString(payload.message)}` : ''}`, 502);
		return { url, invoiceId: asString(payload.id) };
	},

	async callback(settings, raw, headers) {
		const signature = header(headers, 'x-rozetkapay-signature-256');
		if (!signature) throw new PaymentError('RozetkaPay: немає підпису', 400);
		const expected = base64url(createHmac('sha256', settings.rozetkapay.password).update(base64url(raw)).digest());
		// Документація лишає «=» у base64url; порівнюємо і з ними, і без них
		if (!sameSignature(expected, signature) && !sameSignature(expected.replace(/=+$/, ''), signature.replace(/=+$/, ''))) {
			throw new PaymentError('RozetkaPay: невірний підпис', 403);
		}
		return { update: toUpdate(asRecord(JSON.parse(raw.toString('utf8')))) };
	},

	async status(settings, payment) {
		try {
			const payload = await call(settings, `/api/payments/v1/info?external_id=${encodeURIComponent(payment.reference)}`);
			return toUpdate({ external_id: payment.reference, ...payload });
		} catch (error) {
			if (error instanceof PaymentError && error.status === 404) return null;
			throw error;
		}
	},
};
