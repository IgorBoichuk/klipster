// Назви способів і статусів оплати — спільні для сервера, адмінки й сайту
import type { OnlineProvider, PaymentMethod, PaymentStatus } from '@/types/payments';

export const ONLINE_PROVIDERS: OnlineProvider[] = ['liqpay', 'wayforpay', 'monobank', 'rozetkapay'];

export const isOnline = (method: string): method is OnlineProvider => (ONLINE_PROVIDERS as string[]).includes(method);

export const PAYMENT_METHOD_NAMES: Record<PaymentMethod, string> = {
	liqpay: 'LiqPay',
	wayforpay: 'WayForPay',
	monobank: 'plata by mono',
	rozetkapay: 'RozetkaPay',
	transfer: 'Оплата за реквізитами',
	cod: 'Оплата при отриманні',
};

/** Порядок у списках */
export const PAYMENT_METHODS: PaymentMethod[] = ['transfer', ...ONLINE_PROVIDERS, 'cod'];

/** payment_code в oc_order — як у модулях OpenCart, щоб старі й нові замовлення читалися однаково */
export const PAYMENT_CODES: Record<PaymentMethod, string> = {
	liqpay: 'liqpay',
	wayforpay: 'wayforpay',
	monobank: 'mono',
	rozetkapay: 'rozetkapay',
	transfer: 'bank_transfer',
	cod: 'cod',
};

export const methodFromCode = (code: string): PaymentMethod | null =>
	(Object.keys(PAYMENT_CODES) as PaymentMethod[]).find(method => PAYMENT_CODES[method] === code) ?? null;

export const PAYMENT_STATUS_NAMES: Record<PaymentStatus, string> = {
	unpaid: 'Не оплачено',
	pending: 'Очікує оплати',
	failed: 'Оплата не пройшла',
	paid: 'Оплачено',
	refunded: 'Кошти повернено',
};

export const PAYMENT_STATUSES: PaymentStatus[] = ['unpaid', 'pending', 'paid', 'failed', 'refunded'];

/** Червоний — не оплачено, жовтий — очікує оплати, зелений — оплачено */
export const PAYMENT_STATUS_TONE: Record<PaymentStatus, string> = {
	unpaid: 'border-red-300 bg-red-100 text-red-800',
	failed: 'border-red-300 bg-red-100 text-red-800',
	refunded: 'border-red-300 bg-red-100 text-red-800',
	pending: 'border-amber-300 bg-amber-100 text-amber-900',
	paid: 'border-green-300 bg-green-100 text-green-800',
};
