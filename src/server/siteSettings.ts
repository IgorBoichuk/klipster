/**
 * Налаштування сайту (klip_setting, ключ «site»). Значення за замовчуванням — нейтральні:
 * назву, контакти й реквізити магазину вказують в адмінці (Налаштування → Загальні).
 */
import { headers } from 'next/headers';
import prisma from '../../prisma/lib/prisma';
import { cached, invalidateCache } from './cache';
import { ensureSiteTables } from './schema';
import { AdminError } from './adminAuth';
import { int, str } from './admin/common';
import { applySiteRuntime } from './siteRuntime';
import type { SiteSettings } from '@/types/site';

export const DEFAULT_SETTINGS: SiteSettings = {
	companyName: 'Lite store',
	siteUrl: '',
	logo: null,
	favicon: null,
	imageBaseUrl: '',
	oldShopDomains: '',
	aboutHtml: '<p>Lite store — інтернет-магазин з доставкою по Україні.</p>',
	homeTitle: 'Lite store — інтернет-магазин',
	homeDescription: 'Інтернет-магазин з доставкою по Україні.',
	phone: '',
	email: '',
	viber: '',
	telegram: '',
	address: '',
	workHours: '',
	requisitesRecipient: '',
	requisitesIban: '',
	requisitesTaxId: '',
	minOrderSum: 0,
	freeShippingFrom: 0,
};

const SETTINGS_KEY = 'site';

export const getSiteSettings = cached('site', async (): Promise<SiteSettings> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM klip_setting WHERE name = ${SETTINGS_KEY}`;
	let saved: Partial<SiteSettings> = {};
	try {
		saved = rows[0] ? JSON.parse(rows[0].value) : {};
	} catch {
		console.error('klip_setting.site is not valid JSON — using defaults');
	}
	// Лише відомі ключі потрібного типу — зайве з бази ігноруємо
	const result = { ...DEFAULT_SETTINGS };
	for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof SiteSettings>) {
		const value = saved[key];
		if (value === undefined) continue;
		if (key === 'logo' || key === 'favicon') result[key] = typeof value === 'string' && value ? value : null;
		else if (typeof DEFAULT_SETTINGS[key] === typeof value) (result as Record<string, unknown>)[key] = value;
	}
	applySiteRuntime(result);
	return result;
});

export const saveSiteSettings = async (settings: SiteSettings) => {
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT INTO klip_setting (name, value) VALUES (${SETTINGS_KEY}, ${JSON.stringify(settings)})
		ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	invalidateCache('site');
	applySiteRuntime(settings);
};

/** Адреса сайту без «/» в кінці: з налаштувань, SITE_URL або із заголовків запиту */
export const getBaseUrl = async (): Promise<string> => {
	const settings = await getSiteSettings();
	const configured = settings.siteUrl || process.env.SITE_URL || '';
	if (configured) return configured.replace(/\/+$/, '');
	const list = await headers();
	const host = list.get('x-forwarded-host') ?? list.get('host') ?? 'localhost:3000';
	const protocol = list.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
	return `${protocol}://${host}`;
};

// ---------- адмінка ----------

const httpUrl = (value: string, field: string) => {
	if (!value) return '';
	try {
		const url = new URL(value);
		if (url.protocol === 'http:' || url.protocol === 'https:') return value.replace(/\/+$/, '');
	} catch {
		// нижче — помилка
	}
	throw new AdminError(`Поле «${field}»: вкажіть адресу на кшталт https://example.com`);
};

/** Перевіряє налаштування з форми адмінки */
export const parseSiteSettings = (body: Record<string, unknown>): SiteSettings => {
	const image = (key: 'logo' | 'favicon', label: string) => {
		const value = str(body[key], 500, label);
		if (value && !/^\/uploads\/\d+\/[\w.-]+$/.test(value) && !/^https:\/\//.test(value)) {
			throw new AdminError(`${label}: завантажте файл або вкажіть https-адресу`);
		}
		return value || null;
	};
	const logo = image('logo', 'Логотип');
	const favicon = image('favicon', 'Фавікон');
	const imageBaseUrl = httpUrl(str(body.imageBaseUrl, 300, 'Папка фото старого магазину'), 'Папка фото старого магазину');
	const oldShopDomains = str(body.oldShopDomains, 500, 'Домени старого магазину')
		.split(/[\s,;]+/)
		.map(domain =>
			domain
				.trim()
				.toLowerCase()
				.replace(/^https?:\/\//, '')
				.replace(/^www\./, '')
				.replace(/\/.*$/, '')
		)
		.filter(Boolean);
	const wrongDomain = oldShopDomains.find(domain => !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain));
	if (wrongDomain) throw new AdminError(`Домени старого магазину: «${wrongDomain}» — вкажіть домен на кшталт old-shop.com`);
	return {
		companyName: str(body.companyName, 100, 'Назва компанії', true),
		siteUrl: httpUrl(str(body.siteUrl, 200, 'Адреса сайту'), 'Адреса сайту'),
		logo,
		favicon,
		imageBaseUrl: imageBaseUrl ? `${imageBaseUrl}/` : '',
		oldShopDomains: [...new Set(oldShopDomains)].join(', '),
		aboutHtml: str(body.aboutHtml, 50_000, 'Про компанію'),
		homeTitle: str(body.homeTitle, 255, 'Title головної'),
		homeDescription: str(body.homeDescription, 500, 'Description головної'),
		phone: str(body.phone, 32, 'Телефон'),
		email: str(body.email, 96, 'Email'),
		viber: str(body.viber, 64, 'Viber'),
		telegram: str(body.telegram, 200, 'Telegram'),
		address: str(body.address, 255, 'Адреса'),
		workHours: str(body.workHours, 255, 'Графік роботи'),
		requisitesRecipient: str(body.requisitesRecipient, 255, 'Отримувач'),
		requisitesIban: str(body.requisitesIban, 34, 'IBAN').replace(/\s+/g, ''),
		requisitesTaxId: str(body.requisitesTaxId, 20, 'РНОКПП/ЄДРПОУ'),
		minOrderSum: int(body.minOrderSum, 'Мінімальна сума замовлення', { max: 1_000_000 }),
		freeShippingFrom: int(body.freeShippingFrom, 'Безкоштовна доставка від', { max: 10_000_000 }),
	};
};
