/** Категорії як шляхи «Розділ > Підкатегорія > Категорія» — так вони записуються у файлах імпорту/експорту */
import { getAdminCategories, saveCategory } from '../admin/categories';
import { slugify, uniqueKeyword } from '../admin/common';

export const PATH_SEPARATOR = ' > ';

export const normalizePath = (text: string) =>
	text
		.split('>')
		.map(part => part.trim().replace(/\s+/g, ' '))
		.filter(Boolean)
		.join(PATH_SEPARATOR);

const keyOf = (path: string) => normalizePath(path).toLowerCase();

export interface CategoryPaths {
	pathOf: Map<number, string>;
	parentOf: Map<number, number>; // лише категорії з батьком
	nameOf: (id: number) => string;
	/** Частина адреси категорії на сайті */
	slugOf: (id: number) => string;
	/** id за шляхом; кілька id — у базі однакові шляхи, такий шлях неоднозначний */
	resolve: (path: string) => { id: number | null; ambiguous: boolean };
	/** Запам’ятовує щойно створену категорію */
	register: (id: number, path: string) => void;
	/** Створює відсутні категорії шляху (вимкненими не робимо: як у формі — увімкнені) */
	ensure: (path: string) => Promise<number>;
}

export const loadCategoryPaths = async (): Promise<CategoryPaths> => {
	const list = await getAdminCategories();
	const byId = new Map(list.map(category => [category.id, category]));
	const pathOf = new Map<number, string>();
	const idsByPath = new Map<string, number[]>();

	const add = (id: number, path: string) => {
		pathOf.set(id, path);
		const key = keyOf(path);
		idsByPath.set(key, [...(idsByPath.get(key) ?? []), id]);
	};

	for (const category of list) {
		const names: string[] = [];
		for (let current = byId.get(category.id), guard = 0; current && guard < 50; current = byId.get(current.parentId), guard++) {
			names.unshift(current.name);
		}
		add(category.id, names.join(PATH_SEPARATOR));
	}

	const resolve = (path: string) => {
		const ids = idsByPath.get(keyOf(path)) ?? [];
		return { id: ids.length === 1 ? ids[0] : null, ambiguous: ids.length > 1 };
	};

	const ensure = async (path: string): Promise<number> => {
		const parts = normalizePath(path).split(PATH_SEPARATOR);
		let parentId = 0;
		for (let index = 0; index < parts.length; index++) {
			const current = parts.slice(0, index + 1).join(PATH_SEPARATOR);
			const found = resolve(current);
			if (found.ambiguous) throw new Error(`Шлях категорії «${current}» неоднозначний: у базі кілька таких категорій`);
			if (found.id) {
				parentId = found.id;
				continue;
			}
			const keyword = await uniqueKeyword(slugify(parts[index]) || 'category');
			const { id } = await saveCategory(null, { parentId, name: parts[index], status: true, sortOrder: 0, indexable: true, keyword });
			add(id, current);
			parentId = id;
		}
		return parentId;
	};

	const slugOf = (id: number) => byId.get(id)?.keyword || `c${id}`;

	const parentOf = new Map(
		list.filter(category => category.parentId && byId.has(category.parentId)).map(category => [category.id, category.parentId])
	);
	const nameOf = (id: number) => byId.get(id)?.name ?? (pathOf.get(id) ?? '').split(PATH_SEPARATOR).pop() ?? '';

	return { pathOf, parentOf, nameOf, slugOf, resolve, ensure, register: add };
};
