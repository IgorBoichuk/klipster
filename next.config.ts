import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
	reactStrictMode: true,
	images: {
		// Фото товарів і категорій беруться з OpenCart-магазину (див. IMAGE_BASE_URL у src/server/catalog.ts)
		remotePatterns: [
			{
				protocol: 'https',
				hostname: 'genox.com.ua',
				pathname: '/image/**',
			},
		],
		// Якщо хочете, щоб Next.js оптимізував зображення, цей рядок можна видалити.
		unoptimized: true,
	},
	// output: 'export',
	// output: 'standalone',
};

export default nextConfig;
