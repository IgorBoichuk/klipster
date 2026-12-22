import { adminApi, AdminError } from '@/server/adminAuth';
import { deleteProducts, setProductsCategory, setProductsStatus } from '@/server/admin/products';
import { idList, int } from '@/server/admin/common';

// Масові дії зі списку товарів: { action: 'enable' | 'disable' | 'delete' | 'category', ids: [...] }
// category: { categoryId, mode: 'move' — лише в цю категорію | 'add' — додати до наявних }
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
			case 'category':
				return setProductsCategory(ids, int(req.body?.categoryId, 'Категорія', { min: 1 }), req.body?.mode === 'add' ? 'add' : 'move');
			default:
				throw new AdminError('Невідома дія');
		}
	},
});
