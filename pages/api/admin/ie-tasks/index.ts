import { adminApi } from '@/server/adminAuth';
import { getCronKey, listLogs, listTasks, regenerateCronKey, saveTask } from '@/server/importExport/tasks';
import { siteOrigin } from '@/server/importExport/exporter';
import { requestOrigin } from '@/server/importExport/request';

// Автозавдання: список, журнал, адреса для зовнішнього cron; створення; новий секретний ключ (?key=new)
export default adminApi({
	GET: async req => {
		const origin = await siteOrigin(requestOrigin(req));
		const [tasks, logs, key] = await Promise.all([listTasks(origin), listLogs(), getCronKey()]);
		return { tasks, logs, cronUrl: `${origin}/api/cron/ie?key=${key}`, origin };
	},
	POST: async (req, res) => {
		if (req.query.key === 'new') return { key: await regenerateCronKey() };
		res.status(201).json(await saveTask(null, req.body ?? {}));
	},
});
