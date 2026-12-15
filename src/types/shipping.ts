// Поштові служби: налаштування, доставка замовлення, електронні накладні (ЕН)

export type Carrier = 'novaposhta' | 'ukrposhta';
export type Payer = 'Recipient' | 'Sender';

export interface NovaPoshtaSettings {
	enabled: boolean; // показувати покупцям
	apiKey: string; // в адмінку не віддається — лише ознака hasApiKey
	senderRef: string; // контрагент-відправник (з кабінету)
	senderName: string;
	contactRef: string; // контактна особа відправника
	contactName: string;
	senderPhone: string;
	senderCityRef: string;
	senderCityName: string;
	senderWarehouseRef: string; // відділення, з якого відправляємо
	senderWarehouseName: string;
	payer: Payer; // хто платить за доставку (якщо замовлення не на безкоштовну доставку)
	paymentMethod: 'Cash' | 'NonCash'; // форма оплати доставки, коли платить відправник
	cargoType: 'Parcel' | 'Cargo';
	weight: number; // кг
	length: number; // см
	width: number;
	height: number;
	description: string; // опис вантажу в ЕН
	autoSync: boolean; // щодобове оновлення міст і відділень
}

export interface UkrposhtaSettings {
	enabled: boolean;
	sandbox: boolean; // тестовий сервер dev.ukrposhta.ua
	bearer: string; // PROD_BEARER_ECOM — в адмінку не віддається
	token: string; // PROD_COUNTERPARTY_TOKEN — в адмінку не віддається
	senderUuid: string; // клієнт-відправник
	senderName: string;
	shipmentType: 'STANDARD' | 'EXPRESS';
	payer: Payer;
	weight: number; // г
	length: number; // см — найдовша сторона
	width: number;
	height: number;
	description: string;
}

export interface ShippingSettings {
	novaposhta: NovaPoshtaSettings;
	ukrposhta: UkrposhtaSettings;
}

/** Налаштування для адмінки: секрети приховані */
export interface ShippingSettingsView {
	novaposhta: Omit<NovaPoshtaSettings, 'apiKey'> & { hasApiKey: boolean; apiKeyHint: string };
	ukrposhta: Omit<UkrposhtaSettings, 'bearer' | 'token'> & { hasBearer: boolean; hasToken: boolean; bearerHint: string; tokenHint: string };
	sync: NpSyncStatus;
}

export interface NpSyncStatus {
	running: boolean;
	lastRunAt: string | null;
	ok: boolean | null;
	cities: number;
	warehouses: number;
	error: string | null;
	source: 'own' | 'opencart'; // звідки зараз беруться міста й відділення на сайті
}

export interface NpSenderInfo {
	senderRef: string;
	senderName: string;
	contacts: Array<{ ref: string; name: string; phone: string }>;
}

/** Доставка замовлення (klip_order_delivery) */
export interface OrderDelivery {
	carrier: Carrier;
	service: 'warehouse' | 'courier';
	cityRef: string; // Нова Пошта
	cityName: string;
	area: string;
	warehouseRef: string; // Нова Пошта
	warehouseName: string;
	address: string; // кур'єр НП: вулиця, будинок, квартира
	postcode: string; // Укрпошта: індекс відділення
}

export interface OrderShipment {
	carrier: Carrier;
	number: string; // номер ЕН / штрихкод
	ref: string; // Ref НП / uuid Укрпошти
	cost: number | null; // вартість доставки, якщо служба повернула
	createdAt: string;
	createdBy: string;
}

/** Параметри ЕН, які можна змінити перед створенням */
export interface ShipmentParams {
	payer: Payer;
	weight: number; // кг для НП, г для Укрпошти
	length: number;
	width: number;
	height: number;
	declaredPrice: number;
	description: string;
	// кур'єр НП — адреса окремими полями
	street?: string;
	house?: string;
	flat?: string;
	// Укрпошта
	postcode?: string;
	middleName?: string;
}
