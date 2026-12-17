import type { NextApiRequest } from 'next';
import prisma from '../../../prisma/lib/prisma';
import { adminApi, AdminError } from '@/server/adminAuth';
import { imageFolder, MAX_IMAGE_BYTES, saveImage } from '@/server/images';
import { LANGUAGE_ID } from '@/server/admin/common';
import { firstParam } from '@/server/http';
import { T } from '@/server/tables';

// Фото з комп’ютера: тіло запиту — сам файл. Фото товару — в папку основної категорії, банери (?folder=banners) — в папку banners
export const config = { api: { bodyParser: false } };

const readBody = (req: NextApiRequest) =>
	new Promise<Buffer>((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on('data', (chunk: Buffer) => {
			size += chunk.length;
			if (size > MAX_IMAGE_BYTES) {
				reject(new AdminError('Фото завелике (максимум 15 МБ)', 413));
				req.destroy();
				return;
			}
			chunks.push(chunk);
		});
		req.on('end', () => resolve(Buffer.concat(chunks)));
		req.on('error', reject);
	});

export default adminApi({
	POST: async req => {
		const data = await readBody(req);
		const name = (firstParam(req.query.name) ?? '').replace(/\.[a-z0-9]{2,5}$/i, '');
		if (firstParam(req.query.folder) === 'banners') return { path: await saveImage(data, 'banners', name) };
		const categoryId = Number(firstParam(req.query.category)) || 0;
		const [category] = categoryId
			? await prisma.$queryRaw<Array<{ name: string }>>`
				SELECT name FROM ${T.category_description} WHERE category_id = ${categoryId} AND language_id = ${LANGUAGE_ID}`
			: [];
		return { path: await saveImage(data, imageFolder(category?.name), name) };
	},
});
