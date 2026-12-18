import { searchStreets } from '@/server/shipping/npStreets';
import { firstParam, getHandler, setCacheHeaders } from '@/server/http';

// Підказки вулиць міста з довідника Нової Пошти: /api/np/streets?city=<Ref міста>&query=Хрещ
export default getHandler(async (req, res) => {
	const city = (firstParam(req.query.city) ?? '').trim();
	if (!/^[0-9a-f-]{36}$/i.test(city)) {
		return res.status(400).json({ error: 'Parameter "city" must be a Nova Poshta city Ref.' });
	}
	const query = (firstParam(req.query.query) ?? '').slice(0, 60);
	try {
		const streets = await searchStreets(city, query);
		setCacheHeaders(res, 3600);
		res.status(200).json(streets);
	} catch {
		// Нова Пошта недоступна — без підказок, вулицю вводять вручну
		res.setHeader('Cache-Control', 'no-store');
		res.status(502).json({ error: 'Довідник вулиць тимчасово недоступний' });
	}
});
