import type { NextApiRequest, NextApiResponse } from 'next';
import { authenticate, clientIp, createSession, isSameOrigin, sessionCookie } from '@/server/adminAuth';

// Не більше 10 невдалих спроб з однієї IP за 15 хвилин
const MAX_FAILURES = 10;
const WINDOW = 15 * 60 * 1000;
const failures = new Map<string, number[]>();

const recentFailures = (ip: string) => {
	const now = Date.now();
	const times = (failures.get(ip) ?? []).filter(time => now - time < WINDOW);
	failures.set(ip, times);
	return times;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	res.setHeader('Cache-Control', 'no-store');
	if (req.method !== 'POST') {
		res.setHeader('Allow', 'POST');
		return res.status(405).json({ error: 'Method not allowed' });
	}
	if (!isSameOrigin(req)) return res.status(403).json({ error: 'Запит відхилено' });

	const ip = clientIp(req);
	if (recentFailures(ip).length >= MAX_FAILURES) {
		return res.status(429).json({ error: 'Забагато невдалих спроб. Спробуйте через 15 хвилин.' });
	}

	try {
		const login = typeof req.body?.login === 'string' ? req.body.login.trim().slice(0, 50) : '';
		const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
		const user = login && password ? await authenticate(login, password) : null;
		if (!user) {
			failures.get(ip)?.push(Date.now());
			return res.status(401).json({ error: 'Невірний логін або пароль' });
		}

		failures.delete(ip);
		res.setHeader('Set-Cookie', sessionCookie(await createSession(user.id, ip)));
		res.status(200).json({ mustChangePassword: user.mustChangePassword });
	} catch (error) {
		console.error('Admin login failed:', error);
		res.status(500).json({ error: 'Помилка сервера. Спробуйте ще раз.' });
	}
}
