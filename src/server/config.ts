/**
 * Конфігурація встановленого магазину: доступ до бази й приставка таблиць.
 *
 * Береться зі змінних середовища (DATABASE_URL, DB_PREFIX, DB_APP_PREFIX) або з файлу
 * storage/config.json, який записує майстер установки (/install). Змінні мають перевагу.
 * Немає адреси бази — магазин не встановлено, і сайт веде на майстер установки.
 */
import fs from 'node:fs';
import path from 'node:path';

export interface StoreConfig {
	databaseUrl: string;
	prefix: string; // таблиці магазину: товари, категорії, замовлення… (типово ls_)
	appPrefix: string; // службові таблиці сайту: налаштування, користувачі адмінки… (типово <prefix>app_)
}

export const DEFAULT_PREFIX = 'ls_';
export const PREFIX_PATTERN = /^[a-z0-9_]{0,20}$/i;

export const configFile = () => path.resolve(process.env.STORE_CONFIG || path.join(process.cwd(), 'storage', 'config.json'));

const cache = globalThis as unknown as { storeConfig?: { value: StoreConfig | null } };

const checkPrefix = (value: string, name: string) => {
	if (!PREFIX_PATTERN.test(value)) throw new Error(`${name}: лише латиниця, цифри й «_», до 20 символів`);
	return value;
};

const read = (): StoreConfig | null => {
	let file: Partial<StoreConfig> = {};
	try {
		file = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
	} catch {
		// файлу немає — магазин ще не встановлено (або все задано змінними)
	}
	const databaseUrl = process.env.DATABASE_URL || file.databaseUrl || '';
	if (!databaseUrl) return null;
	const prefix = checkPrefix(process.env.DB_PREFIX ?? file.prefix ?? DEFAULT_PREFIX, 'Приставка таблиць');
	const appPrefix = checkPrefix(process.env.DB_APP_PREFIX || file.appPrefix || `${prefix}app_`, 'Приставка службових таблиць');
	return { databaseUrl, prefix, appPrefix };
};

/** Поточна конфігурація або null, якщо магазин не встановлено */
export const getConfig = (): StoreConfig | null => {
	cache.storeConfig ??= { value: read() };
	return cache.storeConfig.value;
};

export const isInstalled = () => getConfig() !== null;

/** Конфігурація для запитів до бази; без неї — зрозуміла помилка замість падіння драйвера */
export const requireConfig = (): StoreConfig => {
	const config = getConfig();
	if (!config) throw new Error('Магазин не встановлено: відкрийте /install');
	return config;
};

/** Записує конфігурацію (майстер установки). Файл доступний лише власнику — у ньому пароль бази */
export const saveConfig = (config: StoreConfig) => {
	checkPrefix(config.prefix, 'Приставка таблиць');
	checkPrefix(config.appPrefix, 'Приставка службових таблиць');
	const file = configFile();
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, JSON.stringify({ ...config, installedAt: new Date().toISOString() }, null, '\t'), { mode: 0o600 });
	cache.storeConfig = { value: read() };
};
