/** Електронні накладні для замовлень: створення в кабінеті служби, видалення, друк */
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { getOrderForShipment, loadShipment } from '../admin/orders';
import { advanceOrderStatus, getOrderStatusIds, setOrderStatus } from '../admin/orderStatuses';
import { decodeText } from '../html';
import { getShippingSettings } from './settings';
import { createNpDocument, deleteNpDocument, fetchNpPrintForm } from './novaposhtaApi';
import { createShipment as createUpShipment, deleteShipment as deleteUpShipment, fetchSticker } from './ukrposhtaApi';
import type { OrderShipment, Payer, ShipmentParams } from '@/types/shipping';
import { T, A } from '@/server/tables';

// Захист від подвійного натискання: одна ЕН на замовлення одночасно
const locks = globalThis as unknown as { storeShipmentLocks?: Set<number> };
const inProgress = (locks.storeShipmentLocks ??= new Set<number>());

const num = (value: unknown, field: string, min: number, max: number) => {
	const parsed = Number(String(value ?? '').replace(',', '.'));
	if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new AdminError(`Невірне значення «${field}» (від ${min} до ${max})`);
	return parsed;
};
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '');

const parseParams = (body: Record<string, unknown>, carrier: 'novaposhta' | 'ukrposhta'): ShipmentParams => {
	const isNp = carrier === 'novaposhta';
	const description = text(body.description, 100);
	if (!description) throw new AdminError('Вкажіть опис вантажу');
	return {
		payer: (body.payer === 'Sender' ? 'Sender' : 'Recipient') as Payer,
		weight: isNp ? num(body.weight, 'Вага, кг', 0.1, 1000) : num(body.weight, 'Вага, г', 10, 30000),
		length: num(body.length, 'Довжина', 1, isNp ? 300 : 120),
		width: num(body.width, 'Ширина', 1, isNp ? 300 : 70),
		height: num(body.height, 'Висота', 1, isNp ? 300 : 70),
		declaredPrice: num(body.declaredPrice, 'Оголошена вартість', 0, 10_000_000),
		description,
		street: text(body.street, 100),
		house: text(body.house, 20),
		flat: text(body.flat, 20),
		postcode: text(body.postcode, 5),
		middleName: text(body.middleName, 50),
	};
};

/** Телефон замовлення → 380XXXXXXXXX */
const phoneOf = (telephone: string) => {
	const digits = telephone.replace(/\D/g, '');
	if (/^380\d{9}$/.test(digits)) return digits;
	if (/^0\d{9}$/.test(digits)) return `38${digits}`;
	throw new AdminError(`Невірний телефон у замовленні: ${telephone}`);
};

export const createOrderShipment = async (orderId: number, body: Record<string, unknown>, user: string): Promise<OrderShipment> => {
	if (inProgress.has(orderId)) throw new AdminError('ЕН для цього замовлення вже створюється', 409);
	inProgress.add(orderId);
	try {
		if (await loadShipment(orderId)) throw new AdminError('Для замовлення вже є ЕН. Щоб створити нову, спершу видаліть поточну.', 409);
		const { order, delivery, problem } = await getOrderForShipment(orderId);
		if (!delivery) throw new AdminError(problem ?? 'Не вдалося визначити доставку замовлення');
		const params = parseParams(body, delivery.carrier);
		const settings = await getShippingSettings();
		const firstName = decodeText(order.firstname);
		const lastName = decodeText(order.lastname);
		const phone = phoneOf(order.telephone);

		let created: { number: string; ref: string; cost: number | null };
		if (delivery.carrier === 'novaposhta') {
			if (delivery.service === 'warehouse' && (!delivery.cityRef || !delivery.warehouseRef))
				throw new AdminError('У замовленні немає відділення Нової Пошти');
			if (delivery.service === 'courier' && !delivery.cityName) throw new AdminError('У замовленні немає міста доставки');
			created = await createNpDocument(
				settings.novaposhta,
				{
					firstName,
					lastName,
					phone,
					service: delivery.service,
					cityRef: delivery.cityRef,
					cityName: delivery.cityName,
					area: delivery.area,
					warehouseRef: delivery.warehouseRef,
					street: params.street ?? '',
					house: params.house ?? '',
					flat: params.flat ?? '',
				},
				params
			);
		} else {
			const postcode = params.postcode || delivery.postcode;
			if (!/^\d{5}$/.test(postcode)) throw new AdminError('Вкажіть індекс відділення Укрпошти (5 цифр)');
			created = await createUpShipment(
				settings.ukrposhta,
				{ firstName, lastName, middleName: params.middleName ?? '', phone, postcode, city: delivery.cityName },
				params
			);
		}

		await prisma.$executeRaw`
			INSERT INTO ${A.order_shipment} (order_id, carrier, number, ref, cost, created_at, created_by)
			VALUES (${orderId}, ${delivery.carrier}, ${created.number}, ${created.ref}, ${created.cost}, NOW(), ${user})`;
		// Номер ЕН Нової Пошти — і в поля модуля OpenCart, щоб він бачив накладну
		if (delivery.carrier === 'novaposhta') {
			await prisma.$executeRaw`
				UPDATE ${T.order} SET novaposhta_cn_number = ${created.number}, novaposhta_cn_ref = ${created.ref}, date_modified = NOW()
				WHERE order_id = ${orderId}`;
		}
		const carrierName = delivery.carrier === 'novaposhta' ? 'Нова Пошта' : 'Укрпошта';
		await advanceOrderStatus(orderId, 'awaitingPickup', `Створено ЕН ${carrierName} № ${created.number}`);
		return (await loadShipment(orderId))!;
	} finally {
		inProgress.delete(orderId);
	}
};

export const deleteOrderShipment = async (orderId: number) => {
	const shipment = await loadShipment(orderId);
	if (!shipment) throw new AdminError('Для замовлення немає ЕН', 404);
	const settings = await getShippingSettings();
	if (shipment.carrier === 'novaposhta') await deleteNpDocument(settings.novaposhta.apiKey, shipment.ref);
	else await deleteUpShipment(settings.ukrposhta, shipment.ref);
	await prisma.$executeRaw`DELETE FROM ${A.order_shipment} WHERE order_id = ${orderId}`;
	await prisma.$executeRaw`DELETE FROM ${A.shipment_tracking} WHERE order_id = ${orderId}`;
	// ЕН видалено до передачі перевізнику — замовлення повертається у «Прийнято»
	const ids = await getOrderStatusIds();
	const [order] = await prisma.$queryRaw<Array<{ statusId: number }>>`SELECT order_status_id AS statusId FROM ${T.order} WHERE order_id = ${orderId}`;
	if (order && Number(order.statusId) === ids.awaitingPickup) await setOrderStatus(orderId, ids.accepted, `ЕН № ${shipment.number} видалено`);
	if (shipment.carrier === 'novaposhta') {
		await prisma.$executeRaw`
			UPDATE ${T.order} SET novaposhta_cn_number = '', novaposhta_cn_ref = '' WHERE order_id = ${orderId} AND novaposhta_cn_ref = ${shipment.ref}`;
	}
};

/** PDF для друку: накладна / маркування НП або ярлик Укрпошти */
export const getShipmentLabel = async (orderId: number, kind: 'document' | 'marking') => {
	const shipment = await loadShipment(orderId);
	if (!shipment) throw new AdminError('Для замовлення немає ЕН', 404);
	const settings = await getShippingSettings();
	const data =
		shipment.carrier === 'novaposhta'
			? await fetchNpPrintForm(settings.novaposhta.apiKey, shipment.ref, kind)
			: await fetchSticker(settings.ukrposhta, shipment.ref);
	return { data, fileName: `${shipment.carrier === 'novaposhta' ? 'EN' : 'UP'}-${shipment.number}.pdf` };
};
