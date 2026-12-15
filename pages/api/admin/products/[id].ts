import { adminApi } from '@/server/adminAuth';
import { deleteProducts, getProductForm, saveProduct } from '@/server/admin/products';
import { routeId } from '@/server/admin/common';

export default adminApi({
	GET: req => getProductForm(routeId(req.query.id, 'товару')),
	PUT: req => saveProduct(routeId(req.query.id, 'товару'), req.body ?? {}),
	DELETE: req => deleteProducts([routeId(req.query.id, 'товару')]),
});
