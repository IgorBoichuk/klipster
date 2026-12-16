import type { NextApiRequest, NextApiResponse } from 'next';
import { createOrder, OrderError } from '@/server/orders';
import { startPayment } from '@/server/payments/payments';
import { requestBase } from '@/server/payments/requestBase';
import { PaymentError } from '@/server/payments/provider';

// Не більше 5 замовлень з однієї IP за 10 хвилин — захист від спаму
const RATE_LIMIT = 5;
const RATE_WINDOW = 10 * 60 * 1000;
const recentOrders = new Map<string, number[]>();

const isRateLimited = (ip: string) => {
	const now = Date.now();
	const times = (recentOrders.get(ip) ?? []).filter(time => now - time < RATE_WINDOW);
	recentOrders.set(ip, times);
	return times.length >= RATE_LIMIT;
};

const header = (req: NextApiRequest, name: string) => {
	const value = req.headers[name];
	return (Array.isArray(value) ? value[0] : value) ?? '';
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	res.setHeader('Cache-Control', 'no-store');
	if (req.method !== 'POST') {
		res.setHeader('Allow', 'POST');
		return res.status(405).json({ error: 'Method not allowed' });
	}

	const forwardedIp = header(req, 'x-forwarded-for').split(',')[0].trim();
	const ip = (forwardedIp || req.socket.remoteAddress || '').slice(0, 40);

	if (isRateLimited(ip)) {
		return res.status(429).json({ error: 'Забагато замовлень за короткий час. Спробуйте пізніше або зателефонуйте нам.' });
	}

	try {
		const host = header(req, 'x-forwarded-host') || header(req, 'host');
		const protocol = header(req, 'x-forwarded-proto') || 'http';
		const result = await createOrder(req.body ?? {}, {
			ip,
			forwardedIp: forwardedIp.slice(0, 40),
			userAgent: header(req, 'user-agent').slice(0, 255),
			acceptLanguage: header(req, 'accept-language').slice(0, 255),
			storeUrl: (process.env.SITE_URL || `${protocol}://${host}/`).slice(0, 255),
		});

		recentOrders.get(ip)?.push(Date.now());
		// Онлайн-оплата: одразу створюємо платіж у сервісі. Якщо не вийшло — замовлення все одно прийняте,
		// покупець зможе спробувати ще раз або оплатити за реквізитами
		if (result.payment.online) {
			try {
				result.payUrl = (await startPayment(result.orderId, result.payment.token, requestBase(req))).url;
			} catch (error) {
				console.error(`Payment start for order ${result.orderId} failed:`, error);
				result.payError = error instanceof PaymentError ? error.message : 'Не вдалося перейти до оплати';
			}
		}
		res.status(201).json(result);
	} catch (error) {
		if (error instanceof OrderError) {
			return res.status(error.status).json({ error: error.message });
		}
		console.error('Order failed:', error);
		res.status(500).json({ error: 'Не вдалося оформити замовлення. Спробуйте ще раз або зателефонуйте нам.' });
	}
}
