import { adminApi } from '@/server/adminAuth';
import { renameAttributeValue } from '@/server/admin/attributes';
import { routeId } from '@/server/admin/common';

// Перейменування (злиття) значення характеристики в усіх товарах: PUT { from, to }
export default adminApi({
	PUT: req => renameAttributeValue(routeId(req.query.id, 'характеристики'), req.body ?? {}),
});
