import { searchCities } from '@/server/novaposhta';
import { firstParam, getHandler, setCacheHeaders } from '@/server/http';

// Підказки міст Нової Пошти: /api/np/cities?query=Киї
export default getHandler(async (req, res) => {
	const query = (firstParam(req.query.query) ?? '').slice(0, 60);
	setCacheHeaders(res, 3600);
	res.status(200).json(await searchCities(query));
});
