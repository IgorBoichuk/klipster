import { adminApi } from '@/server/adminAuth';
import { routeId } from '@/server/admin/common';
import { deleteTask, runTask, saveTask } from '@/server/importExport/tasks';
import { requestOrigin } from '@/server/importExport/request';

// Зміна, видалення й запуск завдання зараз (у фоні; результат — у журналі)
export default adminApi({
	PUT: req => saveTask(routeId(req.query.id, 'завдання'), req.body ?? {}),
	DELETE: req => deleteTask(routeId(req.query.id, 'завдання')),
	POST: async req => {
		const id = routeId(req.query.id, 'завдання');
		runTask(id, requestOrigin(req)).catch(error => console.error(`Task ${id} failed:`, error));
		return { started: true };
	},
});
