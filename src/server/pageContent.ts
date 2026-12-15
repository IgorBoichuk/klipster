/** Текст сторінки з адмінки → частини для рендеру: HTML і вбудовані блоки [contacts] / [requisites] */
import { sanitizeHtml } from './html';
import type { SiteSettings } from '@/types/site';

export type PageBlock = { type: 'html'; html: string } | { type: 'contacts' } | { type: 'requisites' };

const escapeHtml = (text: string) =>
	text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** {company_name}, {phone}, … → значення з налаштувань (екрановані) */
export const fillPlaceholders = (text: string, settings: SiteSettings) => {
	const values: Record<string, string> = {
		company_name: settings.companyName,
		phone: settings.phone,
		email: settings.email,
		address: settings.address,
		work_hours: settings.workHours,
		min_order_sum: String(settings.minOrderSum),
		free_shipping_from: String(settings.freeShippingFrom),
	};
	return text.replace(/\{([a-z_]+)\}/g, (match, key: string) => (key in values ? escapeHtml(values[key]) : match));
};

export const renderPageBlocks = (content: string, settings: SiteSettings): PageBlock[] =>
	content
		.split(/(\[contacts\]|\[requisites\])/)
		.map((part): PageBlock | null => {
			if (part === '[contacts]') return { type: 'contacts' };
			if (part === '[requisites]') return { type: 'requisites' };
			// Порожні <p></p> навколо шорткоду лишаються після редактора — прибираємо
			const html = sanitizeHtml(fillPlaceholders(part, settings)).replace(/<p>\s*<\/p>/g, '').trim();
			return html ? { type: 'html', html } : null;
		})
		.filter((block): block is PageBlock => block !== null);
