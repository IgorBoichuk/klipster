import { adminApi, AdminError } from '@/server/adminAuth';
import { saveCarrierSettings, toView } from '@/server/shipping/settings';
import { getSyncStatus } from '@/server/shipping/npSync';
import { firstParam } from '@/server/http';

// PUT /api/admin/shipping/novaposhta | ukrposhta — зберегти налаштування служби
export default adminApi({
	PUT: async req => {
		const carrier = firstParam(req.query.carrier);
		if (carrier !== 'novaposhta' && carrier !== 'ukrposhta') throw new AdminError('Невідома служба', 404);
		return toView(await saveCarrierSettings(carrier, req.body ?? {}), await getSyncStatus());
	},
});
