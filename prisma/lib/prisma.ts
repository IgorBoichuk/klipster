import { PrismaClient } from '@prisma/client';

// В режимі розробки Next.js перезавантажує модулі при кожній зміні коду.
// Без глобального кешу кожне перезавантаження створювало б нове підключення до БД.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
	globalForPrisma.prisma = prisma;
}

export default prisma;
