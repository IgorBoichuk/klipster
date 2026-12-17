import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
	reactStrictMode: true,
	images: {
		// Фото віддаються як є: з папки сайту або з адреси старого магазину (Налаштування → «Папка фото старого магазину»)
		unoptimized: true,
	},
	// Самодостатній сервер для розгортання без npm install (npm run package)
	output: 'standalone',
};

export default nextConfig;
