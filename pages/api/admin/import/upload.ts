import type { NextApiRequest } from 'next';
import { adminApi, AdminError } from '@/server/adminAuth';
import { analyzeSource, MAX_SOURCE_BYTES, storeUpload } from '@/server/importExport/source';
import { entityParam } from '@/server/importExport/request';
import { firstParam } from '@/server/http';

// Файл приходить як є (не JSON); у відповідь — колонки файлу й автоматичне співставлення
export const config = { api: { bodyParser: false } };

const readBody = (req: NextApiRequest) =>
	new Promise<Buffer>((resolve, reject) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on('data', (chunk: Buffer) => {
			size += chunk.length;
			if (size > MAX_SOURCE_BYTES) {
				reject(new AdminError('Файл завеликий (максимум 120 МБ)', 413));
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
		const token = storeUpload(await readBody(req), (firstParam(req.query.name) ?? 'file').slice(0, 200));
		return analyzeSource(token, entityParam(firstParam(req.query.entity)), firstParam(req.query.xmlItemPath) || undefined);
	},
});
