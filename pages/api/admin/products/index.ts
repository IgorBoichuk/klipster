import { adminApi, AdminError } from '@/server/adminAuth';
import { listProducts, saveProduct } from '@/server/admin/products';
import { firstParam, positiveInt } from '@/server/http';

// Невід'ємне число з параметра; порожнє — фільтр не задано, null — помилка
const nonNegative = (value: string | string[] | undefined, integer: boolean): number | undefined | null => {
	const raw = firstParam(value)?.trim().replace(',', '.');
	if (!raw) return undefined;
	const number = Number(raw);
	if (!Number.isFinite(number) || number < 0 || (integer && !Number.isInteger(number))) return null;
	return number;
};

// GET — список з пошуком і фільтрами, POST — новий товар
export default adminApi({
	GET: async req => {
		const page = positiveInt(req.query.page, 1);
		const pageSize = positiveInt(req.query.pageSize, 50, 200);
		// category=none — товари без категорії
		const withoutCategory = firstParam(req.query.category) === 'none';
		const categoryId = withoutCategory ? 0 : positiveInt(req.query.category, 0);
		if (page === null || pageSize === null || categoryId === null) throw new AdminError('Невірні параметри');
		const status = firstParam(req.query.status);
		const priceFrom = nonNegative(req.query.priceFrom, false);
		const priceTo = nonNegative(req.query.priceTo, false);
		const quantityFrom = nonNegative(req.query.qtyFrom, true);
		const quantityTo = nonNegative(req.query.qtyTo, true);
		if (priceFrom === null || priceTo === null) throw new AdminError('Ціна має бути числом від 0');
		if (quantityFrom === null || quantityTo === null) throw new AdminError('Кількість має бути цілим числом від 0');
		return listProducts({
			q: firstParam(req.query.q),
			categoryId: categoryId || undefined,
			withoutCategory,
			status: status === 'on' || status === 'off' ? status : undefined,
			priceFrom,
			priceTo,
			quantityFrom,
			quantityTo,
			page,
			pageSize,
		});
	},
	POST: async (req, res) => {
		res.status(201).json(await saveProduct(null, req.body ?? {}));
	},
});
