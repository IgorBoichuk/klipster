import { adminApi, AdminError } from '@/server/adminAuth';
import { listOrderIds, parseOrderFilter } from '@/server/admin/orders';
import { buildExport, siteOrigin } from '@/server/importExport/exporter';
import { DEFAULT_EXPORT_FILTERS, DEFAULT_EXPORT_OPTIONS } from '@/server/importExport/profiles';
import { requestOrigin } from '@/server/importExport/request';
import type { ExportFormat } from '@/types/importExport';

export const config = { api: { responseLimit: false } };

const FORMATS: ExportFormat[] = ['xlsx', 'csv', 'xml', 'json'];
const MAX_IDS = 100_000;

const idList = (value: unknown) =>
	Array.isArray(value)
		? [
				...new Set(
					value
						.slice(0, MAX_IDS)
						.map(item => Math.trunc(Number(item)))
						.filter(item => item > 0)
				),
			]
		: [];

/**
 * Експорт замовлень, обраних галками у списку:
 * { format, ids: [1, 2] } — ці замовлення;
 * { format, filter: { q, status, payment, carrier, from, to }, exclude: [3] } — усі за фільтром, крім знятих галок
 */
export default adminApi({
	POST: async (req, res) => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		const format = FORMATS.includes(body.format as ExportFormat) ? (body.format as ExportFormat) : 'xlsx';
		let ids: number[];
		if (body.filter && typeof body.filter === 'object') {
			const exclude = new Set(idList(body.exclude));
			ids = (await listOrderIds(parseOrderFilter(body.filter as Record<string, unknown>))).filter(id => !exclude.has(id));
		} else {
			ids = idList(body.ids);
		}
		if (!ids.length) throw new AdminError('Оберіть хоча б одне замовлення');

		const file = await buildExport(
			{
				entity: 'orders',
				xmlTemplate: '',
				format,
				fields: [],
				attributes: 'none',
				filters: DEFAULT_EXPORT_FILTERS,
				options: { ...DEFAULT_EXPORT_OPTIONS, delimiter: body.delimiter === ',' ? ',' : ';' },
				publish: { enabled: false, fileName: '' },
			},
			await siteOrigin(requestOrigin(req)),
			new Set(ids)
		);
		const date = new Date().toISOString().slice(0, 10);
		res.setHeader('Content-Type', file.contentType);
		res.setHeader('Content-Disposition', `attachment; filename="orders-${date}.${file.extension}"`);
		res.setHeader('Content-Length', file.data.length);
		res.status(200).send(file.data);
	},
});
