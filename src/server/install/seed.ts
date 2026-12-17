/**
 * Початкові дані нової бази: мова, статуси наявності й замовлень, області України,
 * група характеристик за замовчуванням і налаштування магазину, які читає сайт (settings.ts).
 * Номери (id) збігаються з тими, на які спирається код: мова 1, «Немає в наявності» 5,
 * група характеристик за замовчуванням 11, країна Україна 220.
 */
import { Prisma, type PrismaClient } from '@prisma/client';
import { DEFAULT_ATTRIBUTE_GROUP_ID, LANGUAGE_ID } from '../admin/common';
import { OUT_OF_STOCK_STATUS_ID } from '../settings';

const COUNTRY_UA = 220;

const STOCK_STATUSES: Array<[number, string]> = [
	[OUT_OF_STOCK_STATUS_ID, 'Немає в наявності'],
	[6, 'Очікується через 2-3 дні'],
	[7, 'В наявності'],
	[8, 'Під замовлення'],
];

// Стандартні статуси OpenCart; статуси сайту (Нове, Очікує оплати, Відправлено…) адмінка додає сама
const ORDER_STATUSES: Array<[number, string]> = [
	[1, 'Очікування'],
	[2, 'В обробці'],
	[3, 'Доставлено'],
	[5, 'Завершено'],
	[7, 'Скасовано'],
	[8, 'Повернення'],
	[9, 'Скасування та анулювання'],
	[10, 'Помилкове'],
	[11, 'Відшкодоване'],
	[12, 'Змінене'],
	[13, 'Повне повернення'],
	[14, 'Не актуальне'],
	[15, 'Оброблене'],
	[16, 'Анульоване'],
];

// Області України (id як в OpenCart)
const ZONES: Array<[number, string, string]> = [
	[3480, 'Черкаська область', '71'],
	[3481, 'Чернігівська область', '74'],
	[3482, 'Чернівецька область', '77'],
	[3483, 'Крим', '43'],
	[3484, 'Дніпропетровська область', '12'],
	[3485, 'Донецька область', '14'],
	[3486, 'Івано-Франківська область', '26'],
	[3487, 'Херсонська область', '65'],
	[3488, 'Хмельницька область', '68'],
	[3489, 'Кіровоградська область', '35'],
	[3490, 'Київ', '30'],
	[3491, 'Київська область', '32'],
	[3492, 'Луганська область', '09'],
	[3493, 'Львівська область', '46'],
	[3494, 'Миколаївська область', '48'],
	[3495, 'Одеська область', '51'],
	[3496, 'Полтавська область', '53'],
	[3497, 'Рівненська область', '56'],
	[3498, 'Севастополь', '40'],
	[3499, 'Сумська область', '59'],
	[3500, 'Тернопільська область', '61'],
	[3501, 'Вінницька область', '05'],
	[3502, 'Волинська область', '07'],
	[3503, 'Закарпатська область', '21'],
	[3504, 'Запорізька область', '23'],
	[3505, 'Житомирська область', '18'],
	[4224, 'Харківська область', '63'],
];

const SETTINGS: Array<[string, string]> = [
	['config_stock_checkout', '0'],
	['config_order_status_id', '1'],
	['config_invoice_prefix', 'INV-'],
	['config_customer_group_id', '1'],
	['config_country_id', String(COUNTRY_UA)],
	['config_zone_id', '3491'],
	['config_currency', 'UAH'],
];

export const seedShop = async (db: PrismaClient, p: string) => {
	const t = (name: string) => Prisma.raw(`\`${p}${name}\``);
	await db.$executeRaw`
		INSERT INTO ${t('language')} (language_id, name, code, locale, image, directory, sort_order, status)
		VALUES (${LANGUAGE_ID}, 'Українська', 'uk-ua', 'uk_UA.UTF-8,uk_UA,uk-ua,uk,ukrainian', 'uk-ua.png', 'uk-ua', 1, 1)`;
	for (const [id, name] of STOCK_STATUSES) {
		await db.$executeRaw`INSERT INTO ${t('stock_status')} (stock_status_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})`;
	}
	for (const [id, name] of ORDER_STATUSES) {
		await db.$executeRaw`INSERT INTO ${t('order_status')} (order_status_id, language_id, name) VALUES (${id}, ${LANGUAGE_ID}, ${name})`;
	}
	for (const [id, name, code] of ZONES) {
		await db.$executeRaw`INSERT INTO ${t('zone')} (zone_id, country_id, name, code, status) VALUES (${id}, ${COUNTRY_UA}, ${name}, ${code}, 1)`;
	}
	await db.$executeRaw`INSERT INTO ${t('attribute_group')} (attribute_group_id, sort_order, show_on_site) VALUES (${DEFAULT_ATTRIBUTE_GROUP_ID}, 1000, 1)`;
	await db.$executeRaw`
		INSERT INTO ${t('attribute_group_description')} (attribute_group_id, language_id, name) VALUES (${DEFAULT_ATTRIBUTE_GROUP_ID}, ${LANGUAGE_ID}, 'Загальні')`;
	for (const [key, value] of SETTINGS) {
		await db.$executeRaw`INSERT INTO ${t('setting')} (store_id, code, \`key\`, value, serialized) VALUES (0, 'config', ${key}, ${value}, 0)`;
	}
};
