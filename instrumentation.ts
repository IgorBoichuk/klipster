// Виконується один раз при старті сервера Next.js
export async function register() {
	if (process.env.NEXT_RUNTIME === 'nodejs') {
		const { isInstalled } = await import('./src/server/config');
		if (!isInstalled()) {
			console.log('Магазин ще не встановлено — відкрийте /install у браузері');
			return;
		}
		const { startServices } = await import('./src/server/startup');
		await startServices();
	}
}
