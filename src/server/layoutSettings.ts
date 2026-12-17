/**
 * Налаштування хедера й футера (app_setting, ключі «header» і «footer»).
 * Значення за замовчуванням повторюють вигляд сайту до появи налаштувань.
 */
import prisma from '../../prisma/lib/prisma';
import { cached, invalidateCache } from './cache';
import { ensureSiteTables } from './schema';
import { AdminError } from './adminAuth';
import { bool, int, str } from './admin/common';
import type { ColorScheme, FooterSettings, HeaderSettings, LayoutSettings, Sizes } from '@/types/layout';
import { DEFAULT_FOOTER, DEFAULT_HEADER } from '@/shared/layoutDefaults';
import { A } from '@/server/tables';

export { DEFAULT_FOOTER, DEFAULT_HEADER };

const COLOR = /^#[0-9a-f]{6}$/i;

const color = (value: unknown, field: string, fallback: string): string => {
	if (value === undefined || value === '') return fallback;
	const text = str(value, 7, field).toLowerCase();
	if (!COLOR.test(text)) throw new AdminError(`«${field}»: колір у форматі #rrggbb`);
	return text;
};

const scheme = (value: unknown): ColorScheme => (value === 'light' ? 'light' : 'dark');

const sizes = (value: unknown, field: string, fallback: Sizes, min: number, max: number): Sizes => {
	const body = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
	const one = (key: keyof Sizes, label: string) =>
		body[key] === undefined || body[key] === '' ? fallback[key] : int(body[key], `${field}: ${label}`, { min, max });
	return { mobile: one('mobile', 'телефон'), desktop: one('desktop', 'комп’ютер'), wide: one('wide', '2K') };
};

/** Посилання: сторінка сайту (/…) або http(s)://… */
const link = (value: unknown, field: string): string => {
	const raw = str(value, 500, field);
	if (!raw) return '';
	if (raw.startsWith('/') && !raw.startsWith('//') && !/[\s"'<>\\]/.test(raw)) return raw;
	try {
		const url = new URL(raw);
		if ((url.protocol === 'http:' || url.protocol === 'https:') && !/[\s"'<>]/.test(raw)) return raw;
	} catch {
		// нижче — помилка
	}
	throw new AdminError(`«${field}»: вкажіть адресу сторінки сайту (/…) або повне посилання https://…`);
};

const flag = (value: unknown, fallback: boolean) => (value === undefined ? fallback : bool(value));

export const parseHeaderSettings = (body: Record<string, unknown>): HeaderSettings => {
	const d = DEFAULT_HEADER;
	const top = (body.topBar && typeof body.topBar === 'object' ? body.topBar : {}) as Record<string, unknown>;
	const topBar = {
		enabled: flag(top.enabled, d.topBar.enabled),
		text: str(top.text, 300, 'Текст смуги-оголошення'),
		link: link(top.link, 'Посилання смуги-оголошення'),
		background: color(top.background, 'Фон смуги-оголошення', d.topBar.background),
		color: color(top.color, 'Колір тексту смуги-оголошення', d.topBar.color),
		dismissible: flag(top.dismissible, d.topBar.dismissible),
	};
	if (topBar.enabled && !topBar.text) throw new AdminError('Заповніть текст смуги-оголошення або вимкніть її');
	return {
		sticky: flag(body.sticky, d.sticky),
		background: color(body.background, 'Колір фону', d.background),
		scheme: scheme(body.scheme),
		accentColor: color(body.accentColor, 'Акцентний колір', d.accentColor),
		borderWidth: body.borderWidth === undefined ? d.borderWidth : int(body.borderWidth, 'Товщина лінії', { max: 10 }),
		logoHeight: sizes(body.logoHeight, 'Висота логотипу', d.logoHeight, 20, 200),
		paddingY: sizes(body.paddingY, 'Відступи', d.paddingY, 0, 80),
		showSearch: flag(body.showSearch, d.showSearch),
		searchPlaceholder: str(body.searchPlaceholder, 100, 'Підказка в пошуку') || d.searchPlaceholder,
		showPhone: flag(body.showPhone, d.showPhone),
		showPhoneNumber: flag(body.showPhoneNumber, d.showPhoneNumber),
		showAccount: flag(body.showAccount, d.showAccount),
		showMenu: flag(body.showMenu, d.showMenu),
		topBar,
	};
};

export const parseFooterSettings = (body: Record<string, unknown>): FooterSettings => {
	const d = DEFAULT_FOOTER;
	return {
		background: color(body.background, 'Колір фону', d.background),
		scheme: scheme(body.scheme),
		borderColor: color(body.borderColor, 'Колір лінії', d.borderColor),
		borderWidth: body.borderWidth === undefined ? d.borderWidth : int(body.borderWidth, 'Товщина лінії', { max: 10 }),
		paddingY: sizes(body.paddingY, 'Відступи', d.paddingY, 0, 120),
		logoHeight: sizes(body.logoHeight, 'Висота логотипу', d.logoHeight, 20, 200),
		showLogo: flag(body.showLogo, d.showLogo),
		showMenu: flag(body.showMenu, d.showMenu),
		showContacts: flag(body.showContacts, d.showContacts),
		showAddress: flag(body.showAddress, d.showAddress),
		textHtml: str(body.textHtml, 10_000, 'Текст у футері'),
		copyright: body.copyright === undefined ? d.copyright : str(body.copyright, 300, 'Копірайт'),
		showScrollTop: flag(body.showScrollTop, d.showScrollTop),
	};
};

const readSetting = async (name: string): Promise<Record<string, unknown>> => {
	const rows = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${A.setting} WHERE name = ${name}`;
	try {
		return rows[0] ? (JSON.parse(rows[0].value) as Record<string, unknown>) : {};
	} catch {
		console.error(`app_setting.${name} is not valid JSON — using defaults`);
		return {};
	}
};

const safeParse = <T>(parse: (body: Record<string, unknown>) => T, body: Record<string, unknown>, fallback: T, name: string): T => {
	try {
		return parse(body);
	} catch (error) {
		console.error(`app_setting.${name} is invalid — using defaults`, error);
		return fallback;
	}
};

export const getLayoutSettings = cached('site', async (): Promise<LayoutSettings> => {
	await ensureSiteTables();
	const [header, footer] = await Promise.all([readSetting('header'), readSetting('footer')]);
	return {
		header: safeParse(parseHeaderSettings, header, DEFAULT_HEADER, 'header'),
		footer: safeParse(parseFooterSettings, footer, DEFAULT_FOOTER, 'footer'),
	};
});

export const saveLayoutSetting = async (name: 'header' | 'footer', value: HeaderSettings | FooterSettings) => {
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT INTO ${A.setting} (name, value) VALUES (${name}, ${JSON.stringify(value)})
		ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	invalidateCache('site');
};
