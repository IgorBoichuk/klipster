import { adminApi, AdminError } from '@/server/adminAuth';
import { getReportPage } from '@/server/importExport/report';
import { firstParam } from '@/server/http';

// Повний звіт перевірки сторінками: ?id=…&offset=0&limit=10&action=update&q=пошук
export default adminApi({
	GET: async req => {
		const page = getReportPage(
			firstParam(req.query.id) ?? '',
			Math.trunc(Number(firstParam(req.query.offset)) || 0),
			Math.min(200, Math.max(1, Math.trunc(Number(firstParam(req.query.limit)) || 10))),
			firstParam(req.query.action) ?? '',
			(firstParam(req.query.q) ?? '').slice(0, 200)
		);
		if (!page) throw new AdminError('Звіт уже не збережений — натисніть «Перевірити» ще раз', 410);
		return page;
	},
});
