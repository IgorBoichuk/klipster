// Виконується один раз при старті сервера Next.js
export async function register() {
	if (process.env.NEXT_RUNTIME === 'nodejs') {
		const { scheduleNpSync } = await import('./server/shipping/npSync');
		scheduleNpSync();
		const { scheduleTracking } = await import('./server/shipping/tracking');
		scheduleTracking();
		const { scheduleIeTasks } = await import('./server/importExport/tasks');
		scheduleIeTasks();
	}
}
