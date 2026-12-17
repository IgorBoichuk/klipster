// Налаштування сайту з адмінки (публічні: усе це показується на сайті)
import type { PublicPaymentOption } from './payments';

export interface SiteSettings {
	companyName: string;
	siteUrl: string; // https://example.com — для canonical, sitemap і Open Graph; порожньо — з адреси запиту
	logo: string | null; // /uploads/… або null — стандартний логотип
	favicon: string | null; // /uploads/… або null — стандартна іконка вкладки
	imageBaseUrl: string; // папка фото старого магазину OpenCart (https://old-shop.com/image/); порожньо — IMAGE_BASE_URL або /image/
	oldShopDomains: string; // домени старого магазину: посилання на них в описах ведуть на сторінки цього сайту
	aboutHtml: string; // блок «Про нас» на головній
	homeTitle: string;
	homeDescription: string;
	phone: string;
	email: string;
	viber: string; // номер телефону для Viber
	telegram: string; // посилання t.me/… або @username
	address: string;
	workHours: string;
	requisitesRecipient: string;
	requisitesIban: string;
	requisitesTaxId: string;
	minOrderSum: number;
	freeShippingFrom: number; // 0 — без безкоштовної доставки
}

export interface MenuItem {
	title: string;
	href: string;
}

// Те, що отримують клієнтські компоненти через контекст
export interface PublicSite {
	settings: SiteSettings;
	menu: MenuItem[];
	shipping: { novaposhta: boolean; ukrposhta: boolean }; // служби доставки, доступні покупцям
	payments: PublicPaymentOption[]; // способи оплати, доступні покупцям
}

export interface SitePage {
	id: number;
	slug: string;
	title: string;
	content: string;
	metaTitle: string;
	metaDescription: string;
	status: boolean;
	showInMenu: boolean;
	sortOrder: number;
	updatedAt: string | null;
}
