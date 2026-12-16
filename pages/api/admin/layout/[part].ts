import { adminApi, AdminError } from '@/server/adminAuth';
import { getLayoutSettings, parseFooterSettings, parseHeaderSettings, saveLayoutSetting } from '@/server/layoutSettings';
import { firstParam } from '@/server/http';

// Налаштування хедера (/api/admin/layout/header) і футера (/api/admin/layout/footer)
const partOf = (value: string | string[] | undefined) => {
	const part = firstParam(value);
	if (part !== 'header' && part !== 'footer') throw new AdminError('Невідомий розділ', 404);
	return part;
};

export default adminApi({
	GET: async req => (await getLayoutSettings())[partOf(req.query.part)],
	PUT: async req => {
		const part = partOf(req.query.part);
		const body = (req.body ?? {}) as Record<string, unknown>;
		const settings = part === 'header' ? parseHeaderSettings(body) : parseFooterSettings(body);
		await saveLayoutSetting(part, settings);
		return settings;
	},
});
