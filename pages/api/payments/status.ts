import type { NextApiRequest, NextApiResponse } from 'next';
import { getPublicPaymentState } from '@/server/payments/payments';
import { PaymentError } from '@/server/payments/provider';
import { firstParam } from '@/server/http';

// GET ?order=&t= — стан оплати для покупця (сторінка повернення з платіжного сервісу)
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	res.setHeader('Cache-Control', 'no-store');
	if (req.method !== 'GET') {
		res.setHeader('Allow', 'GET');
		return res.status(405).json({ error: 'Method not allowed' });
	}
	const orderId = Number(firstParam(req.query.order));
	const token = firstParam(req.query.t) ?? '';
	if (!Number.isInteger(orderId) || orderId < 1 || !/^[0-9a-f]{32}$/.test(token)) return res.status(400).json({ error: 'Невірне посилання' });
	try {
		res.status(200).json(await getPublicPaymentState(orderId, token));
	} catch (error) {
		if (error instanceof PaymentError) return res.status(error.status).json({ error: error.message });
		console.error('Payment status failed:', error);
		res.status(500).json({ error: 'Не вдалося отримати стан оплати' });
	}
}
