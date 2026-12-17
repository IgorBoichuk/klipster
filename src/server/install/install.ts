/**
 * Майстер установки: перевірка бази, створення таблиць, початкові дані, перший адміністратор
 * і запис конфігурації (storage/config.json). Працює, лише поки магазин не встановлено.
 *
 * Як в OpenCart: якщо в базі вже є таблиці з указаною приставкою, користувач вибирає —
 * підключитися до них (existing) чи видалити їх і створити нову базу (new).
 */
import fs from 'node:fs';
import path from 'node:path';
import { Prisma, type PrismaClient } from '@prisma/client';
import { createPrisma } from '../../../prisma/lib/prisma';
import { configFile, DEFAULT_PREFIX, isInstalled, PREFIX_PATTERN, saveConfig } from '../config';
import { appTables } from '../schema';
import { AdminError, hashPassword } from '../adminAuth';
import { parseLogin, parseName, parsePassword } from '../admin/users';
import { DEFAULT_SETTINGS } from '../siteSettings';
import { SHOP_TABLES, shopTables } from './shopSchema';
import { seedShop } from './seed';
import { addDemoData } from './demo';

export interface DbInput {
	host: string;
	port: number;
	database: string;
	user: string;
	password: string;
	prefix: string;
}

export interface DbCheck {
	version: string;
	prefix: string;
	appPrefix: string;
	tables: string[]; // наявні таблиці з цією приставкою
	hasShop: boolean; // є таблиці магазину (можна підключитися)
	adminUsers: number; // користувачів адмінки в наявній базі
}

const MIN_NODE = 18;

const text = (value: unknown, field: string, max: number, required = true) => {
	const result = typeof value === 'string' ? value.trim() : '';
	if (required && !result) throw new AdminError(`Вкажіть «${field}»`);
	if (result.length > max) throw new AdminError(`«${field}»: до ${max} символів`);
	return result;
};

export const ensureNotInstalled = () => {
	if (isInstalled()) throw new AdminError('Магазин уже встановлено. Щоб встановити заново, видаліть файл storage/config.json', 403);
};

/** Перевірка сервера перед установкою: версія Node.js і права на запис у папку storage */
export const checkServer = () => {
	const nodeMajor = Number(process.versions.node.split('.')[0]);
	const storage = path.dirname(configFile());
	let writable = true;
	try {
		fs.mkdirSync(storage, { recursive: true });
		const probe = path.join(storage, `.write-test-${process.pid}`);
		fs.writeFileSync(probe, 'ok');
		fs.unlinkSync(probe);
	} catch {
		writable = false;
	}
	return {
		node: { version: process.versions.node, ok: nodeMajor >= MIN_NODE, required: `${MIN_NODE}+` },
		storage: { path: storage, ok: writable },
	};
};

export const parseDbInput = (body: Record<string, unknown>): DbInput => {
	const port = Number(body.port || 3306);
	if (!Number.isInteger(port) || port < 1 || port > 65535) throw new AdminError('Порт — число від 1 до 65535');
	const prefix = typeof body.prefix === 'string' ? body.prefix.trim() : DEFAULT_PREFIX;
	if (!PREFIX_PATTERN.test(prefix)) throw new AdminError('Приставка таблиць: лише латиниця, цифри й «_», до 20 символів');
	return {
		host: text(body.host || 'localhost', 'Сервер бази', 255),
		port,
		database: text(body.database, 'Назва бази', 64),
		user: text(body.user, 'Користувач бази', 80),
		password: typeof body.password === 'string' ? body.password : '',
		prefix,
	};
};

const databaseUrl = (input: DbInput) =>
	`mysql://${encodeURIComponent(input.user)}:${encodeURIComponent(input.password)}@${input.host.includes(':') ? `[${input.host}]` : input.host}:${input.port}/${encodeURIComponent(input.database)}`;

const appPrefixOf = (prefix: string) => `${prefix}app_`;

// Зрозумілі повідомлення замість технічних помилок драйвера
const explain = (error: unknown): never => {
	const code = (error as { errorCode?: string; code?: string }).errorCode ?? (error as { code?: string }).code;
	const messages: Record<string, string> = {
		P1000: 'Невірний користувач або пароль бази даних',
		P1001: 'Не вдалося з’єднатися з сервером бази. Перевірте адресу й порт',
		P1002: 'Сервер бази не відповідає. Перевірте адресу й порт',
		P1003: 'Бази даних з такою назвою не існує. Створіть її в панелі хостингу',
		P1010: 'Користувачу бази заборонено доступ до цієї бази. Надайте йому права в панелі хостингу',
		P1011: 'Помилка захищеного з’єднання з базою',
	};
	if (code && messages[code]) throw new AdminError(messages[code]);
	const message = error instanceof Error ? error.message : String(error);
	throw new AdminError(`Помилка бази даних: ${message.split('\n').filter(Boolean).pop()?.slice(0, 300) ?? 'невідома'}`);
};

const withDb = async <T>(input: DbInput, work: (db: PrismaClient) => Promise<T>): Promise<T> => {
	const db = createPrisma(databaseUrl(input));
	try {
		return await work(db);
	} catch (error) {
		if (error instanceof AdminError) throw error;
		return explain(error);
	} finally {
		await db.$disconnect().catch(() => undefined);
	}
};

// Потрібні вирази в DEFAULT (для колонок TEXT): MySQL 8.0.13+ або MariaDB 10.3+
const versionOk = (version: string) => {
	const [major, minor, patch] = version.split(/[.-]/).map(Number);
	if (/mariadb/i.test(version)) return major > 10 || (major === 10 && minor >= 3);
	return major > 8 || (major === 8 && (minor > 0 || patch >= 13));
};

const escapeLike = (value: string) => value.replace(/[\\%_]/g, char => `\\${char}`);

const listTables = async (db: PrismaClient, prefix: string) => {
	const rows = await db.$queryRaw<Array<{ name: string }>>`
		SELECT TABLE_NAME AS name FROM information_schema.TABLES
		WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE ${`${escapeLike(prefix)}%`} ORDER BY TABLE_NAME`;
	return rows.map(row => row.name);
};

/** Перевірка підключення і того, що вже є в базі з цією приставкою */
export const checkDatabase = (input: DbInput): Promise<DbCheck> =>
	withDb(input, async db => {
		const [{ version }] = await db.$queryRaw<Array<{ version: string }>>`SELECT VERSION() AS version`;
		if (!versionOk(version)) throw new AdminError(`Потрібен MySQL 8.0.13+ або MariaDB 10.3+, а на сервері ${version}`);
		const appPrefix = appPrefixOf(input.prefix);
		// Без приставки — лише таблиці, які створює установка (решту бази не чіпаємо)
		const own = new Set([...SHOP_TABLES.map(name => `${input.prefix}${name}`), ...appTableNames(appPrefix)]);
		const tables = input.prefix ? await listTables(db, input.prefix) : (await listTables(db, '')).filter(name => own.has(name));
		const hasShop = tables.includes(`${input.prefix}product`);
		let adminUsers = 0;
		if (tables.includes(`${appPrefix}admin_user`)) {
			const [{ total }] = await db.$queryRaw<Array<{ total: bigint }>>`SELECT COUNT(*) AS total FROM ${Prisma.raw(`\`${appPrefix}admin_user\``)}`;
			adminUsers = Number(total);
		}
		return { version, prefix: input.prefix, appPrefix, tables, hasShop, adminUsers };
	});

const appTableNames = (appPrefix: string) =>
	appTables(appPrefix)
		.map(sql => sql.match(/CREATE TABLE IF NOT EXISTS (\S+)/)?.[1] ?? '')
		.filter(Boolean);

interface InstallBody {
	mode: 'new' | 'existing';
	confirmWipe: boolean;
	storeName: string;
	email: string;
	admin: { name: string; login: string; password: string } | null;
	demo: boolean; // додати демонстраційні товари (лише для нової бази)
}

const parseInstallBody = (body: Record<string, unknown>, check: DbCheck): InstallBody => {
	const mode = body.mode === 'existing' ? 'existing' : 'new';
	const adminRaw = (body.admin ?? {}) as Record<string, unknown>;
	// Адміністратор обов'язковий, якщо в базі його ще немає; при підключенні до наявної — за бажанням
	const adminGiven = Boolean(adminRaw.login || adminRaw.password);
	const needAdmin = mode === 'new' || check.adminUsers === 0;
	let admin: InstallBody['admin'] = null;
	if (needAdmin || adminGiven) {
		const login = parseLogin(adminRaw.login);
		admin = { name: parseName(adminRaw.name || 'Адміністратор'), login, password: parsePassword(adminRaw.password, login) };
	}
	const email = text(body.email, 'Ел. пошта магазину', 96, false);
	if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AdminError('Ел. пошта магазину вказана невірно');
	return {
		mode,
		confirmWipe: body.confirmWipe === true,
		storeName: mode === 'new' ? text(body.storeName, 'Назва магазину', 100) : text(body.storeName, 'Назва магазину', 100, false),
		email,
		admin,
		demo: mode === 'new' && body.demo !== false,
	};
};

const quote = (name: string) => Prisma.raw(`\`${name}\``);

/** Установка. Повертає адресу адмінки */
export const runInstall = async (input: DbInput, body: Record<string, unknown>) => {
	const check = await checkDatabase(input);
	const options = parseInstallBody(body, check);
	const { prefix, appPrefix } = check;

	if (options.mode === 'existing' && !check.hasShop) {
		throw new AdminError(`У базі немає таблиць магазину з приставкою «${prefix}» — підключатися нема до чого. Виберіть створення нової бази`);
	}
	if (options.mode === 'new' && check.tables.length && !options.confirmWipe) {
		throw new AdminError(`У базі вже є ${check.tables.length} таблиць з приставкою «${prefix}». Підтвердьте їх видалення`);
	}

	await withDb(input, async db => {
		if (options.mode === 'new') {
			for (const name of check.tables) await db.$executeRaw`DROP TABLE IF EXISTS ${quote(name)}`;
			for (const sql of shopTables(prefix)) await db.$executeRawUnsafe(sql);
			await seedShop(db, prefix);
		}
		for (const sql of appTables(appPrefix)) await db.$executeRawUnsafe(sql);

		if (options.admin) {
			const { name, login, password } = options.admin;
			const taken = await db.$queryRaw<
				Array<{ id: number }>
			>`SELECT user_id AS id FROM ${quote(`${appPrefix}admin_user`)} WHERE login = ${login} LIMIT 1`;
			if (taken.length) throw new AdminError(`Користувач «${login}» уже є в адмінці — вкажіть інший логін або залиште поля адміністратора порожніми`);
			await db.$executeRaw`
				INSERT INTO ${quote(`${appPrefix}admin_user`)} (name, login, password_hash, must_change_password, created_at, updated_at)
				VALUES (${name}, ${login}, ${await hashPassword(password)}, 0, NOW(), NOW())`;
		}

		// Назва й пошта магазину — у налаштування сайту (решту заповнюють в адмінці)
		if (options.storeName || options.email) {
			const rows = await db.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${quote(`${appPrefix}setting`)} WHERE name = 'site'`;
			let site: Record<string, unknown> = {};
			try {
				site = rows[0] ? JSON.parse(rows[0].value) : {};
			} catch {
				site = {};
			}
			if (options.storeName) {
				const fresh = !rows[0];
				site.companyName = options.storeName;
				if (fresh) {
					site.homeTitle = `${options.storeName} — інтернет-магазин`;
					site.aboutHtml = `<p>${options.storeName.replace(/[<>&"]/g, '')} — інтернет-магазин з доставкою по Україні.</p>`;
					site.homeDescription = DEFAULT_SETTINGS.homeDescription;
				}
			}
			if (options.email) site.email = options.email;
			await db.$executeRaw`
				INSERT INTO ${quote(`${appPrefix}setting`)} (name, value) VALUES ('site', ${JSON.stringify(site)})
				ON DUPLICATE KEY UPDATE value = VALUES(value)`;
		}
	});

	saveConfig({ databaseUrl: databaseUrl(input), prefix, appPrefix });

	// Демо-товари — уже через звичайне підключення сайту; збій не скасовує установку
	let demo: { categories: number; products: number } | null = null;
	let warning = '';
	if (options.demo) {
		try {
			demo = await addDemoData();
		} catch (error) {
			console.error('Demo data failed:', error);
			warning = 'Магазин встановлено, але демонстраційні товари додати не вдалося — подробиці в журналі сервера';
		}
	}
	return { adminUrl: '/admin/login', demo, warning };
};
