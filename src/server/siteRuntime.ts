/**
 * Налаштування, потрібні синхронним функціям каталогу (адреси фото, домени старого магазину).
 * Оновлюються щоразу, коли завантажуються налаштування сайту (див. getSiteSettings), і при старті сервера.
 */
const memory = globalThis as unknown as { klipSiteRuntime?: { imageBase: string; oldShopLink: RegExp | null } };

const normalizeBase = (value: string) => (value ? value.replace(/\/?$/, '/') : '');

const runtime = (memory.klipSiteRuntime ??= {
	imageBase: normalizeBase(process.env.IMAGE_BASE_URL || '/image/'),
	oldShopLink: null,
});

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

export const applySiteRuntime = (settings: { imageBaseUrl: string; oldShopDomains: string }) => {
	runtime.imageBase = normalizeBase(settings.imageBaseUrl || process.env.IMAGE_BASE_URL || '/image/');
	runtime.oldShopLink = buildOldShopLink(settings.oldShopDomains);
};

/** Адреса папки фото старого магазину (OpenCart image/), з «/» в кінці */
export const imageBase = () => runtime.imageBase;

/** Регулярний вираз для посилань на старий магазин в описах або null */
export const oldShopLink = () => runtime.oldShopLink;
