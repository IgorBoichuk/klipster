import { MAX_PAGE_SIZE, searchProducts } from '@/server/catalog';
import { firstParam, getHandler, positiveInt, setCacheHeaders } from '@/server/http';

// Пошук за артикулом, назвою або моделлю: /api/search?query=50100
export default getHandler(async (req, res) => {
	const query = (firstParam(req.query.query) ?? '').trim().slice(0, 100);
	const page = positiveInt(req.query.page, 1, 1000);
	const pageSize = positiveInt(req.query.pageSize, 40, MAX_PAGE_SIZE);
	if (page === null || pageSize === null) {
		return res.status(400).json({ error: 'Invalid pagination parameters.' });
	}

	setCacheHeaders(res);
	res.status(200).json(await searchProducts(query, page, pageSize));
});
