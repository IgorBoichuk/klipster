/**
 * WayForPay (https://wiki.wayforpay.com/): рахунок CREATE_INVOICE → посилання на оплату,
 * callback на serviceUrl (відповідаємо підписаним «accept»), CHECK_STATUS.
 * Підписи — HMAC_MD5 з SecretKey від полів, з'єднаних «;».
 */
import { createHmac } from 'crypto';
import { asRecord, asString, PaymentError, request, sameSignature, type Provider, type ProviderUpdate } from './provider';
import type { PaymentDetails, PaymentSettings, PaymentStatus } from '@/types/payments';

const API_URL = 'https://api.wayforpay.com/api';

const hmac = (secret: string, parts: Array<string | number>) => createHmac('md5', secret).update(parts.join(';'), 'utf8').digest('hex');

const statusOf = (status: string): PaymentStatus => {
	if (status === 'Approved') return 'paid';
	if (status === 'Refunded' || status === 'Voided' || status === 'RefundInProcessing') return 'refunded';
	if (status === 'Declined' || status === 'Expired') return 'failed';
	return 'pending'; // InProcessing, Pending (антифрод), WaitingAuthComplete
};

const WALLETS: Record<string, string> = { googlePay: 'Google Pay', applePay: 'Apple Pay', privat24: 'Privat24', card: '' };

/** Поля відповіді, які входять у підпис: merchantAccount;orderReference;amount;currency;authCode;cardPan;transactionStatus;reasonCode */
const responseSignature = (secret: string, payload: Record<string, unknown>) =>
	hmac(
		secret,
		['merchantAccount', 'orderReference', 'amount', 'currency', 'authCode', 'cardPan', 'transactionStatus', 'reasonCode'].map(key =>
			asString(payload[key])
		)
	);

const toUpdate = (payload: Record<string, unknown>): ProviderUpdate => {
	const status = asString(payload.transactionStatus);
	const system = asString(payload.paymentSystem);
	const details: PaymentDetails = {
		cardMask: asString(payload.cardPan) || undefined,
		paymentSystem: asString(payload.cardType) || undefined,
		wallet: WALLETS[system] ?? (system || undefined),
		authCode: asString(payload.authCode) || undefined,
		rrn: asString(payload.rrn) || undefined,
	};
	return {
		reference: asString(payload.orderReference),
		status: statusOf(status),
		providerStatus: status || asString(payload.reason),
		amount: payload.amount === undefined ? undefined : Number(payload.amount),
		details,
	};
};

const domainOf = (settings: PaymentSettings, fallbackUrl: string) => settings.wayforpay.domain || new URL(fallbackUrl).hostname;

/** WayForPay інколи надсилає JSON як «ключ» форми urlencoded */
const parseBody = (raw: Buffer): Record<string, unknown> => {
	const text = raw.toString('utf8');
	try {
		return asRecord(JSON.parse(text));
	} catch {
		const first = [...new URLSearchParams(text).keys()][0] ?? '';
		return asRecord(JSON.parse(first));
	}
};

export const wayforpay: Provider = {
	async create(settings, req) {
		const { merchantAccount, secretKey } = settings.wayforpay;
		const domain = domainOf(settings, req.resultUrl);
		const orderDate = Math.floor(Date.now() / 1000);
		const names = req.items.map(item => item.name.slice(0, 255));
		const counts = req.items.map(item => item.quantity);
		const prices = req.items.map(item => item.price);
		const merchantSignature = hmac(secretKey, [merchantAccount, domain, req.reference, orderDate, req.amount, 'UAH', ...names, ...counts, ...prices]);
		const body = {
			transactionType: 'CREATE_INVOICE',
			merchantAccount,
			merchantAuthType: 'SimpleSignature',
			merchantDomainName: domain,
			merchantSignature,
			apiVersion: 1,
			language: 'UA',
			serviceUrl: req.callbackUrl,
			returnUrl: req.resultUrl,
			orderReference: req.reference,
			orderDate,
			amount: req.amount,
			currency: 'UAH',
			orderTimeout: 86400,
			productName: names,
			productPrice: prices,
			productCount: counts,
			paymentSystems: 'card;googlePay;applePay;privat24',
			clientEmail: req.email || undefined,
			clientPhone: req.phone.replace(/\D/g, '') || undefined,
		};
		const { json, status } = await request('WayForPay', API_URL, {
			method: 'POST',
			body: JSON.stringify(body),
			headers: { 'Content-Type': 'application/json' },
		});
		const payload = asRecord(json);
		const url = asString(payload.invoiceUrl);
		if (status >= 400 || !url)
			throw new PaymentError(`WayForPay: ${asString(payload.reason) || asString(payload.reasonCode) || `помилка ${status}`}`, 502);
		return { url, invoiceId: '' };
	},

	async callback(settings, raw) {
		const payload = parseBody(raw);
		const { merchantAccount, secretKey } = settings.wayforpay;
		if (asString(payload.merchantAccount) !== merchantAccount) throw new PaymentError('WayForPay: чужий магазин', 403);
		if (!sameSignature(responseSignature(secretKey, payload), asString(payload.merchantSignature)))
			throw new PaymentError('WayForPay: невірний підпис', 403);
		const orderReference = asString(payload.orderReference);
		const time = Math.floor(Date.now() / 1000);
		return {
			update: toUpdate(payload),
			// Без цієї відповіді WayForPay повторює повідомлення до 4 днів
			response: { orderReference, status: 'accept', time, signature: hmac(secretKey, [orderReference, 'accept', time]) },
		};
	},

	async status(settings, payment) {
		const { merchantAccount, secretKey } = settings.wayforpay;
		const body = {
			transactionType: 'CHECK_STATUS',
			merchantAccount,
			orderReference: payment.reference,
			merchantSignature: hmac(secretKey, [merchantAccount, payment.reference]),
			apiVersion: 1,
		};
		const { json, status } = await request('WayForPay', API_URL, {
			method: 'POST',
			body: JSON.stringify(body),
			headers: { 'Content-Type': 'application/json' },
		});
		const payload = asRecord(json);
		if (status >= 400) throw new PaymentError(`WayForPay: помилка ${status}`, 502);
		// 1112 — немає такого платежу (рахунок ще не оплачували)
		if (!asString(payload.transactionStatus)) {
			if (asString(payload.reasonCode) === '1112' || /not found|does not exist/i.test(asString(payload.reason))) return null;
			throw new PaymentError(`WayForPay: ${asString(payload.reason) || 'невідома відповідь'}`, 502);
		}
		if (asString(payload.merchantSignature) && !sameSignature(responseSignature(secretKey, payload), asString(payload.merchantSignature))) {
			throw new PaymentError('WayForPay: невірний підпис відповіді', 502);
		}
		return toUpdate(payload);
	},
};
