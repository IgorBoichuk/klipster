// Замовлення в адмінці
import type { Carrier, OrderDelivery, OrderShipment, ShipmentParams } from './shipping';
import type { OrderPayment, PaymentMethod, PaymentStatus } from './payments';

export type OrderStatusKey = 'new' | 'awaitingPayment' | 'accepted' | 'awaitingPickup' | 'shipped' | 'completed' | 'cancelled';

export interface OrderStatusOption {
	id: number;
	key: OrderStatusKey;
	name: string;
	auto: boolean; // ставиться автоматично (ЕН, відстеження), але можна й вручну
}

export interface OrderListItem {
	id: number;
	date: string;
	customer: string;
	telephone: string;
	total: number;
	statusId: number;
	status: string;
	carrier: Carrier | null;
	shipmentNumber: string | null;
	payment: { method: PaymentMethod | 'other'; methodName: string; status: PaymentStatus };
}

export interface OrderFilter {
	query: string;
	statusId: number;
	paymentStatus: PaymentStatus | '';
	carrier: Carrier | 'none' | '';
	dateFrom: string; // YYYY-MM-DD
	dateTo: string;
}

export interface OrderList {
	items: OrderListItem[];
	total: number;
	page: number;
	pages: number;
	statuses: Array<{ id: number; name: string }>; // для фільтра: статуси сайту, потім решта з OpenCart
	options: OrderStatusOption[]; // статуси, які можна встановити
}

export interface OrderDetails {
	id: number;
	date: string;
	statusId: number;
	status: string;
	firstname: string;
	lastname: string;
	telephone: string;
	email: string;
	comment: string;
	total: number;
	paymentMethod: string;
	shippingMethod: string;
	shippingCity: string;
	shippingAddress: string;
	items: Array<{
		productId: number;
		name: string;
		model: string;
		sku: string;
		image: string | null;
		stock: number | null;
		quantity: number;
		price: number;
		total: number;
	}>;
	history: Array<{ date: string; status: string; comment: string }>;
	delivery: OrderDelivery | null;
	deliveryProblem: string | null; // чому не вдалося визначити доставку для ЕН
	shipment: OrderShipment | null;
	tracking: { code: string; text: string; checkedAt: string } | null; // останній стан доставки зі служби
	options: OrderStatusOption[];
	payment: OrderPayment;
	defaults: ShipmentParams | null; // параметри ЕН за замовчуванням
}
