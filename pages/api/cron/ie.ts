import type { NextApiRequest, NextApiResponse } from 'next';
import { AdminError } from '@/server/adminAuth';
import { checkCronKey, runProfile, runTask } from '@/server/importExport/tasks';
import { requestOrigin } from '@/server/importExport/request';
import { firstParam } from '@/server/http';

/**
 * Запуск автозавдання зовнішнім cron (crontab, планувальник хостингу, cron-job.org…):
 * /api/cron/ie?key=СЕКРЕТ&task=3 — завдання; &profile=5 — профіль напряму; &wait=0 — не чекати завершення
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
	res.setHeader('Cache-Control', 'no-store');
	if (req.method !== 'GET' && req.method !== 'POST') {
		res.setHeader('Allow', 'GET, POST');
		return res.status(405).json({ error: 'Method not allowed' });
	}
	try {
		if (!(await checkCronKey(firstParam(req.query.key) ?? ''))) return res.status(403).json({ error: 'Невірний ключ' });
		const taskId = Number(firstParam(req.query.task)) || 0;
		const profileId = Number(firstParam(req.query.profile)) || 0;
		if (!taskId && !profileId) return res.status(400).json({ error: 'Вкажіть task або profile' });
		const run = taskId
			? runTask(taskId, requestOrigin(req))
			: runProfile(profileId, { id: null, name: `cron: профіль ${profileId}` }, requestOrigin(req));
		if (firstParam(req.query.wait) === '0') {
			run.catch(error => console.error('Cron run failed:', error));
			return res.status(202).json({ ok: true, message: 'Запущено у фоні — результат у журналі автозавдань' });
		}
		const result = await run;
		res.status(result.ok ? 200 : 500).json(result);
	} catch (error) {
		if (error instanceof AdminError) return res.status(error.status).json({ ok: false, message: error.message });
		console.error('Cron endpoint failed:', error);
		res.status(500).json({ ok: false, message: 'Помилка сервера' });
	}
}
