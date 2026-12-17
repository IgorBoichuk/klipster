/** Користувачі адмінки: список, додавання, редагування, видалення, зміна власного пароля */
import prisma from '../../../prisma/lib/prisma';
import { AdminError, deleteUserSessions, hashPassword, verifyPassword, type SessionUser } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { bool, str } from './common';
import { fromDbTimeOrNull } from '../dbTime';
import type { AdminUser } from '@/types/admin';
import { A } from '@/server/tables';

const MIN_PASSWORD = 8;
const LOGIN_PATTERN = /^[a-zA-Z0-9._@-]{3,50}$/;

export const parseName = (value: unknown) => str(value, 100, "Ім'я", true);

export const parseLogin = (value: unknown) => {
	const login = str(value, 50, 'Логін', true);
	if (!LOGIN_PATTERN.test(login)) {
		throw new AdminError('Логін: від 3 до 50 символів — латинські літери, цифри, крапка, дефіс, _ або @');
	}
	return login;
};

export const parsePassword = (value: unknown, login: string) => {
	const password = typeof value === 'string' ? value : '';
	if (password.length < MIN_PASSWORD) throw new AdminError(`Пароль має бути не коротшим за ${MIN_PASSWORD} символів`);
	if (password.length > 200) throw new AdminError('Пароль задовгий');
	if (password.toLowerCase() === login.toLowerCase()) throw new AdminError('Пароль не може збігатися з логіном');
	if (password.toLowerCase() === 'admin' || /^(.)\1+$/.test(password) || /^(12345678|123456789|password|qwerty123)$/i.test(password)) {
		throw new AdminError('Пароль надто простий');
	}
	return password;
};

const ensureLoginFree = async (login: string, exceptUserId = 0) => {
	const rows = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT user_id AS id FROM ${A.admin_user} WHERE login = ${login} AND user_id <> ${exceptUserId} LIMIT 1`;
	if (rows.length) throw new AdminError(`Логін «${login}» вже зайнятий`, 409);
};

const toIso = fromDbTimeOrNull;

export const listUsers = async (): Promise<AdminUser[]> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<
		Array<{ id: number; name: string; login: string; mustChange: number; createdAt: Date; lastLoginAt: Date | null }>
	>`
		SELECT user_id AS id, name, login, must_change_password AS mustChange, created_at AS createdAt, last_login_at AS lastLoginAt
		FROM ${A.admin_user} ORDER BY name, login`;
	return rows.map(row => ({
		id: Number(row.id),
		name: row.name,
		login: row.login,
		mustChangePassword: Boolean(Number(row.mustChange)),
		createdAt: toIso(row.createdAt),
		lastLoginAt: toIso(row.lastLoginAt),
	}));
};

export const createUser = async (body: Record<string, unknown>): Promise<{ id: number }> => {
	const name = parseName(body.name);
	const login = parseLogin(body.login);
	const password = parsePassword(body.password, login);
	// За замовчуванням новий користувач змінює пароль при першому вході
	const mustChange = body.mustChangePassword === undefined ? true : bool(body.mustChangePassword);
	await ensureLoginFree(login);
	await prisma.$executeRaw`
		INSERT INTO ${A.admin_user} (name, login, password_hash, must_change_password, created_at, updated_at)
		VALUES (${name}, ${login}, ${await hashPassword(password)}, ${mustChange ? 1 : 0}, NOW(), NOW())`;
	const [{ id }] = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT user_id AS id FROM ${A.admin_user} WHERE login = ${login} LIMIT 1`;
	return { id: Number(id) };
};

const getUserRow = async (id: number) => {
	const rows = await prisma.$queryRaw<Array<{ id: number; login: string; passwordHash: string }>>`
		SELECT user_id AS id, login, password_hash AS passwordHash FROM ${A.admin_user} WHERE user_id = ${id}`;
	if (!rows[0]) throw new AdminError('Користувача не знайдено', 404);
	return rows[0];
};

/** Редагування іншого користувача; пароль змінюється, лише якщо його ввели */
export const updateUser = async (id: number, body: Record<string, unknown>, current: SessionUser) => {
	await getUserRow(id);
	const name = parseName(body.name);
	const login = parseLogin(body.login);
	await ensureLoginFree(login, id);

	const newPassword = typeof body.password === 'string' && body.password ? parsePassword(body.password, login) : null;
	const mustChange = bool(body.mustChangePassword);

	await prisma.$executeRaw`
		UPDATE ${A.admin_user} SET name = ${name}, login = ${login}, must_change_password = ${mustChange ? 1 : 0}, updated_at = NOW()
		WHERE user_id = ${id}`;
	if (newPassword) {
		await prisma.$executeRaw`
			UPDATE ${A.admin_user} SET password_hash = ${await hashPassword(newPassword)} WHERE user_id = ${id}`;
		// Новий пароль — старі сесії цього користувача більше не діють
		await deleteUserSessions(id, id === current.id ? current.tokenHash : '');
	}
};

export const deleteUser = async (id: number, current: SessionUser) => {
	if (id === current.id) throw new AdminError('Не можна видалити самого себе', 409);
	await getUserRow(id);
	const [{ total }] = await prisma.$queryRaw<Array<{ total: bigint }>>`SELECT COUNT(*) AS total FROM ${A.admin_user}`;
	if (Number(total) <= 1) throw new AdminError('Не можна видалити останнього користувача', 409);
	await prisma.$executeRaw`DELETE FROM ${A.admin_user} WHERE user_id = ${id}`;
	await deleteUserSessions(id);
};

/** Зміна власних даних. Поточний пароль обов'язковий; при першому вході — обов'язковий і новий */
export const updateOwnAccount = async (body: Record<string, unknown>, current: SessionUser) => {
	const row = await getUserRow(current.id);
	const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
	if (!(await verifyPassword(currentPassword, row.passwordHash))) throw new AdminError('Поточний пароль невірний');

	const name = parseName(body.name);
	const login = parseLogin(body.login);
	await ensureLoginFree(login, current.id);

	const rawNew = typeof body.newPassword === 'string' ? body.newPassword : '';
	if (current.mustChangePassword && !rawNew) throw new AdminError('Вкажіть новий пароль');
	const newPassword = rawNew ? parsePassword(rawNew, login) : null;
	if (newPassword && newPassword === currentPassword) throw new AdminError('Новий пароль має відрізнятися від поточного');

	await prisma.$executeRaw`
		UPDATE ${A.admin_user} SET name = ${name}, login = ${login}, updated_at = NOW() WHERE user_id = ${current.id}`;
	if (newPassword) {
		await prisma.$executeRaw`
			UPDATE ${A.admin_user} SET password_hash = ${await hashPassword(newPassword)}, must_change_password = 0
			WHERE user_id = ${current.id}`;
		await deleteUserSessions(current.id, current.tokenHash);
	}
};
