import { getProductsByIds } from '@/server/catalog';
import { firstParam, getHandler, setCacheHeaders } from '@/server/http';

const MAX_IDS = 24;

// «Ви переглядали»: актуальні дані товарів за id (?ids=1,2,3); видалені й вимкнені пропускаються
export default getHandler(async (req, res) => {
	const raw = (firstParam(req.query.ids) ?? '').split(',').filter(Boolean);
	const ids = raw.map(Number);
	if (ids.length > MAX_IDS || ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
		return res.status(400).json({ error: `ids: up to ${MAX_IDS} positive integers` });
	}

	setCacheHeaders(res, 60);
	res.status(200).json(await getProductsByIds(ids));
});
