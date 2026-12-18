import type { NextApiRequest, NextApiResponse } from 'next';
import { adminApi, AdminError } from '@/server/adminAuth';
import { buildExport, EXPORT_TITLES, exportFields, siteOrigin } from '@/server/importExport/exporter';
import { previewProductsYml } from '@/server/importExport/products';
import { getSiteSettings } from '@/server/siteSettings';
import { getProfile, parseExportSettings } from '@/server/importExport/profiles';
import { requestOrigin } from '@/server/importExport/request';
import { firstParam } from '@/server/http';
import type { ExportProfileSettings } from '@/types/importExport';

export const config = { api: { responseLimit: false } };

const send = async (req: NextApiRequest, res: NextApiResponse, settings: ExportProfileSettings) => {
	const file = await buildExport(settings, await siteOrigin(requestOrigin(req)));
	const date = new Date().toISOString().slice(0, 10);
	res.setHeader('Content-Type', file.contentType);
	res.setHeader('Content-Disposition', `attachment; filename="${settings.entity}-${date}.${file.extension}"`);
	res.setHeader('Content-Length', file.data.length);
	res.status(200).send(file.data);
};

/**
 * GET /api/admin/export?profile=3 — файл за збереженим профілем
 * POST /api/admin/export { settings } — файл за поточними налаштуваннями сторінки
 * GET /api/admin/export?meta=1 — поля для вибору в адмінці
 * POST /api/admin/export { settings, preview: true } — перевірка структури XML на перших товарах (текст, не файл)
 */
export default adminApi({
	GET: async (req, res) => {
		if (firstParam(req.query.meta)) return { fields: exportFields(), titles: EXPORT_TITLES };
		const profile = await getProfile(Number(firstParam(req.query.profile)) || 0);
		if (profile.kind !== 'export') throw new AdminError('Це профіль імпорту');
		await send(req, res, profile.settings);
	},
	POST: async (req, res) => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		const settings = parseExportSettings(body.settings);
		if (body.preview === true) {
			if (settings.entity !== 'products') throw new AdminError('Структура XML — лише для товарів');
			const site = await getSiteSettings();
			const origin = await siteOrigin(requestOrigin(req));
			return previewProductsYml({ filters: settings.filters, options: settings.options, origin }, site.companyName || 'Shop', settings.xmlTemplate);
		}
		await send(req, res, settings);
	},
});
