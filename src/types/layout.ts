// Хедер і футер сайту: розміри, кольори, які елементи показувати

/** Значення для трьох ширин екрана: телефон, комп’ютер (від 1280 px), 2K (від 2560 px) */
export interface Sizes {
	mobile: number;
	desktop: number;
	wide: number;
}

/** dark — темний фон зі світлими текстом та іконками; light — світлий фон з темними */
export type ColorScheme = 'dark' | 'light';

export interface HeaderSettings {
	sticky: boolean; // закріплений угорі під час прокрутки
	background: string; // #rrggbb
	scheme: ColorScheme;
	accentColor: string; // лінія знизу, активний пункт меню
	borderWidth: number; // товщина лінії знизу, px
	logoHeight: Sizes; // px
	paddingY: Sizes; // відступ зверху й знизу, px
	showSearch: boolean;
	searchPlaceholder: string;
	showPhone: boolean; // іконка телефону
	showPhoneNumber: boolean; // номер текстом біля іконки (на комп’ютері)
	showAccount: boolean; // іконка кабінету
	showMenu: boolean; // меню сторінок під шапкою (на комп’ютері)
	topBar: {
		enabled: boolean; // смуга-оголошення над шапкою
		text: string;
		link: string;
		background: string;
		color: string;
		dismissible: boolean; // відвідувач може закрити (запам’ятовується до зміни тексту)
	};
}

export interface FooterSettings {
	background: string;
	scheme: ColorScheme;
	borderColor: string; // лінія зверху
	borderWidth: number;
	paddingY: Sizes;
	logoHeight: Sizes;
	showLogo: boolean;
	showMenu: boolean;
	showContacts: boolean; // телефон, email, Viber, Telegram
	showAddress: boolean; // адреса й графік роботи з «Загальних»
	textHtml: string; // довільний текст (опис магазину, примітки)
	copyright: string; // {year} — поточний рік, {company} — назва компанії
	showScrollTop: boolean; // кнопка «Нагору»
}

export interface LayoutSettings {
	header: HeaderSettings;
	footer: FooterSettings;
}
