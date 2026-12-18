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

const CONFIG_PATH = path.join('storage', 'config.json');

/**
 * Де лежить config.json. Типово — storage/ поруч із server.js (сервер сам переходить у свою папку).
 * Якщо процес запущено з іншої робочої папки (наприклад, вручну через next start), шукаємо
 * ще біля запущеного файлу й вище за ним — щоб магазин не вважав себе невстановленим.
 */
export const configFile = () => {
	if (process.env.STORE_CONFIG) return path.resolve(process.env.STORE_CONFIG);
	const primary = path.resolve(process.cwd(), CONFIG_PATH);
	if (fs.existsSync(primary)) return primary;
	let dir = process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : '';
	for (let level = 0; dir && level < 6; level++) {
		const candidate = path.join(dir, CONFIG_PATH);
		if (fs.existsSync(candidate)) return candidate;
		const parent = path.dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}
	return primary;
};

// Знайдену конфігурацію тримаємо в пам'яті; «не встановлено» перевіряємо знову не частіше ніж раз на 5 с,
// щоб випадковий збій читання файлу не робив магазин «невстановленим» до перезапуску
const RETRY_MS = 5000;
const cache = globalThis as unknown as { storeConfig?: { value: StoreConfig | null; at: number } };

const checkPrefix = (value: string, name: string) => {
	if (!PREFIX_PATTERN.test(value)) throw new Error(`${name}: лише латиниця, цифри й «_», до 20 символів`);
	return value;
};

const read = (): StoreConfig | null => {
	let file: Partial<StoreConfig> = {};
	try {
		file = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
	} catch (error) {
		// файлу немає — магазин ще не встановлено (або все задано змінними); інші збої — в журнал
		if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`Не вдалося прочитати ${configFile()}:`, error);
	}
	const databaseUrl = process.env.DATABASE_URL || file.databaseUrl || '';
	if (!databaseUrl) return null;
	const prefix = checkPrefix(process.env.DB_PREFIX ?? file.prefix ?? DEFAULT_PREFIX, 'Приставка таблиць');
	const appPrefix = checkPrefix(process.env.DB_APP_PREFIX || file.appPrefix || `${prefix}app_`, 'Приставка службових таблиць');
	return { databaseUrl, prefix, appPrefix };
};

/** Поточна конфігурація або null, якщо магазин не встановлено */
export const getConfig = (): StoreConfig | null => {
	const cached = cache.storeConfig;
	if (cached && (cached.value || Date.now() - cached.at < RETRY_MS)) return cached.value;
	cache.storeConfig = { value: read(), at: Date.now() };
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
	cache.storeConfig = { value: read(), at: Date.now() };
};
