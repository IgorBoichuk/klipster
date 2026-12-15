import { adminApi, AdminError } from '@/server/adminAuth';
import { getShippingSettings, patchCarrierSettings, toView } from '@/server/shipping/settings';
import { getSyncStatus } from '@/server/shipping/npSync';
import { createAddress, createClient, getClient, type UpClientType } from '@/server/shipping/ukrposhtaApi';
import { str } from '@/server/admin/common';

// GET — перевірити збереженого відправника (і ключі); POST — створити відправника в Укрпошті й зберегти його uuid
export default adminApi({
	GET: async () => {
		const settings = (await getShippingSettings()).ukrposhta;
		if (!settings.senderUuid) throw new AdminError('Спершу вкажіть або створіть відправника');
		return getClient(settings, settings.senderUuid);
	},
	POST: async req => {
		const body = (req.body ?? {}) as Record<string, unknown>;
		const settings = (await getShippingSettings()).ukrposhta;
		const type = (['INDIVIDUAL', 'PRIVATE_ENTREPRENEUR', 'COMPANY'] as const).find(item => item === body.type) as UpClientType | undefined;
		if (!type) throw new AdminError('Оберіть тип відправника');
		const postcode = str(body.postcode, 5, 'Індекс', true);
		const edrpou = str(body.edrpou, 8, 'ЄДРПОУ');
		const tin = str(body.tin, 10, 'ІПН');
		if (type === 'COMPANY' && !/^\d{5,8}$/.test(edrpou)) throw new AdminError('ЄДРПОУ — від 5 до 8 цифр');
		if (type === 'PRIVATE_ENTREPRENEUR' && !/^\d{10}$/.test(tin)) throw new AdminError('ІПН — 10 цифр');
		const addressId = await createAddress(settings, {
			postcode,
			city: str(body.city, 45, 'Місто'),
			street: str(body.street, 255, 'Вулиця'),
			houseNumber: str(body.houseNumber, 15, 'Будинок'),
		});
		const client = await createClient(settings, {
			type,
			firstName: str(body.firstName, 100, "Ім'я", type !== 'COMPANY'),
			lastName: str(body.lastName, 100, 'Прізвище', type !== 'COMPANY'),
			middleName: str(body.middleName, 100, 'По батькові'),
			name: str(body.name, 60, 'Назва', type === 'COMPANY'),
			edrpou,
			tin,
			phone: str(body.phone, 20, 'Телефон', true),
			addressId,
		});
		const next = await patchCarrierSettings('ukrposhta', { senderUuid: client.uuid, senderName: client.name });
		return toView(next, await getSyncStatus());
	},
});
