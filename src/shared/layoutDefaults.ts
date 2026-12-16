// Стандартні налаштування хедера й футера — вигляд сайту до змін в адмінці. Спільні для сервера й адмінки
import type { FooterSettings, HeaderSettings } from '@/types/layout';

export const DEFAULT_HEADER: HeaderSettings = {
	sticky: true,
	background: '#1d2020',
	scheme: 'dark',
	accentColor: '#ffc722',
	borderWidth: 3,
	logoHeight: { mobile: 46, desktop: 90, wide: 134 },
	paddingY: { mobile: 16, desktop: 16, wide: 24 },
	showSearch: true,
	searchPlaceholder: 'Пошук за назвою, артикулом або категорією',
	showPhone: true,
	showPhoneNumber: false,
	showAccount: true,
	showMenu: true,
	topBar: { enabled: false, text: '', link: '', background: '#ffc722', color: '#1d2020', dismissible: true },
};

export const DEFAULT_FOOTER: FooterSettings = {
	background: '#1d2020',
	scheme: 'dark',
	borderColor: '#e5e7eb',
	borderWidth: 2,
	paddingY: { mobile: 12, desktop: 24, wide: 40 },
	logoHeight: { mobile: 46, desktop: 90, wide: 134 },
	showLogo: true,
	showMenu: true,
	showContacts: true,
	showAddress: false,
	textHtml: '',
	copyright: '© {year} {company}. Усі права захищені.',
	showScrollTop: true,
};
