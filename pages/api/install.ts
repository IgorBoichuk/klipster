import type { NextApiRequest, NextApiResponse } from 'next';
import { AdminError, isSameOrigin } from '@/server/adminAuth';
import { isInstalled } from '@/server/config';
import { checkDatabase, checkServer, ensureNotInstalled, parseDbInput, runInstall } from '@/server/install/install';
import { startServices } from '@/server/startup';

/**
 * Майстер установки (/install). Доступний, лише поки магазин не встановлено.
 *   GET                       — стан: чи встановлено, перевірка сервера
 *   POST { action: 'check' }  — перевірка підключення до бази і наявних таблиць
 *   POST { action: 'install'} — установка
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	res.setHeader('Cache-Control', 'no-store');
	try {
		if (req.method === 'GET') {
			return res.status(200).json({ installed: isInstalled(), server: isInstalled() ? null : checkServer() });
		}
		if (req.method !== 'POST') {
			res.setHeader('Allow', 'GET, POST');
			return res.status(405).json({ error: 'Method not allowed' });
		}
		if (!isSameOrigin(req)) return res.status(403).json({ error: 'Запит відхилено' });
		ensureNotInstalled();

		const body = (req.body ?? {}) as Record<string, unknown>;
		const db = parseDbInput((body.db ?? {}) as Record<string, unknown>);
		if (body.action === 'check') return res.status(200).json(await checkDatabase(db));
		if (body.action === 'install') {
			const server = checkServer();
			if (!server.storage.ok) throw new AdminError(`Немає прав на запис у папку ${server.storage.path}`);
			const result = await runInstall(db, body);
			// Фонові задачі — після установки; їх збій не скасовує вже виконану установку
			await startServices().catch(error => console.error('Background services failed to start:', error));
			return res.status(200).json(result);
		}
		return res.status(400).json({ error: 'Невідома дія' });
	} catch (error) {
		if (error instanceof AdminError) return res.status(error.status).json({ error: error.message });
		console.error('Install failed:', error);
		return res.status(500).json({ error: 'Помилка установки — подробиці в журналі сервера' });
	}
}
