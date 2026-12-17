import prisma from '../../prisma/lib/prisma';
import { T } from '@/server/tables';

/** Налаштування магазину з адмінки OpenCart (setting), які потрібні сайту */
export interface ShopSettings {
	stockCheckout: boolean; // чи можна замовляти товари, яких немає на складі
	orderStatusId: number; // статус нового замовлення («Очікування»)
	invoicePrefix: string;
	customerGroupId: number;
	countryId: number;
	zoneId: number;
	currencyCode: string;
}

const DEFAULTS: ShopSettings = {
	stockCheckout: false,
	orderStatusId: 1,
	invoicePrefix: 'INV-',
	customerGroupId: 1,
	countryId: 220,
	zoneId: 0,
	currencyCode: 'UAH',
};

const CACHE_TTL = 10 * 60 * 1000;
let cache: { value: ShopSettings; loadedAt: number } | null = null;

export const getShopSettings = async (): Promise<ShopSettings> => {
	if (cache && Date.now() - cache.loadedAt < CACHE_TTL) return cache.value;

	const rows = await prisma.$queryRaw<Array<{ key: string; value: string }>>`
		SELECT \`key\`, value FROM ${T.setting}
		WHERE store_id = 0 AND \`key\` IN ('config_stock_checkout', 'config_order_status_id', 'config_invoice_prefix',
			'config_customer_group_id', 'config_country_id', 'config_zone_id', 'config_currency')`;
	const map = new Map(rows.map(row => [row.key, row.value]));
	const int = (key: string, fallback: number) => {
		const value = Number(map.get(key));
		return Number.isInteger(value) && value > 0 ? value : fallback;
	};

	const value: ShopSettings = {
		stockCheckout: map.get('config_stock_checkout') === '1',
		orderStatusId: int('config_order_status_id', DEFAULTS.orderStatusId),
		invoicePrefix: map.get('config_invoice_prefix') ?? DEFAULTS.invoicePrefix,
		customerGroupId: int('config_customer_group_id', DEFAULTS.customerGroupId),
		countryId: int('config_country_id', DEFAULTS.countryId),
		zoneId: int('config_zone_id', DEFAULTS.zoneId),
		currencyCode: map.get('config_currency') || DEFAULTS.currencyCode,
	};
	cache = { value, loadedAt: Date.now() };
	return value;
};

/**
 * Чи можна замовити товар — так само, як вирішує OpenCart:
 * якщо в адмінці вимкнено «Замовлення без наявності», потрібен залишок на складі.
 */
export const isOrderable = (quantity: number, stockStatusId: number, settings: ShopSettings) =>
	quantity > 0 || (settings.stockCheckout && stockStatusId !== OUT_OF_STOCK_STATUS_ID);

export const OUT_OF_STOCK_STATUS_ID = 5; // «Немає в наявності»
