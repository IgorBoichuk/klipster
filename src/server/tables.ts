/**
 * Назви таблиць з приставкою з конфігурації (див. config.ts).
 *
 *   T.product      → `ls_product`       таблиці магазину (структура як в OpenCart)
 *   A.setting      → `ls_app_setting`   службові таблиці сайту
 *
 * Підставляються в запити як готовий SQL-фрагмент: prisma.$queryRaw`SELECT … FROM ${T.product} p`.
 * Приставка перевіряється при читанні конфігурації (лише латиниця, цифри, «_»), тож це безпечно.
 */
import { Prisma } from '@prisma/client';
import prisma from '../../prisma/lib/prisma';
import { requireConfig } from './config';

type Tables = Record<string, Prisma.Sql>;

const NAME = /^[a-z0-9_]+$/;

const tables = (prefixOf: () => string): Tables =>
	new Proxy({} as Tables, {
		get(_target, key) {
			if (typeof key !== 'string' || !NAME.test(key)) throw new Error(`Невідома таблиця: ${String(key)}`);
			return Prisma.raw(`\`${prefixOf()}${key}\``);
		},
	});

/** Таблиці магазину */
export const T = tables(() => requireConfig().prefix);

/** Службові таблиці сайту */
export const A = tables(() => requireConfig().appPrefix);

/** Повна назва таблиці рядком (для повідомлень і перевірок) */
export const tableName = (name: string, app = false) => `${app ? requireConfig().appPrefix : requireConfig().prefix}${name}`;

/** Чи є таблиця в поточній базі (повна назва) */
export const tableExists = async (fullName: string) => {
	const rows = await prisma.$queryRaw<Array<{ found: bigint }>>`
		SELECT COUNT(*) AS found FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${fullName}`;
	return Number(rows[0]?.found) > 0;
};
