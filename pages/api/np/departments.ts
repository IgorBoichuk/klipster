import { getDepartments } from '@/server/novaposhta';
import { firstParam, getHandler, setCacheHeaders } from '@/server/http';

// Відділення міста: /api/np/departments?city=<Ref міста>[&postomats=1]
export default getHandler(async (req, res) => {
	const city = (firstParam(req.query.city) ?? '').trim();
	if (!/^[0-9a-f-]{36}$/i.test(city)) {
		return res.status(400).json({ error: 'Parameter "city" must be a Nova Poshta city Ref.' });
	}
	setCacheHeaders(res, 3600);
	res.status(200).json(await getDepartments(city, firstParam(req.query.postomats) === '1'));
});
