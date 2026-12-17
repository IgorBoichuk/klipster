/** Замовлення для адмінки: список і картка (order + доставка й ЕН з таблиць app_) */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { decodeText } from '../html';
import { getSiteSettings } from '../siteSettings';
import { findCityByName, findDepartmentByName } from '../novaposhta';
import { getShippingSettings } from '../shipping/settings';
import { escapeLike, LANGUAGE_ID, toNumber } from './common';
import { getOrderStatusIds, getOrderStatusOptions, orderStockItems } from './orderStatuses';
import { imageUrl } from '../catalog';
import { fromDbTime } from '../dbTime';
import { getOrderPayment, listPaymentSummaries } from '../payments/payments';
import { PAYMENT_STATUSES } from '@/shared/paymentLabels';
import type { OrderDetails, OrderFilter, OrderList } from '@/types/orders';
import type { PaymentStatus } from '@/types/payments';
import type { Carrier, OrderDelivery, OrderShipment, ShipmentParams } from '@/types/shipping';
import { T, A } from '@/server/tables';
import { requireConfig } from '@/server/config';

const PAGE_SIZE = 30;

const carrierOf = (shippingCode: string): Carrier | null =>
	shippingCode.startsWith('novaposhta') ? 'novaposhta' : shippingCode.startsWith('ukrposhta') ? 'ukrposhta' : null;

/** Перевізник замовлення: збережений при оформленні або за кодом доставки OpenCart */
const CARRIER_SQL = Prisma.sql`COALESCE(d.carrier, CASE WHEN o.shipping_code LIKE 'novaposhta%' THEN 'novaposhta' WHEN o.shipping_code LIKE 'ukrposhta%' THEN 'ukrposhta' ELSE '' END)`;

const ORDER_JOINS = Prisma.sql`
	LEFT JOIN ${A.order_delivery} d ON d.order_id = o.order_id
	LEFT JOIN ${A.order_shipment} s ON s.order_id = o.order_id
	LEFT JOIN ${A.order_payment} pay ON pay.order_id = o.order_id`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Фільтри списку замовлень з параметрів запиту (?q=&status=&payment=&carrier=&from=&to=) */
export const parseOrderFilter = (raw: Record<string, unknown>): OrderFilter => {
	const text = (key: string) => {
		const value = Array.isArray(raw[key]) ? (raw[key] as unknown[])[0] : raw[key];
		return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
	};
	const payment = text('payment');
	const carrier = text('carrier');
	return {
		query: text('q').slice(0, 100),
		statusId: Math.max(0, Math.trunc(Number(text('status')) || 0)),
		paymentStatus: (PAYMENT_STATUSES as string[]).includes(payment) ? (payment as PaymentStatus) : '',
		carrier: carrier === 'novaposhta' || carrier === 'ukrposhta' || carrier === 'none' ? carrier : '',
		dateFrom: DATE.test(text('from')) ? text('from') : '',
		dateTo: DATE.test(text('to')) ? text('to') : '',
	};
};

const orderWhere = (filter: OrderFilter) => {
	const text = filter.query.trim();
	const digits = text.replace(/\D/g, '');
	const conditions: Prisma.Sql[] = [Prisma.sql`o.order_status_id > 0`];
	if (filter.statusId) conditions.push(Prisma.sql`o.order_status_id = ${filter.statusId}`);
	if (filter.paymentStatus) conditions.push(Prisma.sql`COALESCE(pay.status, 'unpaid') = ${filter.paymentStatus}`);
	if (filter.carrier) conditions.push(Prisma.sql`${CARRIER_SQL} = ${filter.carrier === 'none' ? '' : filter.carrier}`);
	// Дати в базі — київський час, як і в адмінці
	if (filter.dateFrom) conditions.push(Prisma.sql`o.date_added >= ${filter.dateFrom}`);
	if (filter.dateTo) conditions.push(Prisma.sql`o.date_added < DATE_ADD(${filter.dateTo}, INTERVAL 1 DAY)`);
	if (text) {
		const like = `%${escapeLike(text)}%`;
		const options = [
			Prisma.sql`o.lastname LIKE ${like}`,
			Prisma.sql`o.firstname LIKE ${like}`,
			Prisma.sql`o.email LIKE ${like}`,
			Prisma.sql`s.number LIKE ${like}`,
		];
		if (/^\d+$/.test(text)) options.push(Prisma.sql`o.order_id = ${Number(text)}`);
		if (digits.length >= 5) options.push(Prisma.sql`REPLACE(REPLACE(o.telephone, '+', ''), ' ', '') LIKE ${`%${digits}%`}`);
		conditions.push(Prisma.sql`(${Prisma.join(options, ' OR ')})`);
	}
	return Prisma.join(conditions, ' AND ');
};

/** Номери всіх замовлень за фільтром — для «обрати всі відфільтровані» */
export const listOrderIds = async (filter: OrderFilter): Promise<number[]> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT o.order_id AS id FROM ${T.order} o ${ORDER_JOINS} WHERE ${orderWhere(filter)} ORDER BY o.order_id DESC LIMIT 100000`;
	return rows.map(row => toNumber(row.id));
};

// Таблиці з даними замовлення (назви без приставки): магазину (які є в цій базі) і службові
const SHOP_ORDER_TABLES = /^(order(_[a-z_]+)?|customer_transaction|customer_reward|coupon_history|voucher_history|oct_review_reminder)$/;
const APP_ORDER_TABLES = /^(order_[a-z_]+|shipment_tracking)$/;

const isOrderTable = (name: string, prefix: string, appPrefix: string) =>
	name.startsWith(appPrefix)
		? APP_ORDER_TABLES.test(name.slice(appPrefix.length))
		: name.startsWith(prefix) && SHOP_ORDER_TABLES.test(name.slice(prefix.length));

/**
 * Видалення замовлень з усіма пов’язаними записами (товари, суми, історія, доставка, ЕН, оплата, чеки).
 * restock — повернути на склад товари нескасованих замовлень (скасовані вже повернули при скасуванні).
 */
export const deleteOrders = async (ids: number[], restock: boolean) => {
	await ensureSiteTables();
	if (!ids.length) return { deleted: 0 };
	const { prefix, appPrefix } = requireConfig();
	const main = `${prefix}order`;
	const tables = (
		await prisma.$queryRaw<Array<{ name: string }>>`
			SELECT TABLE_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND COLUMN_NAME = 'order_id'`
	)
		.map(row => row.name)
		.filter(name => isOrderTable(name, prefix, appPrefix))
		// Сама таблиця замовлень — останньою: якщо щось перерветься, замовлення лишиться видимим і його можна видалити ще раз
		.sort((a, b) => (a === main ? 1 : b === main ? -1 : a.localeCompare(b)));
	const { cancelled } = await getOrderStatusIds();
	let deleted = 0;
	for (let index = 0; index < ids.length; index += 200) {
		const chunk = ids.slice(index, index + 200);
		const existing = await prisma.$queryRaw<Array<{ id: number; statusId: number }>>`
			SELECT order_id AS id, order_status_id AS statusId FROM ${T.order} WHERE order_id IN (${Prisma.join(chunk)})`;
		if (!existing.length) continue;
		if (restock) {
			for (const order of existing) {
				if (toNumber(order.statusId) === cancelled || !toNumber(order.statusId)) continue;
				for (const item of await orderStockItems(toNumber(order.id))) {
					await prisma.$executeRaw`UPDATE ${T.product} SET quantity = quantity + ${toNumber(item.quantity)} WHERE product_id = ${toNumber(item.productId)}`;
				}
			}
		}
		const list = Prisma.join(existing.map(order => toNumber(order.id)));
		// Назви таблиць — лише з information_schema за білим шаблоном, значення — параметрами
		for (const table of tables) await prisma.$executeRaw`DELETE FROM ${Prisma.raw(`\`${table}\``)} WHERE order_id IN (${list})`;
		deleted += existing.length;
	}
	return { deleted };
};

export const listOrders = async (page: number, filter: OrderFilter): Promise<OrderList> => {
	await ensureSiteTables();
	const where = orderWhere(filter);

	const [rows, [{ count }], statuses] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				id: number;
				date: Date;
				firstname: string;
				lastname: string;
				telephone: string;
				total: Prisma.Decimal;
				statusId: number;
				status: string | null;
				code: string;
				carrier: string | null;
				number: string | null;
				paymentCode: string;
				paymentMethod: string;
			}>
		>`
			SELECT o.order_id AS id, o.date_added AS date, o.firstname, o.lastname, o.telephone, o.total, o.order_status_id AS statusId, st.name AS status,
				o.shipping_code AS code, d.carrier, s.number, o.payment_code AS paymentCode, o.payment_method AS paymentMethod
			FROM ${T.order} o
			LEFT JOIN ${T.order_status} st ON st.order_status_id = o.order_status_id AND st.language_id = ${LANGUAGE_ID}
			${ORDER_JOINS}
			WHERE ${where}
			ORDER BY o.order_id DESC
			LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`,
		prisma.$queryRaw<Array<{ count: bigint }>>`
			SELECT COUNT(*) AS count FROM ${T.order} o ${ORDER_JOINS} WHERE ${where}`,
		prisma.$queryRaw<Array<{ id: number; name: string }>>`
			SELECT order_status_id AS id, name FROM ${T.order_status} WHERE language_id = ${LANGUAGE_ID} ORDER BY name`,
	]);
	const options = await getOrderStatusOptions();
	const own = new Set(options.map(option => option.id));
	const payments = await listPaymentSummaries(
		rows.map(row => ({ id: toNumber(row.id), paymentCode: row.paymentCode, paymentMethod: row.paymentMethod }))
	);
	const total = Number(count);
	return {
		items: rows.map(row => ({
			id: toNumber(row.id),
			date: fromDbTime(row.date),
			customer: `${decodeText(row.lastname)} ${decodeText(row.firstname)}`.trim(),
			telephone: row.telephone,
			total: toNumber(row.total),
			statusId: toNumber(row.statusId),
			status: row.status ?? '—',
			carrier: (row.carrier as Carrier | null) ?? carrierOf(row.code),
			shipmentNumber: row.number,
			payment: payments.get(toNumber(row.id))!,
		})),
		total,
		page,
		pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
		statuses: [
			...options.map(({ id, name }) => ({ id, name })),
			...statuses.map(status => ({ id: toNumber(status.id), name: status.name })).filter(status => !own.has(status.id)),
		],
		options,
	};
};

// ---------- доставка замовлення ----------

interface OrderRow {
	id: number;
	date: Date;
	statusId: number;
	status: string | null;
	firstname: string;
	lastname: string;
	telephone: string;
	email: string;
	comment: string;
	total: Prisma.Decimal;
	paymentMethod: string;
	paymentCode: string;
	shippingMethod: string;
	shippingCode: string;
	shippingCity: string;
	shippingAddress: string;
	shippingPostcode: string;
}

const loadOrderRow = async (id: number) => {
	const rows = await prisma.$queryRaw<OrderRow[]>`
		SELECT o.order_id AS id, o.date_added AS date, o.order_status_id AS statusId, st.name AS status,
			o.firstname, o.lastname, o.telephone, o.email, o.comment, o.total, o.payment_method AS paymentMethod, o.payment_code AS paymentCode,
			o.shipping_method AS shippingMethod, o.shipping_code AS shippingCode, o.shipping_city AS shippingCity,
			o.shipping_address_1 AS shippingAddress, o.shipping_postcode AS shippingPostcode
		FROM ${T.order} o
		LEFT JOIN ${T.order_status} st ON st.order_status_id = o.order_status_id AND st.language_id = ${LANGUAGE_ID}
		WHERE o.order_id = ${id}`;
	if (!rows[0]) throw new AdminError('Замовлення не знайдено', 404);
	return rows[0];
};

/** Доставка зі збережених Ref, а для старих замовлень — за назвами міста й відділення */
const resolveDelivery = async (order: OrderRow): Promise<{ delivery: OrderDelivery | null; problem: string | null }> => {
	const rows = await prisma.$queryRaw<
		Array<{
			carrier: string;
			service: string;
			cityRef: string;
			cityName: string;
			area: string;
			warehouseRef: string;
			warehouseName: string;
			address: string;
			postcode: string;
		}>
	>`
		SELECT carrier, service, city_ref AS cityRef, city_name AS cityName, area, warehouse_ref AS warehouseRef,
			warehouse_name AS warehouseName, address, postcode
		FROM ${A.order_delivery} WHERE order_id = ${order.id}`;
	if (rows[0])
		return { delivery: { ...rows[0], carrier: rows[0].carrier as Carrier, service: rows[0].service as OrderDelivery['service'] }, problem: null };

	const city = decodeText(order.shippingCity);
	const address = decodeText(order.shippingAddress);
	if (order.shippingCode === 'novaposhta.department') {
		const found = await findDepartmentByName(city, address);
		if (!found) return { delivery: null, problem: `Не вдалося знайти відділення «${address}» у місті «${city}» у довіднику Нової Пошти` };
		return {
			delivery: {
				carrier: 'novaposhta',
				service: 'warehouse',
				cityRef: found.cityRef,
				cityName: city,
				area: found.area,
				warehouseRef: found.ref,
				warehouseName: address,
				address: '',
				postcode: '',
			},
			problem: null,
		};
	}
	if (order.shippingCode === 'novaposhta.doors') {
		const found = await findCityByName(city);
		return {
			delivery: {
				carrier: 'novaposhta',
				service: 'courier',
				cityRef: found?.ref ?? '',
				cityName: city,
				area: found?.area ?? '',
				warehouseRef: '',
				warehouseName: '',
				address,
				postcode: '',
			},
			problem: null,
		};
	}
	if (order.shippingCode.startsWith('ukrposhta')) {
		return {
			delivery: {
				carrier: 'ukrposhta',
				service: 'warehouse',
				cityRef: '',
				cityName: city,
				area: '',
				warehouseRef: '',
				warehouseName: '',
				address,
				postcode: order.shippingPostcode,
			},
			problem: null,
		};
	}
	return { delivery: null, problem: `Спосіб доставки «${decodeText(order.shippingMethod)}» не підтримує створення ЕН` };
};

/** «вул. Хрещатик, 1, кв. 5» → вулиця, будинок, квартира (адміністратор може виправити перед створенням ЕН) */
const splitAddress = (address: string) => {
	const parts = address
		.split(',')
		.map(part => part.trim())
		.filter(Boolean);
	return {
		street: parts[0] ?? '',
		house: (parts[1] ?? '').replace(/^(буд\.?|будинок)\s*/i, ''),
		flat: (parts[2] ?? '').replace(/^(кв\.?|квартира)\s*/i, ''),
	};
};

const defaultParams = async (delivery: OrderDelivery, total: number): Promise<ShipmentParams> => {
	const [shipping, site] = await Promise.all([getShippingSettings(), getSiteSettings()]);
	const settings = shipping[delivery.carrier];
	const freeShipping = site.freeShippingFrom > 0 && total >= site.freeShippingFrom;
	return {
		payer: freeShipping ? 'Sender' : settings.payer,
		weight: settings.weight,
		length: settings.length,
		width: settings.width,
		height: settings.height,
		declaredPrice: Math.round(total),
		description: settings.description,
		...(delivery.carrier === 'novaposhta' && delivery.service === 'courier' ? splitAddress(delivery.address) : {}),
		...(delivery.carrier === 'ukrposhta' ? { postcode: delivery.postcode, middleName: '' } : {}),
	};
};

export const loadShipment = async (orderId: number): Promise<OrderShipment | null> => {
	const rows = await prisma.$queryRaw<
		Array<{ carrier: string; number: string; ref: string; cost: Prisma.Decimal | null; createdAt: Date; createdBy: string }>
	>`
		SELECT carrier, number, ref, cost, created_at AS createdAt, created_by AS createdBy FROM ${A.order_shipment} WHERE order_id = ${orderId}`;
	const row = rows[0];
	return row
		? {
				carrier: row.carrier as Carrier,
				number: row.number,
				ref: row.ref,
				cost: row.cost === null ? null : toNumber(row.cost),
				createdAt: fromDbTime(row.createdAt),
				createdBy: row.createdBy,
			}
		: null;
};

export const getOrderForShipment = async (id: number) => {
	await ensureSiteTables();
	const order = await loadOrderRow(id);
	const { delivery, problem } = await resolveDelivery(order);
	return { order, delivery, problem };
};

export const getOrder = async (id: number): Promise<OrderDetails> => {
	const { order, delivery, problem } = await getOrderForShipment(id);
	const [items, history, shipment, tracking, options, payment] = await Promise.all([
		prisma.$queryRaw<
			Array<{
				productId: number;
				name: string;
				model: string;
				sku: string | null;
				image: string | null;
				stock: number | null;
				quantity: number;
				price: Prisma.Decimal;
				total: Prisma.Decimal;
			}>
		>`
			SELECT op.product_id AS productId, op.name, op.model, p.sku, p.image, p.quantity AS stock, op.quantity, op.price, op.total
			FROM ${T.order_product} op LEFT JOIN ${T.product} p ON p.product_id = op.product_id
			WHERE op.order_id = ${id} ORDER BY op.order_product_id`,
		prisma.$queryRaw<Array<{ date: Date; status: string | null; comment: string }>>`
			SELECT h.date_added AS date, st.name AS status, h.comment
			FROM ${T.order_history} h
			LEFT JOIN ${T.order_status} st ON st.order_status_id = h.order_status_id AND st.language_id = ${LANGUAGE_ID}
			WHERE h.order_id = ${id} ORDER BY h.order_history_id`,
		loadShipment(id),
		prisma.$queryRaw<Array<{ code: string; text: string; checkedAt: Date }>>`
			SELECT status_code AS code, status_text AS text, checked_at AS checkedAt FROM ${A.shipment_tracking} WHERE order_id = ${id}`,
		getOrderStatusOptions(),
		getOrderPayment(id, { paymentCode: order.paymentCode, paymentMethod: decodeText(order.paymentMethod), total: toNumber(order.total) }),
	]);
	const total = toNumber(order.total);
	return {
		id: toNumber(order.id),
		date: fromDbTime(order.date),
		statusId: toNumber(order.statusId),
		status: order.status ?? '—',
		firstname: decodeText(order.firstname),
		lastname: decodeText(order.lastname),
		telephone: order.telephone,
		email: order.email,
		comment: order.comment,
		total,
		paymentMethod: decodeText(order.paymentMethod),
		shippingMethod: decodeText(order.shippingMethod),
		shippingCity: decodeText(order.shippingCity),
		shippingAddress: decodeText(order.shippingAddress),
		items: items.map(item => ({
			productId: toNumber(item.productId),
			name: decodeText(item.name),
			model: decodeText(item.model),
			sku: (item.sku ?? '').trim(),
			image: imageUrl(item.image),
			stock: item.stock === null ? null : toNumber(item.stock),
			quantity: toNumber(item.quantity),
			price: toNumber(item.price),
			total: toNumber(item.total),
		})),
		history: history.map(item => ({ date: fromDbTime(item.date), status: item.status ?? '—', comment: item.comment })),
		delivery,
		deliveryProblem: problem,
		shipment,
		tracking: shipment && tracking[0] ? { code: tracking[0].code, text: tracking[0].text, checkedAt: fromDbTime(tracking[0].checkedAt) } : null,
		options,
		payment,
		defaults: delivery ? await defaultParams(delivery, total) : null,
	};
};
