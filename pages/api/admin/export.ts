import { adminApi, AdminError } from '@/server/adminAuth';
import { CONTENT_TYPES, writeTable } from '@/server/importExport/format';
import { exportProducts, PRODUCT_COLUMNS, PRODUCT_NUMERIC_HEADERS, PRODUCT_XML } from '@/server/importExport/products';
import { CATEGORY_COLUMNS, CATEGORY_NUMERIC_HEADERS, CATEGORY_XML, exportCategories } from '@/server/importExport/categories';
import { getProfile, parseExportSettings } from '@/server/importExport/profiles';
import { firstParam } from '@/server/http';

export const config = { api: { responseLimit: false } };

/**
 * GET /api/admin/export?profile=3 — за збереженим профілем
 * GET /api/admin/export?entity=products&format=xlsx&category=12&status=on&fields=sku,price&attributes=none
 * GET /api/admin/export?meta=1 — список полів для вибору в адмінці
 */
export default adminApi({
	GET: async (req, res) => {
		if (firstParam(req.query.meta)) {
			const fields = (list: Array<{ key: string; label: string }>) => list.map(({ key, label }) => ({ key, label }));
			return { products: fields(PRODUCT_COLUMNS), categories: fields(CATEGORY_COLUMNS) };
		}

		const profileId = Number(firstParam(req.query.profile));
		let settings;
		if (profileId) {
			const profile = await getProfile(profileId);
			if (profile.kind !== 'export') throw new AdminError('Це профіль імпорту');
			settings = profile.settings;
		} else {
			settings = parseExportSettings({
				entity: firstParam(req.query.entity),
				format: firstParam(req.query.format),
				categoryId: firstParam(req.query.category),
				status: firstParam(req.query.status),
				fields: (firstParam(req.query.fields) ?? '').split(',').filter(Boolean),
				attributes: firstParam(req.query.attributes),
			});
		}

		const table =
			settings.entity === 'products'
				? await exportProducts({
						categoryId: settings.categoryId || undefined,
						status: settings.status || undefined,
						fields: settings.fields,
						attributes: settings.attributes,
					})
				: await exportCategories(settings.fields);
		const file = await writeTable(
			settings.format,
			settings.entity === 'products'
				? { sheetName: 'Товари', layout: PRODUCT_XML, numeric: PRODUCT_NUMERIC_HEADERS }
				: { sheetName: 'Категорії', layout: CATEGORY_XML, numeric: CATEGORY_NUMERIC_HEADERS },
			table.headers,
			table.rows
		);
		const date = new Date().toISOString().slice(0, 10);
		res.setHeader('Content-Type', CONTENT_TYPES[settings.format]);
		res.setHeader('Content-Disposition', `attachment; filename="${settings.entity}-${date}.${settings.format}"`);
		res.setHeader('Content-Length', file.length);
		res.status(200).send(file);
	},
});
