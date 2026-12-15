import { getProduct } from '@/server/catalog';
import { getHandler, positiveInt, setCacheHeaders } from '@/server/http';

export default getHandler(async (req, res) => {
	const id = positiveInt(req.query.id, 0);
	if (!id) {
		return res.status(400).json({ error: 'ID is required and must be a positive integer.' });
	}

	const product = await getProduct(id);
	if (!product) {
		return res.status(404).json({ error: 'Товар не знайдено' });
	}

	setCacheHeaders(res);
	res.status(200).json(product);
});
