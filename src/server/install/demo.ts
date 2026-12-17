/**
 * Демонстраційні товари для нової установки: 4 категорії по 4 товари з фото, описами й характеристиками.
 * Створюються тими самими функціями, що й в адмінці, тож видаляються там само.
 * Фото лежать у public/images/demo.
 */
import { saveCategory } from '../admin/categories';
import { saveProduct } from '../admin/products';
import demo from './demo.json';

// Усі демо-товари в наявності
const DEMO_QUANTITY = 100;
const IN_STOCK_STATUS_ID = 7; // «В наявності» (див. seed.ts)

interface DemoProduct {
	name: string;
	model: string;
	sku: string;
	price: number;
	description: string;
	metaTitle: string;
	metaDescription: string;
	image: string;
	images: string[];
	attributes: Array<{ name: string; value: string }>;
}

interface DemoCategory {
	name: string;
	keyword: string;
	image: string;
	products: DemoProduct[];
}

export const addDemoData = async () => {
	let products = 0;
	for (const [index, category] of (demo.categories as DemoCategory[]).entries()) {
		const { id: categoryId } = await saveCategory(null, {
			name: category.name,
			keyword: category.keyword,
			image: category.image,
			parentId: 0,
			status: true,
			sortOrder: index + 1,
			indexable: true,
		});
		for (const [position, product] of category.products.entries()) {
			await saveProduct(null, {
				...product,
				quantity: DEMO_QUANTITY,
				stockStatusId: IN_STOCK_STATUS_ID,
				minimum: 1,
				subtract: true,
				status: true,
				sortOrder: position + 1,
				indexable: true,
				categoryIds: [categoryId],
				mainCategoryId: categoryId,
			});
			products += 1;
		}
	}
	return { categories: demo.categories.length, products };
};
