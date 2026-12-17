/**
 * Підключення до бази старого магазину OpenCart (для досвідчених, лише змінними середовища):
 *   IMAGE_BASE_URL    — звідки брати фото товарів з шляхами на кшталт catalog/… (типово папка /image/ цього сайту)
 *   OLD_SHOP_DOMAINS  — домени старого магазину через кому: посилання на них в описах ведуть на сторінки цього сайту
 * У новій установці не потрібні: фото товарів зберігаються на сайті.
 */
const normalizeBase = (value: string) => value.replace(/\/?$/, '/');

/** «old-shop.com, shop2.com.ua» → посилання href="https://(www.)домен/шлях" */
const buildOldShopLink = (domains: string) => {
	const list = domains
		.split(/[\s,;]+/)
		.map(domain =>
			domain
				.trim()
				.toLowerCase()
				.replace(/^https?:\/\//, '')
				.replace(/^www\./, '')
				.replace(/\/.*$/, '')
		)
		.filter(domain => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain));
	if (!list.length) return null;
	const hosts = list.map(domain => domain.replace(/[.-]/g, char => `\\${char}`)).join('|');
	return new RegExp(`href="https?://(?:www\\.)?(?:${hosts})/([^"?#]*)[^"]*"`, 'gi');
};

const IMAGE_BASE = normalizeBase(process.env.IMAGE_BASE_URL || '/image/');
const OLD_SHOP_LINK = buildOldShopLink(process.env.OLD_SHOP_DOMAINS || '');

/** Адреса папки фото старого магазину (OpenCart image/), з «/» в кінці */
export const imageBase = () => IMAGE_BASE;

/** Регулярний вираз для посилань на старий магазин в описах або null */
export const oldShopLink = () => OLD_SHOP_LINK;
