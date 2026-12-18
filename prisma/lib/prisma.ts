import { PrismaClient } from '@prisma/client';
import { requireConfig } from '../../src/server/config';

// Клієнт створюється при першому запиті з адресою бази з конфігурації (див. src/server/config.ts)
// і перестворюється, якщо адреса змінилась — наприклад, одразу після майстра установки.
// Глобальний кеш: у режимі розробки Next.js перезавантажує модулі, і без нього кожне
// перезавантаження відкривало б нове підключення до бази.
const holder = globalThis as unknown as { prismaHolder?: { url: string; client: PrismaClient } };

// Типово Prisma відкриває до «ядра процесора × 2 + 1» підключень: на хостингу з десятками ядер це впирається
// в ліміт підключень MySQL на користувача. Для магазину вистачає 10; своє значення можна задати в адресі бази.
const POOL_LIMIT = 10;
const withPoolLimit = (url: string) => {
	if (/[?&]connection_limit=/.test(url)) return url;
	return `${url}${url.includes('?') ? '&' : '?'}connection_limit=${POOL_LIMIT}`;
};

export const getPrisma = (): PrismaClient => {
	const { databaseUrl } = requireConfig();
	if (holder.prismaHolder?.url !== databaseUrl) {
		holder.prismaHolder?.client.$disconnect().catch(() => undefined);
		holder.prismaHolder = { url: databaseUrl, client: new PrismaClient({ datasourceUrl: withPoolLimit(databaseUrl) }) };
	}
	return holder.prismaHolder.client;
};

/** Окремий клієнт для перевірки доступу в майстрі установки; після роботи — $disconnect() */
export const createPrisma = (databaseUrl: string) => new PrismaClient({ datasourceUrl: databaseUrl });

// Звичний `prisma.$queryRaw…` у всьому коді — через поточного клієнта
const prisma = new Proxy({} as PrismaClient, {
	get(_target, key) {
		const client = getPrisma();
		const value = Reflect.get(client, key, client);
		return typeof value === 'function' ? value.bind(client) : value;
	},
});

export default prisma;
