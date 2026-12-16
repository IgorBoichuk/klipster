import type { NextApiRequest, NextApiResponse } from 'next';
import { startPayment } from '@/server/payments/payments';
import { PaymentError } from '@/server/payments/provider';
import { requestBase } from '@/server/payments/requestBase';

// POST {orderId, token} — повторний перехід до онлайн-оплати (якщо перша спроба не вдалася)
const RATE_LIMIT = 10;
const RATE_WINDOW = 10 * 60 * 1000;
const recent = new Map<string, number[]>();

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	res.setHeader('Cache-Control', 'no-store');
	if (req.method !== 'POST') {
		res.setHeader('Allow', 'POST');
		return res.status(405).json({ error: 'Method not allowed' });
	}
	const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0].trim();
	const now = Date.now();
	const times = (recent.get(ip) ?? []).filter(time => now - time < RATE_WINDOW);
	if (times.length >= RATE_LIMIT) return res.status(429).json({ error: 'Забагато спроб. Спробуйте за кілька хвилин.' });
	recent.set(ip, [...times, now]);

	const orderId = Number(req.body?.orderId);
	const token = typeof req.body?.token === 'string' ? req.body.token : '';
	if (!Number.isInteger(orderId) || orderId < 1 || !/^[0-9a-f]{32}$/.test(token)) return res.status(400).json({ error: 'Невірне посилання на оплату' });
	try {
		res.status(200).json(await startPayment(orderId, token, requestBase(req)));
	} catch (error) {
		if (error instanceof PaymentError) return res.status(error.status).json({ error: error.message });
		console.error('Payment start failed:', error);
		res.status(500).json({ error: 'Не вдалося перейти до оплати. Спробуйте ще раз.' });
	}
}
