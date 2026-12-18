/**
 * Демонстраційний каталог для нової установки: 5 розділів × 5 категорій × 10 товарів з характеристиками
 * та фільтрами. Дані — demo.json (генерує scripts/generate-demo.mjs), фото — public/images/demo.
 * Створюється тими самими функціями, що й в адмінці, тож видаляється там само.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { decodeText } from '../html';
import { saveCategory, saveCategoryAttributes } from '../admin/categories';
import { saveProduct } from '../admin/products';
import { T } from '../tables';
import demo from './demo.json';

const IN_STOCK_STATUS_ID = 7; // «В наявності» (див. seed.ts)
const LANGUAGE_ID = 1;

interface DemoProduct {
	name: string;
	model: string;
	sku: string;
	price: number;
	quantity: number;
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
	filters: string[];
	products: DemoProduct[];
}

interface DemoSection {
	name: string;
	keyword: string;
	image: string;
	categories: DemoCategory[];
}

const createCategory = (item: { name: string; keyword: string; image: string }, parentId: number, sortOrder: number) =>
	saveCategory(null, { name: item.name, keyword: item.keyword, image: item.image, parentId, status: true, sortOrder, indexable: true });

const createProduct = (product: DemoProduct, categoryId: number, sortOrder: number) =>
	saveProduct(null, {
		...product,
		stockStatusId: IN_STOCK_STATUS_ID,
		minimum: 1,
		subtract: true,
		status: true,
		sortOrder,
		indexable: true,
		categoryIds: [categoryId],
		mainCategoryId: categoryId,
	});

/** Фільтри категорії за назвами характеристик (характеристики вже створені товарами) */
const setFilters = async (categoryId: number, names: string[], attributeIds: Map<string, number>) => {
	const attributes = names
		.map((name, index) => ({ attributeId: attributeIds.get(name.toLowerCase()), showInProduct: true, isFilter: true, sortOrder: index + 1 }))
		.filter(item => item.attributeId);
	if (attributes.length) await saveCategoryAttributes(categoryId, { attributes });
};

export const addDemoData = async () => {
	const sections = demo.sections as DemoSection[];
	const queue: Array<{ product: DemoProduct; categoryId: number; sortOrder: number }> = [];
	const categories: Array<{ id: number; filters: string[] }> = [];

	for (const [sectionIndex, section] of sections.entries()) {
		const { id: sectionId } = await createCategory(section, 0, sectionIndex + 1);
		categories.push({ id: sectionId, filters: demo.sectionFilters });
		for (const [categoryIndex, category] of section.categories.entries()) {
			const { id: categoryId } = await createCategory(category, sectionId, categoryIndex + 1);
			categories.push({ id: categoryId, filters: category.filters });
			category.products.forEach((product, position) => queue.push({ product, categoryId, sortOrder: position + 1 }));
		}
	}

	// По одному: паралельні транзакції впираються одна в одну (deadlock). З базою на тому ж сервері,
	// що й сайт, 250 товарів додаються за кілька секунд; з віддаленою — за 2–3 хвилини
	for (const item of queue) await createProduct(item.product, item.categoryId, item.sortOrder);

	const names = [...new Set(categories.flatMap(category => category.filters))];
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string }>>`
		SELECT attribute_id AS id, name FROM ${T.attribute_description}
		WHERE language_id = ${LANGUAGE_ID} AND name IN (${Prisma.join(names)})`;
	const attributeIds = new Map(rows.map(row => [decodeText(row.name).toLowerCase(), Number(row.id)]));
	for (const category of categories) await setFilters(category.id, category.filters, attributeIds);

	return { categories: categories.length, products: queue.length };
};
