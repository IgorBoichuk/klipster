export const DEFAULT_PAGE_SIZE = 40;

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

// Посилання для месенджерів із налаштувань сайту
export const viberLink = (phone: string) => (phone ? `viber://chat?number=${phone.replace(/\D/g, '')}` : '');

export const telegramLink = (value: string) => {
	const text = value.trim();
	if (!text) return '';
	if (/^https?:\/\//i.test(text)) return text;
	return `https://t.me/${text.replace(/^@/, '')}`;
};

// Склеює класи Tailwind, пропускаючи false/undefined/null
export const cn = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

// 1250 → "1 250 грн"; товари з нульовою ціною в базі показуємо як «ціну уточнюйте»
/** Сума з копійками: 27.299999999999997 → «27,30» */
export const formatMoney = (value: number) =>
	(Math.round(value * 100) / 100).toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ISO-дата → «15.12.2026, 17:36» */
export const formatDateTime = (value: string) =>
	new Date(value).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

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

