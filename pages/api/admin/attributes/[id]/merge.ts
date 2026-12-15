import { adminApi } from '@/server/adminAuth';
import { mergeAttribute } from '@/server/admin/attributes';
import { routeId } from '@/server/admin/common';

// Видалення характеристики з перенесенням значень в іншу: POST { targetId }
export default adminApi({
	POST: req => mergeAttribute(routeId(req.query.id, 'характеристики'), req.body ?? {}),
});
