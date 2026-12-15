import { adminApi } from '@/server/adminAuth';
import { saveUpload } from '@/server/uploads';

// Файл приходить як base64 у JSON: 2 МБ файлу ≈ 2,7 МБ тексту
export const config = { api: { bodyParser: { sizeLimit: '4mb' } } };

export default adminApi({
	POST: async (req, res) => {
		res.status(201).json(await saveUpload(req.body ?? {}));
	},
});
