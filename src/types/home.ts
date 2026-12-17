// Головна сторінка: блоки, банер-карусель, розділи каталогу, рекомендовані товари, опис компанії

export type HomeBlock = 'banner' | 'sections' | 'recommended' | 'about';

export type BannerAspect = '21:9' | '3:1' | '16:9' | '4:1' | '2:1';
export type BannerMobileAspect = '1:1' | '4:5' | '4:3' | '16:9' | '2:1';
export type BannerTextPosition = 'left' | 'center' | 'right';

export interface HomeBanner {
	id: string;
	enabled: boolean;
	image: string; // фото для комп’ютера (обов’язкове): /images/banners/… або https://…
	imageMobile: string; // окреме фото для телефона; порожньо — те саме
	alt: string; // опис фото для пошуковиків і незрячих
	title: string; // заголовок поверх фото (необов’язковий)
	subtitle: string;
	buttonText: string; // текст кнопки; без нього клікабельний увесь банер
	link: string; // /categories/... або https://...
	newTab: boolean;
	textPosition: BannerTextPosition;
	textColor: 'light' | 'dark';
	overlay: number; // затемнення фото під текстом, 0–80 %
	startsAt: string; // показувати з (YYYY-MM-DD), порожньо — одразу
	endsAt: string; // показувати до (включно), порожньо — без обмеження
}

export interface SectionColumns {
	mobile: number; // до 768 px
	tablet: number; // від 768 px
	desktop: number; // від 1024 px
	wide: number; // 2K, від 2560 px
}

export interface HomeSettings {
	blocks: Array<{ key: HomeBlock; enabled: boolean }>; // порядок і видимість блоків

	bannerAutoplay: boolean;
	bannerInterval: number; // секунд між слайдами
	bannerAspect: BannerAspect;
	bannerMobileAspect: BannerMobileAspect;
	banners: HomeBanner[];

	sectionsTitle: string;
	sectionsColumns: SectionColumns;
	sectionsShowCount: boolean; // кількість товарів під назвою
	hiddenSections: number[]; // id кореневих категорій, прихованих на головній
	sectionOrder: number[]; // власний порядок розділів; решта — як у каталозі

	recommendedTitle: string;
	recommendedCount: number;

	aboutTitle: string;
	aboutHtml: string;
	aboutImage: string; // фото поруч з описом; порожньо — стандартне (public/images/about.jpg)
}

/** Те, що потрібно сторінці: лише активні зараз банери */
export type HomeView = Omit<HomeSettings, 'banners'> & { banners: HomeBanner[] };
