/**
 * LiqPay: сторінка оплати Checkout (https://www.liqpay.ua/uk/doc/api/internet_acquiring/checkout),
 * callback на server_url і запит статусу (action=status).
 * data — base64 від JSON, signature — base64(hash(private_key + data + private_key)).
 * У документації формула з SHA3-256, а приклади коду — з SHA1, тому алгоритм обирається в налаштуваннях,
 * а підпис callback перевіряється за довжиною: 44 символи — SHA3-256, 28 — SHA1.
 */
import { createHash } from 'crypto';
import { asRecord, asString, PaymentError, request, sameSignature, type Provider, type ProviderUpdate } from './provider';
import type { LiqPaySettings, PaymentDetails, PaymentStatus } from '@/types/payments';

const CHECKOUT_URL = 'https://www.liqpay.ua/api/3/checkout';
const API_URL = 'https://www.liqpay.ua/api/request';
const VERSION = 7;

const sign = (privateKey: string, data: string, hash: LiqPaySettings['hash']) =>
	createHash(hash)
		.update(privateKey + data + privateKey)
		.digest('base64');

const encode = (payload: Record<string, unknown>) => Buffer.from(JSON.stringify(payload)).toString('base64');

const statusOf = (status: string): PaymentStatus => {
	if (status === 'success' || status === 'sandbox' || status === 'wait_accept' || status === 'wait_compensation') return 'paid';
	if (status === 'reversed') return 'refunded';
	if (status === 'failure' || status === 'error' || status === 'try_again') return 'failed';
	return 'pending'; // *_verify, wait_*, processing, prepared, hold_wait, invoice_wait, cash_wait
};

const WALLETS: Record<string, string> = { apay: 'Apple Pay', gpay: 'Google Pay', privat24: 'Privat24', card: '' };

const toUpdate = (payload: Record<string, unknown>): ProviderUpdate => {
	const status = asString(payload.status);
	const paytype = asString(payload.paytype);
	const details: PaymentDetails = {
		cardMask: asString(payload.sender_card_mask2) || undefined,
		paymentSystem: asString(payload.sender_card_type).toUpperCase() || undefined,
		wallet: WALLETS[paytype] ?? (paytype || undefined),
		rrn: asString(payload.rrn_debit) || undefined,
		authCode: asString(payload.authcode_debit) || undefined,
		transactionId: asString(payload.payment_id) || undefined,
	};
	return {
		reference: asString(payload.order_id),
		invoiceId: asString(payload.payment_id) || undefined,
		status: statusOf(status),
		providerStatus: status,
		amount: payload.amount === undefined ? undefined : Number(payload.amount),
		details,
	};
};

export const liqpay: Provider = {
	async create(settings, req) {
		const { publicKey, privateKey, hash } = settings.liqpay;
		const data = encode({
			version: VERSION,
			public_key: publicKey,
			action: 'pay',
			amount: req.amount,
			currency: 'UAH',
			description: req.description.slice(0, 500),
			order_id: req.reference,
			result_url: req.resultUrl,
			server_url: req.callbackUrl,
			language: 'uk',
			paytypes: 'apay,gpay,card,privat24',
		});
		const signature = sign(privateKey, data, hash);
		return { url: `${CHECKOUT_URL}?${new URLSearchParams({ data, signature })}`, invoiceId: '' };
	},

	async callback(settings, raw) {
		const form = new URLSearchParams(raw.toString('utf8'));
		const data = form.get('data') ?? '';
		const signature = form.get('signature') ?? '';
		if (!data || !signature) throw new PaymentError('LiqPay: немає data або signature', 400);
		const hash = signature.length === 28 ? 'sha1' : 'sha3-256';
		if (!sameSignature(sign(settings.liqpay.privateKey, data, hash), signature)) throw new PaymentError('LiqPay: невірний підпис', 403);
		const payload = asRecord(JSON.parse(Buffer.from(data, 'base64').toString('utf8')));
		if (asString(payload.public_key) && asString(payload.public_key) !== settings.liqpay.publicKey)
			throw new PaymentError('LiqPay: чужий магазин', 403);
		return { update: toUpdate(payload) };
	},

	async status(settings, payment) {
		const { publicKey, privateKey, hash } = settings.liqpay;
		const data = encode({ version: VERSION, public_key: publicKey, action: 'status', order_id: payment.reference });
		const body = new URLSearchParams({ data, signature: sign(privateKey, data, hash) });
		const { json, status } = await request('LiqPay', API_URL, {
			method: 'POST',
			body,
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		});
		const payload = asRecord(json);
		if (status >= 400 || payload.result === 'error') {
			// Платіж ще не створено (покупець не відкривав сторінку оплати)
			if (/not found|payment_not_found/i.test(asString(payload.err_code) + asString(payload.err_description))) return null;
			throw new PaymentError(`LiqPay: ${asString(payload.err_description) || asString(payload.err_code) || `помилка ${status}`}`, 502);
		}
		return toUpdate(payload);
	},
};
