/** Розбір тіла запитів імпорту з адмінки */
import type { NextApiRequest } from 'next';
import { AdminError } from '../adminAuth';
import { IMPORT_ENTITIES, parseImportSettings } from './profiles';
import type { ImportRequest } from './jobs';
import type { ImportEntity } from '@/types/importExport';

export const entityParam = (value: unknown): ImportEntity => (IMPORT_ENTITIES.includes(value as ImportEntity) ? (value as ImportEntity) : 'products');

export const tokenParam = (value: unknown) => {
	const token = typeof value === 'string' ? value : '';
	if (!/^[0-9a-f-]{36}$/.test(token)) throw new AdminError('Спершу завантажте файл');
	return token;
};

export const parseImportRequest = (body: Record<string, unknown>): ImportRequest => ({
	token: tokenParam(body.token),
	settings: parseImportSettings(body.settings),
	profileName: typeof body.profileName === 'string' ? body.profileName.slice(0, 100) : '',
});

/** Адреса сайту із заголовків запиту (якщо не задана в налаштуваннях) */
export const requestOrigin = (req: NextApiRequest) => {
	const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost:3000')
		.split(',')[0]
		.trim();
	const protocol = String(req.headers['x-forwarded-proto'] ?? (host.startsWith('localhost') ? 'http' : 'https'))
		.split(',')[0]
		.trim();
	return `${protocol}://${host}`;
};
