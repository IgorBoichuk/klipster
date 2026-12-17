// Типи даних адмінки (спільні для API і сторінок /admin)

export interface AdminCategory {
	id: number;
	parentId: number;
	level: number;
	name: string;
	keyword: string;
	status: boolean;
	sortOrder: number;
	productCount: number; // товари самої категорії
	branchCount: number; // разом з підкатегоріями
}

export interface AdminAttribute {
	id: number;
	name: string;
	groupId: number;
	groupName: string;
}

export interface AdminReference {
	categories: AdminCategory[];
	attributes: AdminAttribute[];
	attributeGroups: Array<{ id: number; name: string }>;
	manufacturers: Array<{ id: number; name: string }>;
	stockStatuses: Array<{ id: number; name: string }>;
	imageBaseUrl: string;
}

export interface AdminProductRow {
	id: number;
	name: string;
	sku: string;
	model: string;
	price: number;
	quantity: number;
	status: boolean;
	image: string | null;
	category: string | null;
}

export interface AdminProductList {
	products: AdminProductRow[];
	totalCount: number;
	page: number;
	pageSize: number;
}

export interface AdminProductAttributeValue {
	attributeId: number | null; // null — нова характеристика, створиться за назвою
	name: string;
	value: string;
}

export interface AdminProduct {
	id: number | null; // null — новий товар
	name: string;
	model: string;
	sku: string;
	price: number;
	quantity: number;
	minimum: number;
	subtract: boolean;
	stockStatusId: number;
	status: boolean;
	sortOrder: number;
	manufacturerId: number;
	description: string;
	metaTitle: string;
	metaDescription: string;
	metaH1: string;
	indexable: boolean; // false — noindex (oc_product.noindex = 0)
	imageAlt: string; // alt фото; порожнє — «назва бренд артикул»
	keyword: string;
	categoryIds: number[];
	mainCategoryId: number | null;
	attributes: AdminProductAttributeValue[];
	image: string;
	images: string[];
	url?: string | null; // сторінка товару на сайті
}

export interface AdminCategoryForm {
	id: number | null;
	parentId: number;
	name: string;
	status: boolean;
	sortOrder: number;
	image: string;
	description: string;
	metaTitle: string;
	metaDescription: string;
	metaH1: string;
	indexable: boolean; // false — noindex (oc_category.noindex = 0)
	keyword: string;
}

export interface AdminCategoryAttribute {
	attributeId: number;
	name: string;
	groupName: string;
	productCount: number;
	valueCount: number;
	samples: string[];
	showInProduct: boolean;
	isFilter: boolean;
	sortOrder: number;
}

export interface AdminCategoryAttributes {
	categoryId: number;
	categoryName: string;
	productCount: number; // товарів у гілці
	source: 'own' | 'inherited' | 'default';
	inheritedFrom: { id: number; name: string } | null;
	attributes: AdminCategoryAttribute[];
}

export interface AdminCategoryAttributeSetting {
	attributeId: number;
	showInProduct: boolean;
	isFilter: boolean;
	sortOrder: number;
}

export interface AdminUser {
	id: number;
	name: string;
	login: string;
	mustChangePassword: boolean;
	createdAt: string | null;
	lastLoginAt: string | null;
}

export interface AdminMe {
	id: number;
	name: string;
	login: string;
	mustChangePassword: boolean;
	companyName: string; // назва магазину для шапки адмінки
}

// ---------- характеристики (як у OpenCart: Каталог → Атрибути / Групи атрибутів) ----------

export interface AdminAttributeRow {
	id: number;
	name: string;
	groupId: number;
	groupName: string;
	sortOrder: number;
	productCount: number; // скільки товарів мають цю характеристику
	values: string[]; // найчастіші значення (до 6)
	valueCount: number; // скільки всього різних значень
}

export type AdminAttributeSort = 'name' | 'group' | 'sort' | 'products';

export interface AdminAttributeList {
	attributes: AdminAttributeRow[];
	totalCount: number;
	page: number;
	pageSize: number;
}

export interface AdminAttributeForm {
	id: number | null;
	name: string;
	groupId: number;
	sortOrder: number;
	productCount?: number;
	values?: AdminAttributeValue[];
}

export interface AdminAttributeValue {
	value: string;
	productCount: number;
}

export interface AdminAttributeGroup {
	id: number | null;
	name: string;
	sortOrder: number;
	showOnSite: boolean; // false — характеристики групи не показуються на сайті (технічні)
	attributeCount?: number;
	isDefault?: boolean; // сюди потрапляють нові характеристики з форми товару — видаляти не можна
}
