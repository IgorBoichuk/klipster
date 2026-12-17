// Виконується один раз при старті сервера Next.js
export async function register() {
	if (process.env.NEXT_RUNTIME === 'nodejs') {
		// Адреси фото й домени старого магазину з налаштувань — до першого запиту
		const { getSiteSettings } = await import('./server/siteSettings');
		await getSiteSettings().catch(error => console.error('Site settings preload failed:', error));
		const { scheduleNpSync } = await import('./server/shipping/npSync');
		scheduleNpSync();
		const { scheduleTracking } = await import('./server/shipping/tracking');
		scheduleTracking();
		const { scheduleIeTasks } = await import('./server/importExport/tasks');
		scheduleIeTasks();
	}
}
