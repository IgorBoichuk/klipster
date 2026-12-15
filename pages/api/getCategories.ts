import { getCategories } from '@/server/catalog';
import { getHandler, setCacheHeaders } from '@/server/http';

// Усі категорії з товарами (плоский список у порядку дерева)
export default getHandler(async (_req, res) => {
	setCacheHeaders(res, 300);
	res.status(200).json(await getCategories());
});
