import { getRecommendedProducts } from '@/server/catalog';
import { getHandler, positiveInt, setCacheHeaders } from '@/server/http';

// Популярні товари в наявності — для блоку «Рекомендовані товари»
export default getHandler(async (req, res) => {
	const limit = positiveInt(req.query.limit, 6, 24);
	if (limit === null) {
		return res.status(400).json({ error: 'limit must be 1..24' });
	}

	setCacheHeaders(res, 300);
	res.status(200).json(await getRecommendedProducts(limit));
});
