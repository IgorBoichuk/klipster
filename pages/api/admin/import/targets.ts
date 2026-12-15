import { adminApi } from '@/server/adminAuth';
import { getTargets } from '@/server/importExport/source';
import { entityParam } from '@/server/importExport/request';
import { firstParam } from '@/server/http';

// Поля бази, в які можна записувати колонки файлу
export default adminApi({
	GET: req => getTargets(entityParam(firstParam(req.query.entity))),
});
