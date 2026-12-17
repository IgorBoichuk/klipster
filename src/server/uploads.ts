/** Файли, завантажені через адмінку (app_upload). Віддаються за адресою /uploads/<id>/<назва> */
import prisma from '../../prisma/lib/prisma';
import { AdminError } from './adminAuth';
import { ensureSiteTables } from './schema';
import { slugify } from './admin/common';
import { A } from '@/server/tables';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/webp': 'webp',
	'image/avif': 'avif',
	'image/svg+xml': 'svg',
	'image/gif': 'gif',
	'image/x-icon': 'ico',
	'image/vnd.microsoft.icon': 'ico',
};

export const saveUpload = async (body: Record<string, unknown>): Promise<{ id: number; url: string }> => {
	const mime = typeof body.type === 'string' ? body.type : '';
	const extension = ALLOWED_TYPES[mime];
	if (!extension) throw new AdminError('Підтримуються зображення PNG, JPG, WEBP, AVIF, SVG, GIF, ICO');
	const data = Buffer.from(typeof body.data === 'string' ? body.data : '', 'base64');
	if (!data.length) throw new AdminError('Файл порожній');
	if (data.length > MAX_UPLOAD_BYTES) throw new AdminError('Файл завеликий (максимум 2 МБ)');

	const baseName = slugify(typeof body.name === 'string' ? body.name.replace(/\.[^.]+$/, '') : '') || 'file';
	const name = `${baseName.slice(0, 100)}.${extension}`;

	await ensureSiteTables();
	const id = await prisma.$transaction(async tx => {
		await tx.$executeRaw`
			INSERT INTO ${A.upload} (name, mime, size, data, created_at) VALUES (${name}, ${mime}, ${data.length}, ${data}, NOW())`;
		const [{ id }] = await tx.$queryRaw<Array<{ id: bigint }>>`SELECT LAST_INSERT_ID() AS id`;
		return Number(id);
	});
	return { id, url: `/uploads/${id}/${name}` };
};

export const getUpload = async (id: number) => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ name: string; mime: string; data: Uint8Array }>>`
		SELECT name, mime, data FROM ${A.upload} WHERE upload_id = ${id}`;
	return rows[0] ?? null;
};
