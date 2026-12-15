/**
 * Налаштування сайту (klip_setting, ключ «site»). Значення за замовчуванням — поточні дані магазину,
 * тож без налаштувань сайт виглядає так само, як раніше.
 */
import { headers } from 'next/headers';
import prisma from '../../prisma/lib/prisma';
import { cached, invalidateCache } from './cache';
import { ensureSiteTables } from './schema';
import { AdminError } from './adminAuth';
import { int, str } from './admin/common';
import type { SiteSettings } from '@/types/site';

export const DEFAULT_SETTINGS: SiteSettings = {
	companyName: 'Klipster',
	siteUrl: '',
	logo: null,
	aboutHtml:
		'<p>KLIPSTER — український інтернет-магазин, який спеціалізується на продажу високоякісних автомобільних кліпс та інших кріпильних елементів для вашого авто.</p>' +
		'<p>Ми пропонуємо широкий вибір продукції, яка відповідає найвищим стандартам якості, щоб ви могли легко знайти та замінити необхідні деталі для свого автомобіля. Наші клієнти можуть розраховувати на компетентну підтримку та своєчасну доставку.</p>',
	homeTitle: 'Klipster — автомобільні кліпси та кріплення',
	homeDescription: 'Магазин автомобільних кліпс, кріплень та аксесуарів. Великий вибір за маркою та моделлю авто, доставка Новою Поштою по Україні.',
	phone: '+380930392656',
	email: 'info.klipster@gmail.com',
	viber: '+380930392656',
	telegram: 'https://t.me/+380930392656',
	address: '',
	workHours: '',
	requisitesRecipient: 'ФОП "БОЙЧУК Т.О."',
	requisitesIban: 'UA483052990000026004025026659',
	requisitesTaxId: '3158800560',
	minOrderSum: 200,
	freeShippingFrom: 1000,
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
		if (key === 'logo') result.logo = typeof value === 'string' && value ? value : null;
		else if (typeof DEFAULT_SETTINGS[key] === typeof value) (result as Record<string, unknown>)[key] = value;
	}
	return result;
});

export const saveSiteSettings = async (settings: SiteSettings) => {
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT INTO klip_setting (name, value) VALUES (${SETTINGS_KEY}, ${JSON.stringify(settings)})
		ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	invalidateCache('site');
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
	const logo = str(body.logo, 500, 'Логотип');
	if (logo && !/^\/uploads\/\d+\/[\w.-]+$/.test(logo) && !/^https:\/\//.test(logo)) {
		throw new AdminError('Логотип: завантажте файл або вкажіть https-адресу');
	}
	return {
		companyName: str(body.companyName, 100, 'Назва компанії', true),
		siteUrl: httpUrl(str(body.siteUrl, 200, 'Адреса сайту'), 'Адреса сайту'),
		logo: logo || null,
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
