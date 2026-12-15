import { adminApi, AdminError } from '@/server/adminAuth';
import { deleteProducts, setProductsStatus } from '@/server/admin/products';
import { idList } from '@/server/admin/common';

// Масові дії зі списку товарів: { action: 'enable' | 'disable' | 'delete', ids: [...] }
export default adminApi({
	POST: async req => {
		const ids = idList(req.body?.ids, 'Товари', 1000);
		switch (req.body?.action) {
			case 'enable':
				return setProductsStatus(ids, true);
			case 'disable':
				return setProductsStatus(ids, false);
			case 'delete':
				return deleteProducts(ids);
			default:
				throw new AdminError('Невідома дія');
		}
	},
});
