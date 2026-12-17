/**
 * Оформлення замовлення: запис у таблиці OpenCart (order, order_product, order_total, order_history),
 * щоб замовлення з'являлися в адмінці магазину поруч з іншими.
 *
 * Таблиці OpenCart — MyISAM, транзакцій там немає. Тому записуємо по черзі,
 * а при помилці видаляємо вже записане й повертаємо списані залишки.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../prisma/lib/prisma';
import { decodeText } from './html';
import { getShopSettings } from './settings';
import { getCity, getDepartment } from './novaposhta';
import { getSiteSettings } from './siteSettings';
import { ensureSiteTables } from './schema';
import { getPublicShipping } from './shipping/settings';
import { getOrderStatusIds } from './admin/orderStatuses';
import { getPaymentSettings, getPublicPayments, isConfigured } from './payments/settings';
import { createPaymentRecord } from './payments/payments';
import { isOnline, PAYMENT_CODES, PAYMENT_METHOD_NAMES } from '@/shared/paymentLabels';
import type { PaymentMethod } from '@/types/payments';
import type { OrderRequest, OrderResult } from '@/types';
import { T, A } from '@/server/tables';

const LANGUAGE_ID = 1;
const STORE_ID = 0;
const CURRENCY_ID = 1; // UAH
const MAX_ITEMS = 100;
const MAX_QUANTITY = 999;

export class OrderError extends Error {
	constructor(
		message: string,
		public status = 400
	) {
		super(message);
	}
}

// ---------- перевірка даних форми ----------

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '');

// "+38 (067) 123-45-67", "0671234567", "380671234567" → "+380671234567"
export const normalizePhone = (value: unknown): string | null => {
	const digits = typeof value === 'string' ? value.replace(/\D/g, '') : '';
	if (/^380\d{9}$/.test(digits)) return `+${digits}`;
	if (/^0\d{9}$/.test(digits)) return `+38${digits}`;
	return null;
};

const NAME_PATTERN = /^[\p{L}][\p{L}' ʼ’-]*$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface ValidOrder {
	firstname: string;
	lastname: string;
	telephone: string;
	email: string;
	carrier: 'novaposhta' | 'ukrposhta';
	delivery: 'department' | 'courier';
	cityRef: string;
	upCity: string;
	upPostcode: string;
	departmentRef: string;
	address: string;
	comment: string;
	items: Map<number, number>; // id → кількість
}

const validate = (body: Partial<OrderRequest>): ValidOrder => {
	if (body.website) throw new OrderError('Не вдалося оформити замовлення'); // пастка для ботів

	const firstname = text(body.firstname, 32);
	const lastname = text(body.lastname, 32);
	if (!NAME_PATTERN.test(firstname)) throw new OrderError("Вкажіть ім'я");
	if (!NAME_PATTERN.test(lastname)) throw new OrderError('Вкажіть прізвище');

	const telephone = normalizePhone(body.telephone);
	if (!telephone) throw new OrderError('Вкажіть номер телефону у форматі +380XXXXXXXXX');

	const email = text(body.email, 96);
	if (email && !EMAIL_PATTERN.test(email)) throw new OrderError('Перевірте email');

	const carrier = body.carrier === 'ukrposhta' ? 'ukrposhta' : 'novaposhta';
	const delivery =
		carrier === 'ukrposhta' ? 'department' : body.delivery === 'courier' ? 'courier' : body.delivery === 'department' ? 'department' : null;
	if (!delivery) throw new OrderError('Оберіть спосіб доставки');

	const cityRef = carrier === 'novaposhta' ? text(body.cityRef, 36) : '';
	const departmentRef = carrier === 'novaposhta' ? text(body.departmentRef, 36) : '';
	const address = carrier === 'novaposhta' ? text(body.address, 128) : '';
	const upCity = carrier === 'ukrposhta' ? text(body.upCity, 100) : '';
	const upPostcode = carrier === 'ukrposhta' ? text(body.upPostcode, 10).replace(/\s/g, '') : '';
	if (carrier === 'novaposhta') {
		if (!cityRef) throw new OrderError('Оберіть місто');
		if (delivery === 'department' && !departmentRef) throw new OrderError('Оберіть відділення Нової Пошти');
		if (delivery === 'courier' && address.length < 5) throw new OrderError('Вкажіть адресу доставки: вулицю, будинок, квартиру');
	} else {
		if (upCity.length < 2) throw new OrderError('Вкажіть населений пункт');
		if (!/^\d{5}$/.test(upPostcode)) throw new OrderError('Вкажіть індекс відділення Укрпошти — 5 цифр');
	}

	if (!Array.isArray(body.items) || body.items.length === 0) throw new OrderError('Кошик порожній');
	if (body.items.length > MAX_ITEMS) throw new OrderError('Забагато товарів в одному замовленні');

	const items = new Map<number, number>();
	for (const item of body.items) {
		const id = Number(item?.id);
		const quantity = Number(item?.quantity);
		if (!Number.isInteger(id) || id < 1 || !Number.isInteger(quantity) || quantity < 1) {
			throw new OrderError('Некоректний товар у кошику');
		}
		items.set(id, Math.min((items.get(id) ?? 0) + quantity, MAX_QUANTITY));
	}

	const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1000) : '';

	return { firstname, lastname, telephone, email, carrier, delivery, cityRef, upCity, upPostcode, departmentRef, address, comment, items };
};

// ---------- товари з бази ----------

interface DbProduct {
	id: number;
	name: string;
	model: string;
	sku: string;
	price: number;
	quantity: number;
	minimum: number;
	subtract: boolean;
}

const loadProducts = async (ids: number[]): Promise<Map<number, DbProduct>> => {
	const rows = await prisma.$queryRaw<
		Array<{
			id: number;
			name: string;
			model: string;
			sku: string;
			price: Prisma.Decimal;
			quantity: number;
			minimum: number;
			subtract: number | boolean;
		}>
	>`
		SELECT p.product_id AS id, pd.name, p.model, p.sku, p.price, p.quantity, p.minimum, p.subtract
		FROM ${T.product} p
		JOIN ${T.product_description} pd ON pd.product_id = p.product_id AND pd.language_id = ${LANGUAGE_ID}
		WHERE p.product_id IN (${Prisma.join(ids)}) AND p.status = 1`;

	return new Map(
		rows.map(row => [
			Number(row.id),
			{
				id: Number(row.id),
				name: decodeText(row.name),
				model: decodeText(row.model),
				sku: row.sku.trim(),
				price: Number(row.price),
				quantity: Number(row.quantity),
				minimum: Math.max(1, Number(row.minimum)),
				subtract: Boolean(Number(row.subtract)),
			},
		])
	);
};

// Область НП → зона OpenCart: «Київська» → «Київська область», місто Київ — окрема зона
const findZone = async (cityName: string, area: string, countryId: number, fallbackId: number) => {
	const name = cityName === 'Київ' ? 'Київ' : `${area} область`;
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
		SELECT zone_id AS id, name FROM ${T.zone} WHERE country_id = ${countryId} AND name = ${name} LIMIT 1`;
	return rows[0] ? { id: Number(rows[0].id), name: rows[0].name } : { id: fallbackId, name };
};

// ---------- створення замовлення ----------

export interface RequestMeta {
	ip: string;
	forwardedIp: string;
	userAgent: string;
	acceptLanguage: string;
	storeUrl: string;
}

export const createOrder = async (body: Partial<OrderRequest>, meta: RequestMeta): Promise<OrderResult> => {
	const order = validate(body);
	const settings = await getShopSettings();

	// Ціни, назви й наявність — тільки з бази, не з браузера
	const products = await loadProducts([...order.items.keys()]);
	const lines = [...order.items.entries()].map(([id, quantity]) => {
		const product = products.get(id);
		if (!product) throw new OrderError('Деякі товари з кошика більше не продаються. Оновіть кошик.', 409);
		if (product.price <= 0) throw new OrderError(`Ціну товару «${product.name}» уточнюйте у менеджера`, 409);
		if (quantity < product.minimum) {
			throw new OrderError(`Мінімальна кількість для «${product.name}» — ${product.minimum} шт.`, 409);
		}
		if (!settings.stockCheckout && product.quantity < quantity) {
			throw new OrderError(
				product.quantity > 0
					? `Товару «${product.name}» на складі менше, ніж ${quantity} шт. Зменште кількість.`
					: `Товару «${product.name}» немає в наявності. Видаліть його з кошика.`,
				409
			);
		}
		return { product, quantity, total: product.price * quantity };
	});

	const total = lines.reduce((sum, line) => sum + line.total, 0);
	const site = await getSiteSettings();
	if (total < site.minOrderSum) throw new OrderError(`Мінімальна сума замовлення — ${site.minOrderSum} грн`);

	const available = await getPublicShipping();
	if (!available[order.carrier]) throw new OrderError('Ця служба доставки зараз недоступна. Оберіть іншу.');
	// Спосіб оплати — лише з доступних покупцям; без вибору — переказ за реквізитами
	const payments = await getPublicPayments();
	const requested = typeof body.paymentMethod === 'string' ? body.paymentMethod : 'transfer';
	const payment = payments.find(option => option.method === requested);
	if (!payment) throw new OrderError('Цей спосіб оплати зараз недоступний. Оберіть інший.');
	const paymentMethodKey: PaymentMethod = payment.method;
	// Автоматичний чек — лише для замовлень, оформлених після ввімкнення цієї опції, і лише для онлайн-оплати
	const paymentSettings = await getPaymentSettings();
	const autoReceipt =
		isOnline(paymentMethodKey) &&
		paymentSettings.checkbox.enabled &&
		paymentSettings.checkbox.autoReceipts &&
		isConfigured(paymentSettings, 'checkbox');
	await ensureSiteTables();

	// Дані доставки: для order — назви, для app_order_delivery — ще й ідентифікатори служби (потрібні для ЕН)
	let shippingAddress = order.address;
	let cityName: string;
	let postcode = '';
	let zone: { id: number; name: string };
	let shippingMethod: string;
	let shippingCode: string;
	let deliveryRow: { service: string; cityRef: string; area: string; warehouseRef: string; warehouseName: string };
	if (order.carrier === 'novaposhta') {
		const city = await getCity(order.cityRef);
		if (!city) throw new OrderError('Місто не знайдено. Оберіть його зі списку.');
		let warehouseName = '';
		if (order.delivery === 'department') {
			const department = await getDepartment(order.departmentRef, city.ref);
			if (!department) throw new OrderError('Відділення не знайдено. Оберіть його зі списку.');
			warehouseName = department.name;
			shippingAddress = department.name.slice(0, 128);
		}
		cityName = city.name.slice(0, 128);
		zone = await findZone(city.name, city.area, settings.countryId, settings.zoneId);
		shippingMethod = order.delivery === 'department' ? 'Нова Пошта: у відділення' : 'Нова Пошта: кур`єром';
		shippingCode = order.delivery === 'department' ? 'novaposhta.department' : 'novaposhta.doors';
		deliveryRow = {
			service: order.delivery === 'department' ? 'warehouse' : 'courier',
			cityRef: city.ref,
			area: city.area,
			warehouseRef: order.departmentRef,
			warehouseName,
		};
	} else {
		cityName = order.upCity.slice(0, 128);
		postcode = order.upPostcode;
		shippingAddress = `Відділення Укрпошти ${postcode}`;
		zone = { id: settings.zoneId, name: '' };
		shippingMethod = 'Укрпошта: у відділення';
		shippingCode = 'ukrposhta.warehouse';
		deliveryRow = { service: 'warehouse', cityRef: '', area: '', warehouseRef: '', warehouseName: '' };
	}
	const paymentMethod = PAYMENT_METHOD_NAMES[paymentMethodKey];
	// Нове замовлення — статус «Нове» з адмінки сайту
	const newStatusId = (await getOrderStatusIds()).new;

	return prisma.$transaction(
		async tx => {
			// Взаємодія в межах $transaction гарантує одне з'єднання — потрібно для LAST_INSERT_ID()
			await tx.$executeRaw`
				INSERT INTO ${T.order} SET
					invoice_no = 0, invoice_prefix = ${settings.invoicePrefix}, novaposhta_cn_number = '', novaposhta_cn_ref = '',
					store_id = ${STORE_ID}, store_name = ${site.companyName.slice(0, 64)}, store_url = ${meta.storeUrl},
					customer_id = 0, customer_group_id = ${settings.customerGroupId},
					firstname = ${order.firstname}, lastname = ${order.lastname}, email = ${order.email},
					telephone = ${order.telephone}, fax = '', custom_field = '[]',
					payment_firstname = ${order.firstname}, payment_lastname = ${order.lastname}, payment_company = '',
					payment_address_1 = ${shippingAddress}, payment_address_2 = '', payment_city = ${cityName},
					payment_postcode = ${postcode}, payment_country = 'Україна', payment_country_id = ${settings.countryId},
					payment_zone = ${zone.name}, payment_zone_id = ${zone.id}, payment_address_format = '',
					payment_custom_field = '[]', payment_method = ${paymentMethod}, payment_code = ${PAYMENT_CODES[paymentMethodKey]},
					shipping_firstname = ${order.firstname}, shipping_lastname = ${order.lastname}, shipping_company = '',
					shipping_address_1 = ${shippingAddress}, shipping_address_2 = '', shipping_city = ${cityName},
					shipping_postcode = ${postcode}, shipping_country = 'Україна', shipping_country_id = ${settings.countryId},
					shipping_zone = ${zone.name}, shipping_zone_id = ${zone.id}, shipping_address_format = '',
					shipping_custom_field = '[]', shipping_method = ${shippingMethod}, shipping_code = ${shippingCode},
					comment = ${order.comment}, total = ${total}, order_status_id = ${newStatusId},
					affiliate_id = 0, commission = 0, marketing_id = 0, tracking = '',
					language_id = ${LANGUAGE_ID}, currency_id = ${CURRENCY_ID}, currency_code = ${settings.currencyCode},
					currency_value = 1, ip = ${meta.ip}, forwarded_ip = ${meta.forwardedIp},
					user_agent = ${meta.userAgent}, accept_language = ${meta.acceptLanguage},
					date_added = NOW(), date_modified = NOW()`;

			const [{ id }] = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
			const orderId = Number(id);
			const subtracted: Array<{ id: number; quantity: number }> = [];
			let paymentToken = '';

			try {
				await tx.$executeRaw`
					INSERT INTO ${A.order_delivery} (order_id, carrier, service, city_ref, city_name, area, warehouse_ref, warehouse_name, address, postcode)
					VALUES (${orderId}, ${order.carrier}, ${deliveryRow.service}, ${deliveryRow.cityRef}, ${cityName}, ${deliveryRow.area},
						${deliveryRow.warehouseRef}, ${deliveryRow.warehouseName.slice(0, 255)}, ${order.address}, ${postcode})`;

				for (const { product, quantity, total: lineTotal } of lines) {
					await tx.$executeRaw`
						INSERT INTO ${T.order_product} SET order_id = ${orderId}, product_id = ${product.id},
							name = ${product.name.slice(0, 255)}, model = ${product.model.slice(0, 64)}, quantity = ${quantity},
							price = ${product.price}, total = ${lineTotal}, tax = 0, reward = 0`;
				}

				await tx.$executeRaw`
					INSERT INTO ${T.order_total} (order_id, code, title, value, sort_order) VALUES
						(${orderId}, 'sub_total', 'Разом', ${total}, 1),
						(${orderId}, 'total', 'Всього до сплати', ${total}, 9)`;

				await tx.$executeRaw`
					INSERT INTO ${T.order_history} SET order_id = ${orderId}, order_status_id = ${newStatusId},
						notify = 0, comment = ${`Замовлення з сайту ${site.companyName}. Оплата: ${paymentMethod}.`}, date_added = NOW()`;

				// Після підтвердження замовлення списуємо залишки всіх товарів (до наступного оновлення прайсу).
				// Умова в UPDATE захищає від продажу більшого, ніж є, якщо два покупці замовляють одночасно.
				for (const { product, quantity } of lines) {
					const updated = settings.stockCheckout
						? await tx.$executeRaw`UPDATE ${T.product} SET quantity = quantity - ${quantity} WHERE product_id = ${product.id}`
						: await tx.$executeRaw`
							UPDATE ${T.product} SET quantity = quantity - ${quantity}
							WHERE product_id = ${product.id} AND quantity >= ${quantity}`;
					if (updated === 0) {
						throw new OrderError(`Товар «${product.name}» щойно закінчився. Оновіть кошик.`, 409);
					}
					subtracted.push({ id: product.id, quantity });
				}
				// Запам'ятовуємо списане — при скасуванні замовлення повернеться саме це
				await tx.$executeRaw`
					INSERT INTO ${A.order_stock} (order_id, product_id, quantity)
					VALUES ${Prisma.join(subtracted.map(item => Prisma.sql`(${orderId}, ${item.id}, ${item.quantity})`))}`;

				paymentToken = await createPaymentRecord(tx, orderId, paymentMethodKey, total, autoReceipt);
			} catch (error) {
				// MyISAM не відкочує зміни сам — прибираємо частково записане замовлення
				for (const item of subtracted) {
					await tx.$executeRaw`UPDATE ${T.product} SET quantity = quantity + ${item.quantity} WHERE product_id = ${item.id}`;
				}
				await tx.$executeRaw`DELETE FROM ${A.order_stock} WHERE order_id = ${orderId}`;
				await tx.$executeRaw`DELETE FROM ${A.order_payment} WHERE order_id = ${orderId}`;
				await tx.$executeRaw`DELETE FROM ${A.order_delivery} WHERE order_id = ${orderId}`;
				await tx.$executeRaw`DELETE FROM ${T.order_product} WHERE order_id = ${orderId}`;
				await tx.$executeRaw`DELETE FROM ${T.order_total} WHERE order_id = ${orderId}`;
				await tx.$executeRaw`DELETE FROM ${T.order_history} WHERE order_id = ${orderId}`;
				await tx.$executeRaw`DELETE FROM ${T.order} WHERE order_id = ${orderId}`;
				throw error;
			}

			return {
				orderId,
				total,
				payment: { method: paymentMethodKey, token: paymentToken, online: isOnline(paymentMethodKey) },
				items: lines.map(({ product, quantity, total: lineTotal }) => ({
					id: product.id,
					name: product.name,
					sku: product.sku,
					quantity,
					price: product.price,
					total: lineTotal,
				})),
			};
		},
		{ timeout: 20000, maxWait: 10000 }
	);
};
