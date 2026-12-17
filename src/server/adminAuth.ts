/**
 * Вхід в адмінку: користувачі й сесії в базі (app_admin_user, app_admin_session).
 *
 * Поки в базі немає жодного користувача, діє вхід admin / admin. Після такого входу
 * адмінка вимагає змінити пароль, і admin / admin більше не працює.
 * У cookie — випадковий токен; у базі зберігається лише його SHA-256.
 */
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { NextApiRequest, NextApiResponse } from 'next';
import prisma from '../../prisma/lib/prisma';
import { ensureSiteTables } from './schema';
import { A } from '@/server/tables';

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const SESSION_COOKIE = 'store_admin';
const SESSION_HOURS = 12;
const DEFAULT_LOGIN = 'admin';
const DEFAULT_PASSWORD = 'admin';

export class AdminError extends Error {
	constructor(
		message: string,
		public status = 400,
		public code?: string
	) {
		super(message);
	}
}

export interface SessionUser {
	id: number;
	name: string;
	login: string;
	mustChangePassword: boolean;
	tokenHash: string;
}

// ---------- паролі ----------

// Формат: scrypt:<сіль hex>:<хеш hex>
export const hashPassword = async (password: string): Promise<string> => {
	const salt = randomBytes(16);
	const hash = await scrypt(password, salt, 64);
	return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
};

export const verifyPassword = async (password: string, stored: string): Promise<boolean> => {
	const [scheme, saltHex, hashHex] = stored.split(':');
	if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
	const expected = Buffer.from(hashHex, 'hex');
	const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
};

// Для неіснуючого логіна теж рахуємо хеш, щоб час відповіді не видавав, які логіни є
const DUMMY_HASH = hashPassword('dummy-password');

/** Перший запуск: якщо користувачів немає, створюємо admin / admin з обов'язковою зміною пароля */
const ensureBootstrapUser = async () => {
	await ensureSiteTables();
	const [{ total }] = await prisma.$queryRaw<Array<{ total: bigint }>>`SELECT COUNT(*) AS total FROM ${A.admin_user}`;
	if (Number(total) > 0) return;
	await prisma.$executeRaw`
		INSERT IGNORE INTO ${A.admin_user} (name, login, password_hash, must_change_password, created_at, updated_at)
		VALUES ('Адміністратор', ${DEFAULT_LOGIN}, ${await hashPassword(DEFAULT_PASSWORD)}, 1, NOW(), NOW())`;
};

export const authenticate = async (login: string, password: string) => {
	await ensureBootstrapUser();
	const rows = await prisma.$queryRaw<Array<{ id: number; passwordHash: string; mustChange: number }>>`
		SELECT user_id AS id, password_hash AS passwordHash, must_change_password AS mustChange
		FROM ${A.admin_user} WHERE login = ${login} LIMIT 1`;
	const user = rows[0];
	const valid = await verifyPassword(password, user?.passwordHash ?? (await DUMMY_HASH));
	return user && valid ? { id: Number(user.id), mustChangePassword: Boolean(Number(user.mustChange)) } : null;
};

// ---------- сесії ----------

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const createSession = async (userId: number, ip: string): Promise<string> => {
	const token = randomBytes(32).toString('base64url');
	await prisma.$executeRaw`DELETE FROM ${A.admin_session} WHERE expires_at < NOW()`;
	await prisma.$executeRaw`
		INSERT INTO ${A.admin_session} (token_hash, user_id, expires_at, created_at, ip)
		VALUES (${hashToken(token)}, ${userId}, NOW() + INTERVAL ${SESSION_HOURS} HOUR, NOW(), ${ip})`;
	await prisma.$executeRaw`UPDATE ${A.admin_user} SET last_login_at = NOW() WHERE user_id = ${userId}`;
	return token;
};

export const sessionCookie = (token: string) => {
	const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
	return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${secure}`;
};

export const clearedSessionCookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;

export const deleteSession = (tokenHash: string) => prisma.$executeRaw`DELETE FROM ${A.admin_session} WHERE token_hash = ${tokenHash}`;

/** Завершує сесії користувача (крім поточної, якщо вказано) — після зміни пароля чи видалення */
export const deleteUserSessions = (userId: number, exceptTokenHash = '') =>
	prisma.$executeRaw`DELETE FROM ${A.admin_session} WHERE user_id = ${userId} AND token_hash <> ${exceptTokenHash}`;

export const getSessionUser = async (req: NextApiRequest): Promise<SessionUser | null> => {
	const token = req.cookies[SESSION_COOKIE];
	if (!token || token.length > 100) return null;
	await ensureSiteTables();
	const tokenHash = hashToken(token);
	const rows = await prisma.$queryRaw<Array<{ id: number; name: string; login: string; mustChange: number }>>`
		SELECT u.user_id AS id, u.name, u.login, u.must_change_password AS mustChange
		FROM ${A.admin_session} s
		JOIN ${A.admin_user} u ON u.user_id = s.user_id
		WHERE s.token_hash = ${tokenHash} AND s.expires_at > NOW()
		LIMIT 1`;
	const row = rows[0];
	return row ? { id: Number(row.id), name: row.name, login: row.login, mustChangePassword: Boolean(Number(row.mustChange)), tokenHash } : null;
};

// ---------- запити ----------

export const header = (req: NextApiRequest, name: string) => {
	const value = req.headers[name];
	return (Array.isArray(value) ? value[0] : value) ?? '';
};

export const clientIp = (req: NextApiRequest) => (header(req, 'x-forwarded-for').split(',')[0].trim() || req.socket.remoteAddress || '').slice(0, 45);

// Запити, що змінюють дані, мають іти з цього ж сайту (захист від CSRF)
export const isSameOrigin = (req: NextApiRequest) => {
	const origin = header(req, 'origin');
	if (!origin) return false;
	try {
		return new URL(origin).host === (header(req, 'x-forwarded-host') || header(req, 'host'));
	} catch {
		return false;
	}
};

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';
type Handler = (req: NextApiRequest, res: NextApiResponse, user: SessionUser) => Promise<unknown>;

interface AdminApiOptions {
	// Дозволено й тоді, коли користувач ще має змінити пароль (профіль, вихід)
	allowBeforePasswordChange?: boolean;
}

/** Обгортка API адмінки: перевіряє сесію, метод і походження запиту, перетворює помилки на JSON */
export const adminApi =
	(handlers: Partial<Record<Method, Handler>>, options: AdminApiOptions = {}) =>
	async (req: NextApiRequest, res: NextApiResponse) => {
		res.setHeader('Cache-Control', 'no-store');
		const method = (req.method ?? 'GET') as Method;
		const handler = handlers[method];
		if (!handler) {
			res.setHeader('Allow', Object.keys(handlers).join(', '));
			return res.status(405).json({ error: 'Method not allowed' });
		}
		try {
			const user = await getSessionUser(req);
			if (!user) return res.status(401).json({ error: 'Потрібно увійти в адмінку' });
			if (method !== 'GET' && !isSameOrigin(req)) return res.status(403).json({ error: 'Запит відхилено' });
			if (user.mustChangePassword && !options.allowBeforePasswordChange) {
				return res.status(403).json({ error: 'Спершу змініть пароль', code: 'PASSWORD_CHANGE_REQUIRED' });
			}
			const result = await handler(req, res, user);
			if (!res.headersSent) res.status(200).json(result ?? { ok: true });
		} catch (error) {
			if (error instanceof AdminError) return res.status(error.status).json({ error: error.message, code: error.code });
			console.error(`Admin API ${req.method} ${req.url} failed:`, error);
			res.status(500).json({ error: 'Помилка сервера. Спробуйте ще раз.' });
		}
	};
