import type { NextApiRequest } from 'next';
import prisma from '../../../prisma/lib/prisma';
import { adminApi, AdminError } from '@/server/adminAuth';
import { imageFolder, MAX_IMAGE_BYTES, saveImage } from '@/server/images';
import { LANGUAGE_ID } from '@/server/admin/common';
import { firstParam } from '@/server/http';

// Фото товару з комп’ютера: тіло запиту — сам файл; зберігається в папку основної категорії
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
		const categoryId = Number(firstParam(req.query.category)) || 0;
		const [category] = categoryId
			? await prisma.$queryRaw<Array<{ name: string }>>`
				SELECT name FROM oc_category_description WHERE category_id = ${categoryId} AND language_id = ${LANGUAGE_ID}`
			: [];
		const name = (firstParam(req.query.name) ?? '').replace(/\.[a-z0-9]{2,5}$/i, '');
		return { path: await saveImage(data, imageFolder(category?.name), name) };
	},
});
