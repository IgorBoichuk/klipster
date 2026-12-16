import type { NextApiRequest, NextApiResponse } from 'next';
import { handleCallback } from '@/server/payments/payments';
import { PaymentError } from '@/server/payments/provider';
import { isOnline } from '@/shared/paymentLabels';
import { firstParam } from '@/server/http';

// Повідомлення платіжних сервісів про стан оплати. Підпис перевіряється над сирим тілом, тому розбір тіла вимкнено
export const config = { api: { bodyParser: false } };

const MAX_BODY = 256 * 1024;

const readBody = (req: NextApiRequest) =>
	new Promise<Buffer>((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on('data', (chunk: Buffer) => {
			size += chunk.length;
			if (size > MAX_BODY) {
				reject(new PaymentError('Завелике тіло запиту', 413));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => resolve(Buffer.concat(chunks)));
		req.on('error', reject);
	});

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	if (req.method !== 'POST') {
		res.setHeader('Allow', 'POST');
		return res.status(405).json({ error: 'Method not allowed' });
	}
	const provider = firstParam(req.query.provider) ?? '';
	if (!isOnline(provider)) return res.status(404).json({ error: 'Not found' });
	try {
		const response = await handleCallback(provider, await readBody(req), req.headers);
		res.status(200).json(response ?? { ok: true });
	} catch (error) {
		if (error instanceof PaymentError) {
			console.warn(`Payment callback ${provider} rejected: ${error.message}`);
			return res.status(error.status).json({ error: error.message });
		}
		console.error(`Payment callback ${provider} failed:`, error);
		// 500 — сервіс повторить повідомлення пізніше
		res.status(500).json({ error: 'Internal error' });
	}
}
