export const DEFAULT_PAGE_SIZE = 40;
export const MIN_ORDER_SUM = 200;

// Ключі фільтрів в URL категорії: основні характеристики мають зрозумілі назви (?brand=Audi),
// решта — f<id характеристики> (?f52=Чорний). Значення — attribute_id в OpenCart
export const FILTER_ALIASES: Readonly<Record<string, number>> = { brand: 37, model: 40, place: 27, color: 25 };

export const filterKeyOf = (attributeId: number) =>
	Object.keys(FILTER_ALIASES).find(key => FILTER_ALIASES[key] === attributeId) ?? `f${attributeId}`;

export const attributeIdOf = (key: string): number | null => {
	if (Object.hasOwn(FILTER_ALIASES, key)) return FILTER_ALIASES[key];
	const match = /^f(\d{1,9})$/.exec(key);
	return match ? Number(match[1]) : null;
};

export const isFilterParam = (key: string) => attributeIdOf(key) !== null;

export const CONTACTS = {
	phone: '+380930392656',
	email: 'info.klipster@gmail.com',
	viber: 'viber://chat?number=380930392656',
	telegram: 'https://t.me/+380930392656',
};

// Склеює класи Tailwind, пропускаючи false/undefined/null
export const cn = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

// 1250 → "1 250 грн"; товари з нульовою ціною в базі показуємо як «ціну уточнюйте»
export const formatPrice = (price: number) =>
	price > 0 ? `${price.toLocaleString('uk-UA', { maximumFractionDigits: 2 })} грн` : 'Ціну уточнюйте';

// decodeURIComponent, який не падає на некоректних рядках (напр. з одиничним "%")
export const safeDecode = (value: string) => {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
};

// Реквізити для оплати на рахунок ФОП (сторінка «Оплата і доставка» та підтвердження замовлення)
export const REQUISITES = {
	recipient: 'ФОП "БОЙЧУК Т.О."',
	iban: 'UA483052990000026004025026659',
	taxId: '3158800560',
};

// Нова Пошта — безкоштовно від цієї суми (див. сторінку «Оплата і доставка»)
export const FREE_SHIPPING_FROM = 1000;
