import { getCategoryPage, MAX_PAGE_SIZE } from '@/server/catalog';
import { firstParam, getHandler, parseFilters, positiveInt, setCacheHeaders } from '@/server/http';

const DEFAULT_PAGE_SIZE = 40;
const MAX_PAGE_NUMBER = 1000;

// Сторінка категорії: товари гілки з пагінацією та фільтрами, підкатегорії, хлібні крихти
export default getHandler(async (req, res) => {
	const category = firstParam(req.query.category)?.trim();
	if (!category) {
		return res.status(400).json({ error: 'Parameter "category" is required.' });
	}

	const page = positiveInt(req.query.page, 1, MAX_PAGE_NUMBER);
	const pageSize = positiveInt(req.query.pageSize, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
	if (page === null || pageSize === null) {
		return res.status(400).json({
			error: `Page must be 1..${MAX_PAGE_NUMBER} and pageSize must be 1..${MAX_PAGE_SIZE}.`,
		});
	}

	const result = await getCategoryPage(category, page, pageSize, parseFilters(req.query));
	if (!result) {
		return res.status(404).json({ error: 'Категорію не знайдено' });
	}

	setCacheHeaders(res);
	res.status(200).json(result);
});
