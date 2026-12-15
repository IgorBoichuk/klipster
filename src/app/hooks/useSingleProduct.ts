import { useParams } from 'next/navigation';
import { fetchSingleProduct } from '@/helpers/api';
import { useRequest } from './useRequest';
import { safeDecode } from '@/config';

/**
 * URL товару має вигляд /categories/<категорія>/<seo-адреса>-<id>.
 * Адреса сама містить дефіси, тому id — це завжди останній сегмент.
 */
const parseProductId = (slug: string | undefined): number | null => {
	const id = Number(safeDecode(slug ?? '').split('-').pop());
	return Number.isInteger(id) && id > 0 ? id : null;
};

const useSingleProduct = () => {
	const params = useParams<{ product: string }>();
	const productId = parseProductId(params?.product);

	const { data, error, isLoading } = useRequest(
		signal => (productId ? fetchSingleProduct(productId, signal) : null),
		[productId]
	);

	return {
		singleProduct: data,
		isLoading,
		error: productId ? error : 'Товар не знайдено',
	};
};

export default useSingleProduct;
