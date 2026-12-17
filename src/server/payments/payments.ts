/**
 * Оплата замовлень: запис app_order_payment, перехід на сторінку оплати сервісу, обробка callback і перевірка статусу,
 * ручна зміна способу й статусу оплати в адмінці. Статус самого замовлення тут не змінюється.
 */
import { randomBytes, timingSafeEqual } from 'crypto';
import type { IncomingHttpHeaders } from 'http';
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { decodeText } from '../html';
import { ensureSiteTables } from '../schema';
import { getSiteSettings } from '../siteSettings';
import { fromDbTimeOrNull } from '../dbTime';
import { toNumber } from '../admin/common';
import { getPaymentSettings, isConfigured } from './settings';
import { liqpay } from './liqpay';
import { wayforpay } from './wayforpay';
import { monobank } from './monobank';
import { rozetkapay } from './rozetkapay';
import { PaymentError, type Provider, type ProviderUpdate } from './provider';
import {
	isOnline,
	methodFromCode,
	PAYMENT_CODES,
	PAYMENT_METHOD_NAMES,
	PAYMENT_METHODS,
	PAYMENT_STATUS_NAMES,
	PAYMENT_STATUSES,
} from '@/shared/paymentLabels';
import type { OnlineProvider, OrderPayment, PaymentDetails, PaymentMethod, PaymentStatus, PublicPaymentState } from '@/types/payments';
import { T, A } from '@/server/tables';

const PROVIDERS: Record<OnlineProvider, Provider> = { liqpay, wayforpay, monobank, rozetkapay };

type Db = Prisma.TransactionClient | typeof prisma;

interface PaymentRow {
	orderId: number;
	method: string;
	status: string;
	reference: string;
	invoiceId: string;
	token: string;
	amount: Prisma.Decimal;
	providerStatus: string;
	details: string | null;
	autoReceipt: number;
	attempts: number;
	paidAt: Date | null;
	checkedAt: Date | null;
}

const loadRow = async (orderId: number, db: Db = prisma): Promise<PaymentRow | null> => {
	const rows = await db.$queryRaw<PaymentRow[]>`
		SELECT order_id AS orderId, method, status, reference, invoice_id AS invoiceId, token, amount, provider_status AS providerStatus,
			details, auto_receipt AS autoReceipt, attempts, paid_at AS paidAt, checked_at AS checkedAt
		FROM ${A.order_payment} WHERE order_id = ${orderId}`;
	return rows[0] ?? null;
};

const parseDetails = (text: string | null): PaymentDetails => {
	try {
		return text ? (JSON.parse(text) as PaymentDetails) : {};
	} catch {
		return {};
	}
};

const asStatus = (value: string): PaymentStatus => ((PAYMENT_STATUSES as string[]).includes(value) ? (value as PaymentStatus) : 'unpaid');

/** Запис в історії замовлення з поточним статусом замовлення (статус не змінюється) */
export const addOrderHistory = async (orderId: number, comment: string, db: Db = prisma) => {
	await db.$executeRaw`
		INSERT INTO ${T.order_history} (order_id, order_status_id, notify, comment, date_added)
		SELECT order_id, order_status_id, 0, ${comment.slice(0, 2000)}, NOW() FROM ${T.order} WHERE order_id = ${orderId}`;
};

const initialStatus = (method: PaymentMethod): PaymentStatus => (method === 'cod' ? 'unpaid' : 'pending');

/** Під час оформлення: запис оплати в тій самій транзакції, що й замовлення. Повертає токен для покупця */
export const createPaymentRecord = async (db: Db, orderId: number, method: PaymentMethod, amount: number, autoReceipt: boolean) => {
	const token = randomBytes(16).toString('hex');
	await db.$executeRaw`
		INSERT INTO ${A.order_payment} (order_id, method, status, token, amount, auto_receipt, created_at, updated_at)
		VALUES (${orderId}, ${method}, ${initialStatus(method)}, ${token}, ${amount}, ${autoReceipt ? 1 : 0}, NOW(), NOW())`;
	return token;
};

const sameToken = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Номер платежу в сервісі → номер замовлення: «123» або «123-2» */
const orderIdOf = (reference: string) => {
	const match = /^(\d{1,10})(?:-\d{1,4})?$/.exec(reference.trim());
	return match ? Number(match[1]) : 0;
};

const loadOrderForPayment = async (orderId: number) => {
	const [orders, items] = await Promise.all([
		prisma.$queryRaw<Array<{ total: Prisma.Decimal; email: string; telephone: string }>>`
			SELECT total, email, telephone FROM ${T.order} WHERE order_id = ${orderId}`,
		prisma.$queryRaw<Array<{ name: string; quantity: number; price: Prisma.Decimal }>>`
			SELECT name, quantity, price FROM ${T.order_product} WHERE order_id = ${orderId} ORDER BY order_product_id`,
	]);
	if (!orders[0]) throw new PaymentError('Замовлення не знайдено', 404);
	return {
		total: toNumber(orders[0].total),
		email: orders[0].email,
		phone: orders[0].telephone,
		items: items.map(item => ({ name: decodeText(item.name), quantity: toNumber(item.quantity), price: toNumber(item.price) })),
	};
};

/** Адреса сайту для повернення покупця й callback: з налаштувань, змінної SITE_URL або запиту */
const siteBase = async (requestBase: string) => {
	const configured = process.env.SITE_URL || (await getSiteSettings()).siteUrl;
	return (configured || requestBase).replace(/\/+$/, '');
};

/** Створює платіж у сервісі й повертає адресу сторінки оплати. Кожна спроба — новий номер платежу */
export const startPayment = async (orderId: number, token: string, requestBase: string): Promise<{ url: string }> => {
	await ensureSiteTables();
	const row = await loadRow(orderId);
	if (!row || !sameToken(row.token, token)) throw new PaymentError('Замовлення не знайдено', 404);
	if (row.status === 'paid') throw new PaymentError('Замовлення вже оплачено', 409);
	if (!isOnline(row.method)) throw new PaymentError('Для цього замовлення онлайн-оплата не передбачена', 409);
	const settings = await getPaymentSettings();
	if (!settings[row.method].enabled || !isConfigured(settings, row.method))
		throw new PaymentError('Онлайн-оплата зараз недоступна. Оплатіть за реквізитами.', 409);

	const order = await loadOrderForPayment(orderId);
	const site = await getSiteSettings();
	const base = await siteBase(requestBase);
	const attempt = row.attempts + 1;
	const reference = attempt === 1 ? String(orderId) : `${orderId}-${attempt}`;
	const result = await PROVIDERS[row.method].create(settings, {
		orderId,
		reference,
		amount: order.total,
		description: `Оплата замовлення №${orderId}${site.companyName ? `, ${site.companyName}` : ''}`,
		items: order.items,
		resultUrl: `${base}/checkout/payment?order=${orderId}&t=${row.token}`,
		callbackUrl: `${base}/api/payments/callback/${row.method}`,
		email: order.email,
		phone: order.phone,
	});
	await prisma.$executeRaw`
		UPDATE ${A.order_payment} SET reference = ${reference}, invoice_id = ${result.invoiceId}, attempts = ${attempt},
			status = 'pending', amount = ${order.total}, updated_at = NOW()
		WHERE order_id = ${orderId}`;
	return { url: result.url };
};

const describeDetails = (details: PaymentDetails) => [details.wallet, details.cardMask].filter(Boolean).join(', ');

/**
 * Застосовує статус від сервісу. Не знижуємо «Оплачено» до іншого стану (окрім повернення),
 * і не зважаємо на невдалі старі спроби, якщо покупець уже почав нову.
 * Повертає true, якщо замовлення щойно стало оплаченим.
 */
const applyUpdate = async (provider: OnlineProvider, update: ProviderUpdate): Promise<boolean> => {
	const orderId = orderIdOf(update.reference);
	const row = orderId ? await loadRow(orderId) : null;
	if (!row) {
		console.warn(`Payment update for unknown reference ${update.reference} (${provider})`);
		return false;
	}
	const final = update.status === 'paid' || update.status === 'refunded';
	if (!final && (row.method !== provider || update.reference !== row.reference)) return false;
	if (row.status === 'paid' && !final) return false;

	const becamePaid = update.status === 'paid' && row.status !== 'paid';
	const details = { ...parseDetails(row.details), ...Object.fromEntries(Object.entries(update.details).filter(([, value]) => value)) };
	await prisma.$executeRaw`
		UPDATE ${A.order_payment} SET method = ${provider}, status = ${update.status}, provider_status = ${update.providerStatus.slice(0, 40)},
			details = ${JSON.stringify(details)}, invoice_id = ${update.invoiceId || row.invoiceId},
			paid_at = ${becamePaid ? Prisma.sql`NOW()` : Prisma.sql`paid_at`}, checked_at = NOW(), updated_at = NOW()
		WHERE order_id = ${orderId}`;

	if (row.method !== provider) {
		await prisma.$executeRaw`
			UPDATE ${T.order} SET payment_method = ${PAYMENT_METHOD_NAMES[provider]}, payment_code = ${PAYMENT_CODES[provider]} WHERE order_id = ${orderId}`;
	}
	if (becamePaid) {
		const paidAmount = update.amount ?? toNumber(row.amount);
		const mismatch = update.amount !== undefined && Math.abs(update.amount - toNumber(row.amount)) > 0.009;
		await addOrderHistory(
			orderId,
			`Оплату отримано через ${PAYMENT_METHOD_NAMES[provider]}: ${paidAmount.toFixed(2)} грн` +
				(describeDetails(details) ? ` (${describeDetails(details)})` : '') +
				(mismatch ? `. Увага: сума замовлення ${toNumber(row.amount).toFixed(2)} грн` : '')
		);
	} else if (update.status === 'refunded' && row.status !== 'refunded') {
		await addOrderHistory(orderId, `Кошти повернено (${PAYMENT_METHOD_NAMES[provider]})`);
	}
	if (becamePaid) await onPaid(orderId, row.autoReceipt === 1);
	return becamePaid;
};

/** Автоматичний чек — лише для замовлень, оформлених після ввімкнення автоматичних чеків */
const onPaid = async (orderId: number, autoReceipt: boolean) => {
	if (!autoReceipt) return;
	const settings = await getPaymentSettings();
	if (!settings.checkbox.enabled || !settings.checkbox.autoReceipts || !isConfigured(settings, 'checkbox')) return;
	const { issueReceipt } = await import('./checkbox');
	await issueReceipt(orderId, 'автоматично').catch(error => console.error(`Auto receipt for order ${orderId} failed:`, error));
};

/** Callback від сервісу. Повертає відповідь, яку сервіс чекає (або null — звичайне 200 OK) */
export const handleCallback = async (provider: OnlineProvider, raw: Buffer, headers: IncomingHttpHeaders) => {
	await ensureSiteTables();
	const settings = await getPaymentSettings();
	if (!isConfigured(settings, provider)) throw new PaymentError('Сервіс не налаштовано', 404);
	const { update, response } = await PROVIDERS[provider].callback(settings, raw, headers);
	if (update) await applyUpdate(provider, update);
	return response ?? null;
};

/** Запит статусу в сервісі (кнопка в адмінці, сторінка повернення покупця) */
export const checkPayment = async (orderId: number): Promise<string> => {
	await ensureSiteTables();
	const row = await loadRow(orderId);
	if (!row || !isOnline(row.method)) throw new PaymentError('Для цього замовлення немає онлайн-оплати', 409);
	if (!row.reference) return 'Покупець ще не переходив до оплати';
	const settings = await getPaymentSettings();
	if (!isConfigured(settings, row.method)) throw new PaymentError(`${PAYMENT_METHOD_NAMES[row.method]} не налаштовано`, 409);
	const update = await PROVIDERS[row.method].status(settings, { reference: row.reference, invoiceId: row.invoiceId });
	await prisma.$executeRaw`UPDATE ${A.order_payment} SET checked_at = NOW() WHERE order_id = ${orderId}`;
	if (!update) return 'Платіж у сервісі ще не створено: покупець не відкривав сторінку оплати';
	await applyUpdate(row.method, { ...update, reference: update.reference || row.reference });
	return `Стан у ${PAYMENT_METHOD_NAMES[row.method]}: ${update.providerStatus || PAYMENT_STATUS_NAMES[update.status]}`;
};

/** Для сторінки повернення покупця: стан оплати за токеном; «очікує» — уточнюємо в сервісі не частіше ніж раз на 10 с */
export const getPublicPaymentState = async (orderId: number, token: string): Promise<PublicPaymentState> => {
	await ensureSiteTables();
	let row = await loadRow(orderId);
	if (!row || !sameToken(row.token, token)) throw new PaymentError('Замовлення не знайдено', 404);
	const stale = !row.checkedAt || Date.now() - new Date(fromDbTimeOrNull(row.checkedAt)!).getTime() > 10_000;
	if (isOnline(row.method) && row.reference && row.status === 'pending' && stale) {
		await checkPayment(orderId).catch(error => console.error(`Payment check for order ${orderId} failed:`, error));
		row = (await loadRow(orderId)) ?? row;
	}
	const method = (PAYMENT_METHODS as string[]).includes(row.method) ? (row.method as PaymentMethod) : 'other';
	return {
		orderId,
		method,
		methodName: method === 'other' ? row.method : PAYMENT_METHOD_NAMES[method],
		status: asStatus(row.status),
		total: toNumber(row.amount),
		online: isOnline(row.method),
	};
};

// ---------- адмінка ----------

/** Оплата замовлення для адмінки. Старі замовлення без запису — за payment_code з OpenCart */
export const getOrderPayment = async (
	orderId: number,
	order: { paymentCode: string; paymentMethod: string; total: number }
): Promise<OrderPayment> => {
	await ensureSiteTables();
	const [row, settings, { loadReceipt }] = await Promise.all([loadRow(orderId), getPaymentSettings(), import('./checkbox')]);
	const receipt = await loadReceipt(orderId);
	const method = row
		? (PAYMENT_METHODS as string[]).includes(row.method)
			? (row.method as PaymentMethod)
			: 'other'
		: (methodFromCode(order.paymentCode) ?? 'other');
	return {
		method,
		methodName: method === 'other' ? order.paymentMethod || '—' : PAYMENT_METHOD_NAMES[method],
		status: row ? asStatus(row.status) : 'unpaid',
		providerStatus: row?.providerStatus ?? '',
		amount: row ? toNumber(row.amount) : order.total,
		paidAt: fromDbTimeOrNull(row?.paidAt),
		details: parseDetails(row?.details ?? null),
		autoReceipt: row?.autoReceipt === 1,
		receipt,
		receiptsEnabled: settings.checkbox.enabled && isConfigured(settings, 'checkbox'),
	};
};

/** Короткі дані оплати для списку замовлень */
export const listPaymentSummaries = async (orders: Array<{ id: number; paymentCode: string; paymentMethod: string }>) => {
	await ensureSiteTables();
	const result = new Map<number, { method: PaymentMethod | 'other'; methodName: string; status: PaymentStatus }>();
	if (!orders.length) return result;
	const rows = await prisma.$queryRaw<Array<{ orderId: number; method: string; status: string }>>`
		SELECT order_id AS orderId, method, status FROM ${A.order_payment} WHERE order_id IN (${Prisma.join(orders.map(order => order.id))})`;
	const byId = new Map(rows.map(row => [toNumber(row.orderId), row]));
	for (const order of orders) {
		const row = byId.get(order.id);
		const known = row
			? (PAYMENT_METHODS as string[]).includes(row.method)
				? (row.method as PaymentMethod)
				: null
			: methodFromCode(order.paymentCode);
		result.set(order.id, {
			method: known ?? 'other',
			methodName: known ? PAYMENT_METHOD_NAMES[known] : decodeText(order.paymentMethod) || '—',
			status: row ? asStatus(row.status) : 'unpaid',
		});
	}
	return result;
};

/** Ручна зміна способу та/або статусу оплати (напр., після переказу за реквізитами) */
export const setOrderPayment = async (orderId: number, body: { method?: unknown; status?: unknown }, user: string) => {
	await ensureSiteTables();
	const orders = await prisma.$queryRaw<Array<{ total: Prisma.Decimal; paymentCode: string }>>`
		SELECT total, payment_code AS paymentCode FROM ${T.order} WHERE order_id = ${orderId}`;
	if (!orders[0]) throw new AdminError('Замовлення не знайдено', 404);
	const method = body.method === undefined ? undefined : String(body.method);
	const status = body.status === undefined ? undefined : String(body.status);
	if (method !== undefined && !(PAYMENT_METHODS as string[]).includes(method)) throw new AdminError('Невідомий спосіб оплати');
	if (status !== undefined && !(PAYMENT_STATUSES as string[]).includes(status)) throw new AdminError('Невідомий статус оплати');

	let row = await loadRow(orderId);
	if (!row) {
		const current = methodFromCode(orders[0].paymentCode) ?? 'transfer';
		await prisma.$executeRaw`
			INSERT INTO ${A.order_payment} (order_id, method, status, token, amount, created_at, updated_at)
			VALUES (${orderId}, ${current}, 'unpaid', ${randomBytes(16).toString('hex')}, ${toNumber(orders[0].total)}, NOW(), NOW())`;
		row = (await loadRow(orderId))!;
	}

	const changes: string[] = [];
	if (method && method !== row.method) {
		const next = method as PaymentMethod;
		await prisma.$executeRaw`UPDATE ${A.order_payment} SET method = ${next}, updated_at = NOW() WHERE order_id = ${orderId}`;
		await prisma.$executeRaw`UPDATE ${T.order} SET payment_method = ${PAYMENT_METHOD_NAMES[next]}, payment_code = ${PAYMENT_CODES[next]} WHERE order_id = ${orderId}`;
		const previous = (PAYMENT_METHODS as string[]).includes(row.method) ? PAYMENT_METHOD_NAMES[row.method as PaymentMethod] : row.method;
		changes.push(`спосіб: ${previous} → ${PAYMENT_METHOD_NAMES[next]}`);
	}
	if (status && status !== row.status) {
		const next = status as PaymentStatus;
		await prisma.$executeRaw`
			UPDATE ${A.order_payment} SET status = ${next}, paid_at = ${next === 'paid' ? Prisma.sql`NOW()` : Prisma.sql`paid_at`}, updated_at = NOW()
			WHERE order_id = ${orderId}`;
		changes.push(`статус: ${PAYMENT_STATUS_NAMES[asStatus(row.status)]} → ${PAYMENT_STATUS_NAMES[next]}`);
	}
	if (changes.length) await addOrderHistory(orderId, `Оплата змінена вручну (${user}): ${changes.join('; ')}`);
};
