/**
 * Налаштування головної сторінки (app_setting, ключ «home»): порядок і видимість блоків,
 * банер-карусель, розділи каталогу, рекомендовані товари, опис компанії.
 * Поки налаштування не збережені, опис компанії береться зі старого поля загальних налаштувань.
 */
import { randomUUID } from 'node:crypto';
import prisma from '../../prisma/lib/prisma';
import { cached, invalidateCache } from './cache';
import { ensureSiteTables } from './schema';
import { AdminError } from './adminAuth';
import { bool, int, str } from './admin/common';
import { getSiteSettings } from './siteSettings';
import type { BannerAspect, BannerMobileAspect, BannerTextPosition, HomeBanner, HomeBlock, HomeSettings, HomeView } from '@/types/home';
import { A } from '@/server/tables';

const SETTINGS_KEY = 'home';

export const HOME_BLOCKS: HomeBlock[] = ['banner', 'sections', 'recommended', 'about'];
export const BANNER_ASPECTS: BannerAspect[] = ['21:9', '3:1', '16:9', '4:1', '2:1'];
export const BANNER_MOBILE_ASPECTS: BannerMobileAspect[] = ['1:1', '4:5', '4:3', '16:9', '2:1'];
const TEXT_POSITIONS: BannerTextPosition[] = ['left', 'center', 'right'];
const MAX_BANNERS = 20;

// Стандартні слайди нового магазину: фото в public/images/banners, текст і кнопка — поверх фото (правляться в адмінці)
const defaultBanner = (
	id: string,
	fields: Pick<HomeBanner, 'title' | 'subtitle' | 'buttonText' | 'link' | 'alt'> & { textColor: HomeBanner['textColor'] }
): HomeBanner => ({
	id,
	enabled: true,
	image: `/images/banners/${id}.webp`,
	imageMobile: `/images/banners/${id}-mobile.webp`,
	newTab: false,
	textPosition: 'left',
	overlay: 25,
	startsAt: '',
	endsAt: '',
	...fields,
});

export const DEFAULT_BANNERS: HomeBanner[] = [
	defaultBanner('lite-store-welcome', {
		title: 'Ласкаво просимо до Lite store',
		subtitle: 'Усе потрібне в одному місці: зручний каталог і швидке оформлення замовлення',
		buttonText: 'До каталогу',
		link: '/categories',
		alt: 'Lite store — інтернет-магазин',
		textColor: 'light',
	}),
	defaultBanner('lite-store-prices', {
		title: 'Вигідні ціни щодня',
		subtitle: 'Слідкуйте за акціями та новинками в нашому каталозі',
		buttonText: 'Переглянути товари',
		link: '/categories',
		alt: 'Акції та знижки Lite store',
		textColor: 'dark',
	}),
	defaultBanner('lite-store-delivery', {
		title: 'Доставка по всій Україні',
		subtitle: 'Новою Поштою у відділення, поштомат або кур’єром',
		buttonText: 'Умови доставки',
		link: '/delivery',
		alt: 'Доставка Lite store',
		textColor: 'dark',
	}),
];

export const DEFAULT_HOME: HomeSettings = {
	blocks: HOME_BLOCKS.map(key => ({ key, enabled: true })),
	bannerAutoplay: true,
	bannerInterval: 6,
	bannerAspect: '3:1',
	bannerMobileAspect: '4:3',
	banners: DEFAULT_BANNERS,
	sectionsTitle: 'Розділи',
	sectionsColumns: { mobile: 2, tablet: 3, desktop: 4, wide: 5 },
	sectionsShowCount: true,
	hiddenSections: [],
	sectionOrder: [],
	recommendedTitle: 'Рекомендовані товари',
	recommendedCount: 6,
	aboutTitle: '',
	aboutHtml: '',
	aboutImage: '',
};

const oneOf = <T extends string>(value: unknown, list: readonly T[], fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Фото: збережене сайтом (/images/папка/файл, /uploads/id/файл) або https-посилання */
const imageUrl = (value: unknown, field: string, required = false): string => {
	const raw = str(value, 500, field, required);
	if (!raw) return '';
	if (/^\/images\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*$/i.test(raw) && !raw.includes('..')) return raw;
	if (/^\/uploads\/\d+\/[\w.-]+$/.test(raw) && !raw.includes('..')) return raw;
	if (/^https:\/\/[^\s"'<>]+$/i.test(raw)) return raw;
	throw new AdminError(`«${field}»: завантажте фото або вкажіть посилання https://…`);
};

/** Посилання: сторінка цього сайту (/categories/...) або повна адреса http(s) */
const linkUrl = (value: unknown, field: string): string => {
	const raw = str(value, 500, field);
	if (!raw) return '';
	if (raw.startsWith('/') && !raw.startsWith('//') && !/[\s"'<>\\]/.test(raw)) return raw;
	try {
		const url = new URL(raw);
		if ((url.protocol === 'http:' || url.protocol === 'https:') && !/[\s"'<>]/.test(raw)) return raw;
	} catch {
		// нижче — помилка
	}
	throw new AdminError(`«${field}»: вкажіть адресу сторінки сайту (/categories/…) або повне посилання https://…`);
};

const dateValue = (value: unknown, field: string): string => {
	const raw = str(value, 10, field);
	if (!raw) return '';
	if (!DATE.test(raw) || Number.isNaN(Date.parse(raw))) throw new AdminError(`«${field}»: невірна дата`);
	return raw;
};

const columns = (value: unknown, field: string, fallback: number) =>
	value === undefined || value === '' ? fallback : int(value, field, { min: 1, max: 8 });

const idArray = (value: unknown, field: string): number[] => {
	if (value == null) return [];
	if (!Array.isArray(value) || value.length > 500) throw new AdminError(`Невірне значення «${field}»`);
	return Array.from(new Set(value.map(item => int(item, field, { min: 1 }))));
};

const parseBanner = (value: unknown, index: number): HomeBanner => {
	if (!value || typeof value !== 'object') throw new AdminError('Невірні дані банера');
	const body = value as Record<string, unknown>;
	const label = `Слайд ${index + 1}`;
	const id = typeof body.id === 'string' && /^[\w-]{1,64}$/.test(body.id) ? body.id : randomUUID();
	const startsAt = dateValue(body.startsAt, `${label}: показувати з`);
	const endsAt = dateValue(body.endsAt, `${label}: показувати до`);
	if (startsAt && endsAt && endsAt < startsAt) throw new AdminError(`${label}: дата закінчення раніша за дату початку`);
	const link = linkUrl(body.link, `${label}: посилання`);
	const buttonText = str(body.buttonText, 40, `${label}: текст кнопки`);
	if (buttonText && !link) throw new AdminError(`${label}: для кнопки потрібне посилання`);
	return {
		id,
		enabled: body.enabled === undefined ? true : bool(body.enabled),
		image: imageUrl(body.image, `${label}: фото`, true),
		imageMobile: imageUrl(body.imageMobile, `${label}: фото для телефона`),
		alt: str(body.alt, 200, `${label}: опис фото (alt)`),
		title: str(body.title, 120, `${label}: заголовок`),
		subtitle: str(body.subtitle, 300, `${label}: підзаголовок`),
		buttonText,
		link,
		newTab: bool(body.newTab),
		textPosition: oneOf(body.textPosition, TEXT_POSITIONS, 'left'),
		textColor: body.textColor === 'dark' ? 'dark' : 'light',
		overlay: body.overlay === undefined ? 30 : int(body.overlay, `${label}: затемнення`, { max: 80 }),
		startsAt,
		endsAt,
	};
};

/** Перевіряє налаштування з форми адмінки */
export const parseHomeSettings = (body: Record<string, unknown>): HomeSettings => {
	const rawBlocks = Array.isArray(body.blocks) ? (body.blocks as Array<Record<string, unknown>>) : [];
	const blocks: HomeSettings['blocks'] = [];
	for (const item of rawBlocks) {
		const key = item && typeof item === 'object' ? oneOf(item.key, HOME_BLOCKS, 'banner') : null;
		if (key && item.key === key && !blocks.some(block => block.key === key)) blocks.push({ key, enabled: bool(item.enabled) });
	}
	// Блоки, яких немає у формі, — в кінець увімкненими (наприклад, нові в наступних версіях)
	for (const key of HOME_BLOCKS) if (!blocks.some(block => block.key === key)) blocks.push({ key, enabled: true });

	const banners = Array.isArray(body.banners) ? body.banners : [];
	if (banners.length > MAX_BANNERS) throw new AdminError(`Забагато слайдів (максимум ${MAX_BANNERS})`);
	const rawColumns = (body.sectionsColumns ?? {}) as Record<string, unknown>;
	const defaults = DEFAULT_HOME.sectionsColumns;

	return {
		blocks,
		bannerAutoplay: bool(body.bannerAutoplay),
		bannerInterval: int(body.bannerInterval, 'Інтервал прокрутки', { min: 2, max: 30 }),
		bannerAspect: oneOf(body.bannerAspect, BANNER_ASPECTS, DEFAULT_HOME.bannerAspect),
		bannerMobileAspect: oneOf(body.bannerMobileAspect, BANNER_MOBILE_ASPECTS, DEFAULT_HOME.bannerMobileAspect),
		banners: banners.map(parseBanner),
		sectionsTitle: str(body.sectionsTitle, 100, 'Заголовок розділів'),
		sectionsColumns: {
			mobile: columns(rawColumns.mobile, 'Розділів у ряд: телефон', defaults.mobile),
			tablet: columns(rawColumns.tablet, 'Розділів у ряд: планшет', defaults.tablet),
			desktop: columns(rawColumns.desktop, 'Розділів у ряд: комп’ютер', defaults.desktop),
			wide: columns(rawColumns.wide, 'Розділів у ряд: 2K', defaults.wide),
		},
		sectionsShowCount: bool(body.sectionsShowCount),
		hiddenSections: idArray(body.hiddenSections, 'Приховані розділи'),
		sectionOrder: idArray(body.sectionOrder, 'Порядок розділів'),
		recommendedTitle: str(body.recommendedTitle, 100, 'Заголовок рекомендованих'),
		recommendedCount: int(body.recommendedCount, 'Кількість рекомендованих', { min: 1, max: 24 }),
		aboutTitle: str(body.aboutTitle, 100, 'Заголовок опису'),
		aboutHtml: str(body.aboutHtml, 50_000, 'Опис компанії'),
		aboutImage: imageUrl(body.aboutImage, 'Фото біля опису'),
	};
};

export const getHomeSettings = cached('site', async (): Promise<HomeSettings> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${A.setting} WHERE name = ${SETTINGS_KEY}`;
	if (!rows[0]) {
		// Ще не зберігали: опис — зі старого поля «Про компанію» загальних налаштувань
		const site = await getSiteSettings();
		return { ...DEFAULT_HOME, aboutHtml: site.aboutHtml };
	}
	try {
		const saved = JSON.parse(rows[0].value) as Record<string, unknown>;
		return parseHomeSettings({ ...DEFAULT_HOME, ...saved });
	} catch (error) {
		console.error('app_setting.home is invalid — using defaults', error);
		return { ...DEFAULT_HOME, aboutHtml: (await getSiteSettings()).aboutHtml };
	}
});

export const saveHomeSettings = async (settings: HomeSettings) => {
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT INTO ${A.setting} (name, value) VALUES (${SETTINGS_KEY}, ${JSON.stringify(settings)})
		ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	invalidateCache('site');
};

/** Сьогоднішня дата за київським часом (YYYY-MM-DD) — для розкладу показу банерів */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());

/** Для сайту: лише увімкнені банери, чий період показу триває зараз */
export const getHomeView = async (): Promise<HomeView> => {
	const settings = await getHomeSettings();
	const date = today();
	return {
		...settings,
		banners: settings.banners.filter(
			banner => banner.enabled && (!banner.startsAt || banner.startsAt <= date) && (!banner.endsAt || banner.endsAt >= date)
		),
	};
};
