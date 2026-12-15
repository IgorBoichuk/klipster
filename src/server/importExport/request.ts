/** Розбір тіла запитів імпорту з адмінки */
import { AdminError } from '../adminAuth';
import { parseImportSettings } from './profiles';
import type { ImportRequest } from './jobs';
import type { ImportEntity } from '@/types/importExport';

export const entityParam = (value: unknown): ImportEntity => (value === 'categories' ? 'categories' : 'products');

export const parseImportRequest = (body: Record<string, unknown>): ImportRequest => {
	const token = typeof body.token === 'string' ? body.token : '';
	if (!/^[0-9a-f-]{36}$/.test(token)) throw new AdminError('Спершу завантажте файл');
	const settings = parseImportSettings(body);
	return { token, entity: settings.entity, mapping: settings.mapping, options: settings.options, xmlItemPath: settings.xmlItemPath };
};
