/**
 * Фіскальні чеки через Checkbox (https://api.checkbox.ua/api/docs).
 * Вхід касира за PIN-кодом із ключем ліцензії каси, відкриття зміни (якщо закрита), чек продажу POST /receipts/sell.
 * Id чека генеруємо самі й зберігаємо до запиту: повтор з тим самим id не створить другий чек.
 */
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeText } from '../html';
import { ensureSiteTables } from '../schema';
import { fromDbTime } from '../dbTime';
import { toNumber } from '../admin/common';
import { getPaymentSettings, isConfigured } from './settings';
import { addOrderHistory, getOrderPayment } from './payments';
import { asRecord, asString, request } from './provider';
import { isOnline } from '@/shared/paymentLabels';
import type { CheckboxSettings, OrderReceipt } from '@/types/payments';
import { T, A } from '@/server/tables';

const API = 'https://api.checkbox.ua/api/v1';
const CLIENT_HEADERS = { 'X-Client-Name': 'Shop site', 'X-Client-Version': '1.0' };

/** Назва інтегратора в чеку: «Платіж через інтегратора LIQPAY» */
const INTEGRATOR_NAMES = { liqpay: 'LIQPAY', wayforpay: 'WAYFORPAY', monobank: 'PLATA BY MONO', rozetkapay: 'ROZETKAPAY' } as const;

class CheckboxError extends AdminError {}

/** Текст помилки Checkbox: {message} або перелік помилок перевірки {detail: [{msg}]} */
const errorText = (payload: Record<string, unknown>, status: number) => {
	const detail = payload.detail;
	const details = Array.isArray(detail)
		? detail
				.map(item => asString(asRecord(item).msg))
				.filter(Boolean)
				.join('; ')
		: asString(detail);
	return asString(payload.message) || details || `помилка ${status}`;
};

let session: { key: string; token: string } | null = null;

const signIn = async (settings: CheckboxSettings) => {
	const key = `${settings.licenseKey}:${settings.pinCode}`;
	if (session?.key === key) return session.token;
	const { json, status } = await request('Checkbox', `${API}/cashier/signinPinCode`, {
		method: 'POST',
		headers: { ...CLIENT_HEADERS, 'X-License-Key': settings.licenseKey, 'Content-Type': 'application/json' },
		body: JSON.stringify({ pin_code: settings.pinCode }),
	});
	const payload = asRecord(json);
	const token = asString(payload.access_token);
	if (status >= 400 || !token) throw new CheckboxError(`Checkbox: не вдалося увійти касиром — ${errorText(payload, status)}`, 502);
	session = { key, token };
	return token;
};

/** Запит від імені касира; якщо токен прострочений — входимо заново один раз */
const call = async (
	settings: CheckboxSettings,
	path: string,
	init: RequestInit = {},
	retry = true
): Promise<{ status: number; payload: Record<string, unknown>; text: string }> => {
	const token = await signIn(settings);
	const result = await request('Checkbox', `${API}${path}`, {
		...init,
		headers: {
			...CLIENT_HEADERS,
			'X-License-Key': settings.licenseKey,
			Authorization: `Bearer ${token}`,
			'Content-Type': 'application/json',
			...init.headers,
		},
	});
	if (result.status === 401 && retry) {
		session = null;
		return call(settings, path, init, false);
	}
	return { status: result.status, payload: asRecord(result.json), text: result.text };
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Відкрита зміна потрібна для чека; відкриття підписується КЕП і зазвичай триває кілька секунд */
const ensureShift = async (settings: CheckboxSettings) => {
	const shiftStatus = async () => {
		const { status, payload } = await call(settings, '/cashier/shift');
		if (status >= 400) throw new CheckboxError(`Checkbox: ${errorText(payload, status)}`, 502);
		return asString(payload.status); // порожньо — зміни немає
	};
	let current = await shiftStatus();
	if (current === 'OPENED') return;
	if (!current || current === 'CLOSED') {
		const { status, payload } = await call(settings, '/shifts', { method: 'POST', body: JSON.stringify({}) });
		if (status >= 400) throw new CheckboxError(`Checkbox: не вдалося відкрити зміну — ${errorText(payload, status)}`, 502);
	}
	for (let attempt = 0; attempt < 20; attempt++) {
		await sleep(2000);
		current = await shiftStatus();
		if (current === 'OPENED') return;
		if (current === 'CLOSED' || !current) throw new CheckboxError('Checkbox: зміну не вдалося відкрити. Перевірте касу в кабінеті Checkbox.', 502);
	}
	throw new CheckboxError('Checkbox: зміна ще відкривається. Спробуйте видати чек за хвилину.', 503);
};

/** Перевірка доступу для сторінки налаштувань */
export const testCheckbox = async () => {
	const settings = (await getPaymentSettings()).checkbox;
	if (!settings.licenseKey || !settings.pinCode) throw new AdminError('Спершу збережіть ключ ліцензії та PIN-код касира');
	session = null;
	const me = await call(settings, '/cashier/me');
	if (me.status >= 400) throw new CheckboxError(`Checkbox: ${errorText(me.payload, me.status)}`, 502);
	const shift = await call(settings, '/cashier/shift');
	const shiftStatus = asString(shift.payload.status);
	return {
		cashier: asString(me.payload.full_name) || asString(me.payload.name) || 'касир',
		shift:
			shiftStatus === 'OPENED'
				? 'зміна відкрита'
				: shiftStatus
					? `зміна: ${shiftStatus}`
					: 'зміна закрита (відкриється автоматично під час першого чека)',
	};
};

// ---------- чеки замовлень ----------

interface ReceiptRow {
	receiptId: string;
	status: string;
	fiscalCode: string;
	taxUrl: string;
	error: string;
	createdBy: string;
	createdAt: Date;
}

export const loadReceipt = async (orderId: number): Promise<OrderReceipt | null> => {
	const rows = await prisma.$queryRaw<ReceiptRow[]>`
		SELECT receipt_id AS receiptId, status, fiscal_code AS fiscalCode, tax_url AS taxUrl, error, created_by AS createdBy, created_at AS createdAt
		FROM ${A.order_receipt} WHERE order_id = ${orderId}`;
	const row = rows[0];
	return row
		? {
				id: row.receiptId,
				status: row.status as OrderReceipt['status'],
				fiscalCode: row.fiscalCode,
				taxUrl: row.taxUrl,
				error: row.error,
				createdAt: fromDbTime(row.createdAt),
				createdBy: row.createdBy,
			}
		: null;
};

const saveReceipt = async (
	orderId: number,
	receiptId: string,
	fields: { status: string; fiscalCode?: string; taxUrl?: string; error?: string },
	createdBy: string
) => {
	await prisma.$executeRaw`
		INSERT INTO ${A.order_receipt} (order_id, receipt_id, status, fiscal_code, tax_url, error, created_by, created_at, updated_at)
		VALUES (${orderId}, ${receiptId}, ${fields.status}, ${fields.fiscalCode ?? ''}, ${(fields.taxUrl ?? '').slice(0, 500)}, ${(fields.error ?? '').slice(0, 1000)},
			${createdBy.slice(0, 64)}, NOW(), NOW())
		ON DUPLICATE KEY UPDATE receipt_id = VALUES(receipt_id), status = VALUES(status), fiscal_code = VALUES(fiscal_code),
			tax_url = VALUES(tax_url), error = VALUES(error), updated_at = NOW()`;
};

/** Стан чека з Checkbox → у базу */
const syncReceipt = async (settings: CheckboxSettings, orderId: number, receiptId: string, createdBy: string) => {
	const { status, payload } = await call(settings, `/receipts/${receiptId}`);
	if (status === 404) return null;
	if (status >= 400) throw new CheckboxError(`Checkbox: ${errorText(payload, status)}`, 502);
	const receiptStatus = asString(payload.status);
	const fields = {
		status: receiptStatus === 'DONE' ? 'DONE' : receiptStatus === 'ERROR' || receiptStatus === 'CANCELLED' ? 'ERROR' : 'CREATED',
		fiscalCode: asString(payload.fiscal_code),
		taxUrl: asString(payload.tax_url),
		error: receiptStatus === 'ERROR' ? 'Checkbox не зміг фіскалізувати чек. Перевірте його в кабінеті Checkbox.' : '',
	};
	await saveReceipt(orderId, receiptId, fields, createdBy);
	return fields.status;
};

/** Видає фіскальний чек для оплаченого замовлення (кнопка в адмінці або автоматично після онлайн-оплати) */
export const issueReceipt = async (orderId: number, createdBy: string): Promise<OrderReceipt> => {
	await ensureSiteTables();
	const allSettings = await getPaymentSettings();
	const settings = allSettings.checkbox;
	if (!settings.enabled || !isConfigured(allSettings, 'checkbox')) throw new AdminError('Checkbox не налаштовано: Налаштування → Чеки (Checkbox)');

	const orders = await prisma.$queryRaw<Array<{ total: Prisma.Decimal; email: string; paymentCode: string; paymentMethod: string }>>`
		SELECT total, email, payment_code AS paymentCode, payment_method AS paymentMethod FROM ${T.order} WHERE order_id = ${orderId}`;
	if (!orders[0]) throw new AdminError('Замовлення не знайдено', 404);
	const order = orders[0];
	const payment = await getOrderPayment(orderId, {
		paymentCode: order.paymentCode,
		paymentMethod: order.paymentMethod,
		total: toNumber(order.total),
	});
	if (payment.status !== 'paid') throw new AdminError('Чек видається лише для оплаченого замовлення');
	if (payment.method === 'cod') throw new AdminError('За оплату при отриманні чек видає перевізник');
	if (payment.method === 'other') throw new AdminError('Оберіть спосіб оплати замовлення, щоб видати чек');

	const existing = payment.receipt;
	let receiptId: string = randomUUID();
	if (existing) {
		if (existing.status === 'DONE' || existing.status === 'CREATED') throw new AdminError('Чек для цього замовлення вже видано');
		// Попередня спроба могла дійти до Checkbox — спершу перевіряємо її
		const synced = await syncReceipt(settings, orderId, existing.id, existing.createdBy).catch(() => null);
		if (synced && synced !== 'ERROR') return (await loadReceipt(orderId))!;
		if (!synced) receiptId = existing.id;
	}

	const items = await prisma.$queryRaw<
		Array<{ productId: number; name: string; model: string; sku: string | null; quantity: number; price: Prisma.Decimal }>
	>`
		SELECT op.product_id AS productId, op.name, op.model, p.sku, op.quantity, op.price
		FROM ${T.order_product} op LEFT JOIN ${T.product} p ON p.product_id = op.product_id
		WHERE op.order_id = ${orderId} ORDER BY op.order_product_id`;
	if (!items.length) throw new AdminError('У замовленні немає товарів');
	const goods = items.map(item => ({
		good: {
			code: ((item.sku ?? '').trim() || decodeText(item.model).trim() || String(item.productId)).slice(0, 64),
			name: decodeText(item.name).slice(0, 255),
			price: Math.round(toNumber(item.price) * 100),
		},
		quantity: toNumber(item.quantity) * 1000,
	}));
	const value = goods.reduce((sum, item) => sum + item.good.price * (item.quantity / 1000), 0);

	const details = payment.details;
	const online = isOnline(payment.method);
	const cashless: Record<string, unknown> = {
		type: 'CASHLESS',
		value,
		label: online ? `Платіж через інтегратора ${INTEGRATOR_NAMES[payment.method as keyof typeof INTEGRATOR_NAMES]}` : settings.transferLabel,
	};
	if (online) {
		if (details.cardMask) cashless.card_mask = details.cardMask.slice(0, 19);
		if (details.rrn) cashless.rrn = details.rrn;
		if (details.authCode) cashless.auth_code = details.authCode;
		if (details.paymentSystem) cashless.payment_system = details.paymentSystem;
		if (details.transactionId) cashless.transaction_id = details.transactionId;
	}
	const email = order.email.trim();
	const body = {
		id: receiptId,
		goods,
		payments: [cashless],
		...(settings.sendEmail && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? { delivery: { emails: [email] } } : {}),
	};

	await saveReceipt(orderId, receiptId, { status: 'CREATING' }, createdBy);
	try {
		await ensureShift(settings);
		const { status, payload } = await call(settings, '/receipts/sell', { method: 'POST', body: JSON.stringify(body) });
		if (status >= 400) throw new CheckboxError(`Checkbox: ${errorText(payload, status)}`, 502);
		// Фіскалізація в ДПС триває кілька секунд — коротко чекаємо на результат
		let current = await syncReceipt(settings, orderId, receiptId, createdBy);
		for (let attempt = 0; current === 'CREATED' && attempt < 5; attempt++) {
			await sleep(2000);
			current = await syncReceipt(settings, orderId, receiptId, createdBy);
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Невідома помилка';
		await saveReceipt(orderId, receiptId, { status: 'ERROR', error: message }, createdBy);
		throw error instanceof AdminError ? error : new CheckboxError(message, 502);
	}
	const receipt = (await loadReceipt(orderId))!;
	await addOrderHistory(
		orderId,
		`Чек Checkbox (${createdBy}): ${receipt.fiscalCode ? `фіскальний номер ${receipt.fiscalCode}` : 'фіскалізується'}, оплата — ${cashless.label}`
	);
	return receipt;
};

/** Оновити стан чека з Checkbox (якщо фіскалізація затяглася) */
export const refreshReceipt = async (orderId: number) => {
	const receipt = await loadReceipt(orderId);
	if (!receipt) throw new AdminError('Чек ще не видавався', 404);
	const settings = (await getPaymentSettings()).checkbox;
	const status = await syncReceipt(settings, orderId, receipt.id, receipt.createdBy);
	if (!status) throw new AdminError('Checkbox не знайшов цей чек. Видайте чек ще раз.', 404);
	return loadReceipt(orderId);
};

/** PDF чека для перегляду й друку */
export const getReceiptPdf = async (orderId: number) => {
	const receipt = await loadReceipt(orderId);
	if (!receipt || receipt.status !== 'DONE') throw new AdminError('Чек ще не фіскалізовано', 404);
	const settings = (await getPaymentSettings()).checkbox;
	const token = await signIn(settings);
	const response = await fetch(`${API}/receipts/${receipt.id}/pdf`, {
		headers: { ...CLIENT_HEADERS, 'X-License-Key': settings.licenseKey, Authorization: `Bearer ${token}` },
		signal: AbortSignal.timeout(20_000),
	});
	if (!response.ok) throw new CheckboxError(`Checkbox не віддав PDF чека (помилка ${response.status})`, 502);
	return { data: Buffer.from(await response.arrayBuffer()), fileName: `receipt-${orderId}.pdf` };
};
