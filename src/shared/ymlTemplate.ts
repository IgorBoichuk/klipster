// Стандартна структура XML-прайсу (YML: Prom, Rozetka, Hotline…). Профіль експорту може мати свою —
// її редагують у вікні «Структура XML»; порожнє значення в профілі означає цей шаблон
export const DEFAULT_YML_TEMPLATE = `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="{{date}}">
<shop>
	<name>{{shop.name}}</name>
	<company>{{shop.company}}</company>
	<url>{{shop.url}}</url>
	<currencies><currency id="{{shop.currency}}" rate="1"/></currencies>
	<categories>
		{{#each categories}}
		<category id="{{id}}"{{#if parentId}} parentId="{{parentId}}"{{/if}}>{{name}}</category>
		{{/each}}
	</categories>
	<offers>
		{{#each offers}}
		<offer id="{{id}}" available="{{available}}">
			{{#if url}}
			<url>{{url}}</url>
			{{/if}}
			<price>{{price}}</price>
			{{#if oldPrice}}
			<oldprice>{{oldPrice}}</oldprice>
			{{/if}}
			<currencyId>{{currency}}</currencyId>
			{{#if categoryId}}
			<categoryId>{{categoryId}}</categoryId>
			{{/if}}
			{{#each pictures}}
			<picture>{{this}}</picture>
			{{/each}}
			<name>{{name}}</name>
			{{#if vendor}}
			<vendor>{{vendor}}</vendor>
			{{/if}}
			{{#if vendorCode}}
			<vendorCode>{{vendorCode}}</vendorCode>
			{{/if}}
			<stock_quantity>{{quantity}}</stock_quantity>
			{{#if description}}
			<description>{{cdata description}}</description>
			{{/if}}
			{{#each params}}
			<param name="{{name}}">{{value}}</param>
			{{/each}}
		</offer>
		{{/each}}
	</offers>
</shop>
</yml_catalog>
`;

// Rozetka: https://sellerhelp.rozetka.com.ua/p185-pricelist-requirements.html
// Обов'язкові: price, currencyId, categoryId, picture (HTTPS, 1–15), vendor, stock_quantity, name, description (CDATA), param.
// Ціна до знижки — price_old (має бути більшою за price). name_ua / description_ua — українською (без них — автопереклад)
const ROZETKA_TEMPLATE = `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="{{date}}">
<shop>
	<name>{{shop.name}}</name>
	<company>{{shop.company}}</company>
	<url>{{shop.url}}</url>
	<currencies>
		<currency id="UAH" rate="1"/>
	</currencies>
	<categories>
		{{#each categories}}
		<category id="{{id}}"{{#if parentId}} parentId="{{parentId}}"{{/if}}>{{name}}</category>
		{{/each}}
	</categories>
	<offers>
		{{#each offers}}
		<offer id="{{id}}" available="{{available}}">
			{{#if url}}
			<url>{{url}}</url>
			{{/if}}
			<price>{{price}}</price>
			{{#if oldPrice}}
			<price_old>{{oldPrice}}</price_old>
			{{/if}}
			<currencyId>UAH</currencyId>
			<categoryId>{{categoryId}}</categoryId>
			{{#each pictures}}
			<picture>{{this}}</picture>
			{{/each}}
			<vendor>{{vendor}}</vendor>
			{{#if sku}}
			<article>{{sku}}</article>
			{{/if}}
			<stock_quantity>{{quantity}}</stock_quantity>
			<name>{{name}}</name>
			<name_ua>{{name}}</name_ua>
			<description>{{cdata description}}</description>
			<description_ua>{{cdata description}}</description_ua>
			{{#each params}}
			<param name="{{name}}">{{value}}</param>
			{{/each}}
		</offer>
		{{/each}}
	</offers>
</shop>
</yml_catalog>
`;

// Prom.ua: YML-імпорт. Офіційна довідка: https://support.prom.ua/hc/uk/articles/360004963538
// selling_type: r — роздріб, w — опт, u — опт і роздріб, s — послуга. Фото — до 10.
// Кількість — quantity_in_stock. Описи з HTML — у CDATA. name_ua / description_ua оновлюються лише разом
const PROM_TEMPLATE = `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="{{date}}">
<shop>
	<name>{{shop.name}}</name>
	<company>{{shop.company}}</company>
	<url>{{shop.url}}</url>
	<currencies>
		<currency id="UAH" rate="1"/>
	</currencies>
	<categories>
		{{#each categories}}
		<category id="{{id}}"{{#if parentId}} parentId="{{parentId}}"{{/if}}>{{name}}</category>
		{{/each}}
	</categories>
	<offers>
		{{#each offers}}
		<offer id="{{id}}" available="{{available}}" selling_type="r">
			{{#if url}}
			<url>{{url}}</url>
			{{/if}}
			<price>{{price}}</price>
			{{#if oldPrice}}
			<oldprice>{{oldPrice}}</oldprice>
			{{/if}}
			<currencyId>UAH</currencyId>
			<categoryId>{{categoryId}}</categoryId>
			{{#each pictures}}
			<picture>{{this}}</picture>
			{{/each}}
			<name>{{name}}</name>
			<name_ua>{{name}}</name_ua>
			{{#if vendor}}
			<vendor>{{vendor}}</vendor>
			{{/if}}
			{{#if sku}}
			<vendorCode>{{sku}}</vendorCode>
			{{/if}}
			<quantity_in_stock>{{quantity}}</quantity_in_stock>
			<description>{{cdata description}}</description>
			<description_ua>{{cdata description}}</description_ua>
			{{#each params}}
			<param name="{{name}}">{{value}}</param>
			{{/each}}
		</offer>
		{{/each}}
	</offers>
</shop>
</yml_catalog>
`;

// Kasta: інструкція «Завантаження контенту XML формат» (hub.kasta.ua). Структура як у Rozetka.
// Обов'язкові: currencies (лише UAH), categories, offer id (латиниця й цифри), currencyId, categoryId, picture (1–20), vendor, article.
// price_old — рекомендована (перекреслена) ціна, має бути ≥ price; без неї товар показує помилку, тому підставляємо price.
// Опис — до 5000 символів, без посилань. Для одягу/взуття обов'язкові param «Колір» і «Розмір»
const KASTA_TEMPLATE = `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="{{date}}">
<shop>
	<name>{{shop.name}}</name>
	<currencies>
		<currency id="UAH" rate="1"/>
	</currencies>
	<categories>
		{{#each categories}}
		<category id="{{id}}"{{#if parentId}} parentId="{{parentId}}"{{/if}}>{{name}}</category>
		{{/each}}
	</categories>
	<offers>
		{{#each offers}}
		<offer id="{{id}}" available="{{available}}">
			<name_ua>{{name}}</name_ua>
			<article>{{#if sku}}{{sku}}{{else}}{{id}}{{/if}}</article>
			<currencyId>UAH</currencyId>
			<categoryId>{{categoryId}}</categoryId>
			<price>{{price}}</price>
			<price_old>{{#if oldPrice}}{{oldPrice}}{{else}}{{price}}{{/if}}</price_old>
			<stock_quantity>{{quantity}}</stock_quantity>
			{{#each pictures}}
			<picture>{{this}}</picture>
			{{/each}}
			<vendor>{{vendor}}</vendor>
			{{#if description}}
			<description_ua>{{cdata description}}</description_ua>
			{{/if}}
			{{#each params}}
			<param name="{{name}}">{{value}}</param>
			{{/each}}
		</offer>
		{{/each}}
	</offers>
</shop>
</yml_catalog>
`;

// Епіцентр: за офіційним прикладом admin.epicentrm.com.ua/assets/files/template.xml — без <shop> і <categories>,
// категорія й бренд — тегами з атрибутом code (коди з довідників Епіцентру), назва й опис — з атрибутом lang,
// опис — HTML, екранований (&lt;p&gt;), характеристики — param з paramcode / valuecode
const EPICENTR_TEMPLATE = `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="{{date}}">
	<offers>
		{{#each offers}}
		<offer id="{{id}}" available="{{available}}">
			<price>{{price}}</price>
			{{#if oldPrice}}
			<price_old>{{oldPrice}}</price_old>
			{{/if}}
			<category code="{{categoryId}}">{{categoryName}}</category>
			<attribute_set code="{{categoryId}}">{{categoryName}}</attribute_set>
			<name lang="ua">{{name}}</name>
			{{#each pictures}}
			<picture>{{this}}</picture>
			{{/each}}
			{{#if description}}
			<description lang="ua">{{description}}</description>
			{{/if}}
			{{#if vendor}}
			<vendor code="">{{vendor}}</vendor>
			{{/if}}
			{{#each params}}
			<param name="{{name}}" paramcode="">{{value}}</param>
			{{/each}}
			{{#if width}}
			<width>{{width}}</width>
			{{/if}}
			{{#if height}}
			<height>{{height}}</height>
			{{/if}}
		</offer>
		{{/each}}
	</offers>
</yml_catalog>
`;

// Алло: FAQ маркетплейсу (allo.ua/ua/marketplace-faq). Обов'язкові: company, categories, offer id, name, price, currencyId (UAH),
// categoryId, vendor, param. Необов'язкові: url, salePrice — акційна ціна (тоді price — звичайна).
// picture, description, stock_quantity — стандартні теги YML (у FAQ не розписані — звірте з вимогами в кабінеті Алло)
const ALLO_TEMPLATE = `<?xml version="1.0" encoding="UTF-8"?>
<yml_catalog date="{{date}}">
<shop>
	<name>{{shop.name}}</name>
	<company>{{shop.company}}</company>
	<url>{{shop.url}}</url>
	<currencies>
		<currency id="UAH" rate="1"/>
	</currencies>
	<categories>
		{{#each categories}}
		<category id="{{id}}"{{#if parentId}} parentId="{{parentId}}"{{/if}}>{{name}}</category>
		{{/each}}
	</categories>
	<offers>
		{{#each offers}}
		<offer id="{{id}}" available="{{available}}">
			{{#if url}}
			<url>{{url}}</url>
			{{/if}}
			<price>{{regularPrice}}</price>
			{{#if oldPrice}}
			<salePrice>{{price}}</salePrice>
			{{/if}}
			<currencyId>UAH</currencyId>
			<categoryId>{{categoryId}}</categoryId>
			{{#each pictures}}
			<picture>{{this}}</picture>
			{{/each}}
			<name>{{name}}</name>
			<vendor>{{vendor}}</vendor>
			{{#if sku}}
			<vendorCode>{{sku}}</vendorCode>
			{{/if}}
			<stock_quantity>{{quantity}}</stock_quantity>
			{{#if description}}
			<description>{{cdata description}}</description>
			{{/if}}
			{{#each params}}
			<param name="{{name}}">{{value}}</param>
			{{/each}}
		</offer>
		{{/each}}
	</offers>
</shop>
</yml_catalog>
`;

export interface TemplatePreset {
	key: string;
	label: string;
	template: string;
	note: string;
}

/** Готові структури під маркетплейси — обирається у вікні «Структура XML», далі редагується як завгодно */
export const YML_PRESETS: TemplatePreset[] = [
	{
		key: 'standard',
		label: 'Стандартний YML',
		template: DEFAULT_YML_TEMPLATE,
		note: 'Загальний формат YML — підходить більшості маркетплейсів і агрегаторів.',
	},
	{
		key: 'rozetka',
		label: 'Rozetka',
		template: ROZETKA_TEMPLATE,
		note:
			'За вимогами Rozetka: обов’язкові бренд, фото (лише HTTPS, до 15), кількість, опис і характеристики; стара ціна — price_old. ' +
			'Назва й опис подаються також українською (name_ua, description_ua). Категорію Rozetka можна вказати атрибутом rz_id у <category>.',
	},
	{
		key: 'prom',
		label: 'Prom.ua',
		template: PROM_TEMPLATE,
		note:
			'Для імпорту на Prom.ua: selling_type="r" — роздріб (w — опт, u — опт і роздріб, s — послуга), фото до 10, кількість — quantity_in_stock, ' +
			'стара ціна — oldprice. Бренд підтягнеться, якщо він є в довіднику Prom.',
	},
	{
		key: 'kasta',
		label: 'Kasta',
		template: KASTA_TEMPLATE,
		note:
			'За інструкцією Kasta: обов’язкові бренд, артикул (без нього береться id товару) і фото (1–20); price_old — рекомендована ціна, не нижча за price. ' +
			'Опис — до 5000 символів і без посилань. Для одягу та взуття додайте характеристики «Колір» і «Розмір». Категорію Rozetka можна вказати атрибутом rz_id.',
	},
	{
		key: 'epicentr',
		label: 'Епіцентр',
		template: EPICENTR_TEMPLATE,
		note:
			'За офіційним шаблоном Епіцентру. Категорії, бренди й характеристики там мають коди з довідників Епіцентру (атрибути code, paramcode, valuecode): ' +
			'у шаблоні замість кодів категорій стоять id ваших категорій, а code бренду й paramcode порожні — заповніть їх або зіставте в кабінеті продавця.',
	},
	{
		key: 'allo',
		label: 'Алло',
		template: ALLO_TEMPLATE,
		note:
			'За FAQ маркетплейсу Алло: обов’язкові company, назва, ціна, валюта, категорія, бренд і характеристики; salePrice — акційна ціна (тоді price — звичайна). ' +
			'Теги фото, опису й кількості у FAQ не розписані — тут стандартні YML; звірте з вимогами в кабінеті продавця Алло.',
	},
];

export interface TemplateVariable {
	name: string;
	description: string;
}

export interface TemplateVariableGroup {
	title: string;
	items: TemplateVariable[];
}

/** Довідка у вікні редактора: які дані можна підставити */
export const YML_TEMPLATE_VARIABLES: TemplateVariableGroup[] = [
	{
		title: 'Загальні',
		items: [
			{ name: 'date', description: 'дата й час формування, «2026-12-18 10:30» (київський час)' },
			{ name: 'shop.name', description: 'назва магазину (Налаштування сайту → назва компанії)' },
			{ name: 'shop.company', description: 'те саме, для тегу <company>' },
			{ name: 'shop.url', description: 'адреса сайту' },
			{ name: 'shop.currency', description: 'валюта, UAH' },
			{ name: 'count', description: 'кількість товарів у файлі' },
		],
	},
	{
		title: 'Категорії — {{#each categories}}',
		items: [
			{ name: 'id', description: 'id категорії' },
			{ name: 'parentId', description: 'id батьківської категорії (порожньо для верхнього рівня)' },
			{ name: 'name', description: 'назва' },
			{ name: 'path', description: 'повний шлях, «Техніка > Пилососи»' },
		],
	},
	{
		title: 'Товари — {{#each offers}}',
		items: [
			{ name: 'id', description: 'id товару' },
			{ name: 'available', description: '«true» / «false»: є на складі й увімкнений' },
			{ name: 'inStock', description: 'те саме для {{#if inStock}}' },
			{ name: 'status', description: 'товар увімкнений (для {{#if status}})' },
			{ name: 'url', description: 'посилання на товар на сайті' },
			{ name: 'price', description: 'ціна продажу (з акцією, множником і округленням профілю)' },
			{ name: 'oldPrice', description: 'звичайна ціна, якщо діє акція; інакше порожньо' },
			{ name: 'regularPrice', description: 'звичайна ціна завжди' },
			{ name: 'currency', description: 'валюта, UAH' },
			{ name: 'categoryId', description: 'id основної категорії' },
			{ name: 'categoryName', description: 'назва основної категорії' },
			{ name: 'categoryPath', description: 'шлях основної категорії' },
			{ name: 'name', description: 'назва товару' },
			{ name: 'model', description: 'модель' },
			{ name: 'sku', description: 'артикул' },
			{ name: 'vendorCode', description: 'артикул (те саме, що sku)' },
			{ name: 'vendor', description: 'бренд: виробник товару, а якщо не вказаний — характеристика «Бренд»' },
			{ name: 'quantity', description: 'кількість на складі' },
			{ name: 'description', description: 'опис (HTML) — краще {{cdata description}}' },
			{ name: 'picture', description: 'головне фото' },
			{ name: 'pictures', description: 'усі фото (до 10): {{#each pictures}}{{this}}{{/each}}' },
			{ name: 'params', description: 'характеристики: {{#each params}}{{name}} — {{value}}{{/each}}' },
			{ name: 'ean, upc, mpn', description: 'коди товару' },
			{ name: 'weight, length, width, height', description: 'вага й розміри' },
			{ name: 'label', description: 'мітка товару' },
		],
	},
	{
		title: 'Синтаксис',
		items: [
			{ name: '{{name}}', description: 'значення, екрановане для XML (& < > ")' },
			{ name: '{{{name}}}', description: 'значення як є, без екранування' },
			{ name: '{{cdata description}}', description: 'значення в <![CDATA[ … ]]>' },
			{ name: '{{#each список}} … {{/each}}', description: 'повторити для кожного елемента; всередині {{this}}, {{@index}}, {{@first}}, {{@last}}' },
			{ name: '{{#if поле}} … {{else}} … {{/if}}', description: 'якщо поле не порожнє (0, «», порожній список — порожні)' },
			{ name: '{{#unless поле}} … {{/unless}}', description: 'якщо поле порожнє' },
			{ name: '{{! коментар }}', description: 'не потрапляє у файл' },
		],
	},
];
