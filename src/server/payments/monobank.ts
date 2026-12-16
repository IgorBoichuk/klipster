/**
 * plata by mono (https://monobank.ua/api-docs/acquiring): рахунок invoice/create → pageUrl,
 * вебхук з підписом ECDSA (заголовок X-Sign) над сирим тілом, статус invoice/status.
 * Публічний ключ для перевірки — /api/merchant/pubkey, кешуємо; якщо підпис не зійшовся — беремо ключ заново.
 */
import { createVerify } from 'crypto';
import { asRecord, asString, header, PaymentError, request, type Provider, type ProviderUpdate } from './provider';
import type { PaymentDetails, PaymentStatus } from '@/types/payments';

const API = 'https://api.monobank.ua';

const statusOf = (status: string): PaymentStatus => {
	if (status === 'success') return 'paid';
	if (status === 'reversed') return 'refunded';
	if (status === 'failure' || status === 'expired') return 'failed';
	return 'pending'; // created, processing, hold
};

const WALLETS: Record<string, string> = { apple: 'Apple Pay', google: 'Google Pay', monobank: 'monobank', wallet: 'Гаманець', pan: '', direct: '' };

const toUpdate = (payload: Record<string, unknown>): ProviderUpdate => {
	const info = asRecord(payload.paymentInfo);
	const status = asString(payload.status);
	const method = asString(info.paymentMethod);
	const details: PaymentDetails = {
		cardMask: asString(info.maskedPan) || undefined,
		paymentSystem: asString(info.paymentSystem).toUpperCase() || undefined,
		wallet: WALLETS[method] ?? (method || undefined),
		rrn: asString(info.rrn) || undefined,
		authCode: asString(info.approvalCode) || undefined,
		transactionId: asString(info.tranId) || asString(payload.invoiceId) || undefined,
	};
	return {
		reference: asString(payload.reference),
		invoiceId: asString(payload.invoiceId),
		status: statusOf(status),
		providerStatus: status + (asString(payload.failureReason) ? `: ${asString(payload.failureReason)}` : ''),
		amount: payload.amount === undefined ? undefined : Number(payload.amount) / 100,
		details,
	};
};

const call = async (token: string, path: string, init: RequestInit = {}) => {
	const result = await request('monobank', `${API}${path}`, {
		...init,
		headers: { 'X-Token': token, 'Content-Type': 'application/json', ...init.headers },
	});
	const payload = asRecord(result.json);
	if (result.status >= 400) {
		throw new PaymentError(
			`monobank: ${asString(payload.errText) || asString(payload.errCode) || `помилка ${result.status}`}`,
			result.status === 404 ? 404 : 502
		);
	}
	return payload;
};

let publicKey: { token: string; key: string } | null = null;
const getPublicKey = async (token: string, fresh = false) => {
	if (!fresh && publicKey?.token === token) return publicKey.key;
	const payload = await call(token, '/api/merchant/pubkey');
	publicKey = { token, key: asString(payload.key) };
	return publicKey.key;
};

const verify = (raw: Buffer, signature: string, key: string) => {
	try {
		const verifier = createVerify('SHA256');
		verifier.write(raw);
		verifier.end();
		return verifier.verify(Buffer.from(key, 'base64'), Buffer.from(signature, 'base64'));
	} catch {
		return false;
	}
};

export const monobank: Provider = {
	async create(settings, req) {
		const payload = await call(settings.monobank.token, '/api/merchant/invoice/create', {
			method: 'POST',
			body: JSON.stringify({
				amount: Math.round(req.amount * 100),
				ccy: 980,
				merchantPaymInfo: { reference: req.reference, destination: req.description.slice(0, 280) },
				redirectUrl: req.resultUrl,
				webHookUrl: req.callbackUrl,
				validity: 86400,
				paymentType: 'debit',
			}),
		});
		const url = asString(payload.pageUrl);
		if (!url) throw new PaymentError('monobank не повернув посилання на оплату', 502);
		return { url, invoiceId: asString(payload.invoiceId) };
	},

	async callback(settings, raw, headers) {
		const signature = header(headers, 'x-sign');
		if (!signature) throw new PaymentError('monobank: немає підпису', 400);
		const token = settings.monobank.token;
		if (!verify(raw, signature, await getPublicKey(token)) && !verify(raw, signature, await getPublicKey(token, true))) {
			throw new PaymentError('monobank: невірний підпис', 403);
		}
		return { update: toUpdate(asRecord(JSON.parse(raw.toString('utf8')))) };
	},

	async status(settings, payment) {
		if (!payment.invoiceId) return null;
		try {
			return toUpdate(await call(settings.monobank.token, `/api/merchant/invoice/status?invoiceId=${encodeURIComponent(payment.invoiceId)}`));
		} catch (error) {
			if (error instanceof PaymentError && error.status === 404) return null;
			throw error;
		}
	},
};
