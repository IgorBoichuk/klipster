import type { NextApiRequest } from 'next';

const header = (req: NextApiRequest, name: string) => {
	const value = req.headers[name];
	return (Array.isArray(value) ? value[0] : value) ?? '';
};

/** Адреса сайту з запиту (за проксі — з X-Forwarded-*); SITE_URL і налаштування сайту мають перевагу (див. payments.ts) */
export const requestBase = (req: NextApiRequest) => {
	const host = header(req, 'x-forwarded-host') || header(req, 'host');
	const protocol = header(req, 'x-forwarded-proto') || 'http';
	return `${protocol}://${host}`;
};
