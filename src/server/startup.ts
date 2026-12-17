/**
 * Фонові задачі сайту: синхронізація Нової Пошти, відстеження посилок, задачі імпорту/експорту.
 * Запускаються при старті сервера, якщо магазин встановлено, або одразу після майстра установки.
 */
import { isInstalled } from './config';

const state = globalThis as unknown as { storeServicesStarted?: boolean };

export const startServices = async () => {
	if (state.storeServicesStarted || !isInstalled()) return;
	state.storeServicesStarted = true;
	// Налаштування сайту — в кеш до першого запиту
	const { getSiteSettings } = await import('./siteSettings');
	await getSiteSettings().catch(error => console.error('Site settings preload failed:', error));
	const { scheduleNpSync } = await import('./shipping/npSync');
	scheduleNpSync();
	const { scheduleTracking } = await import('./shipping/tracking');
	scheduleTracking();
	const { scheduleIeTasks } = await import('./importExport/tasks');
	scheduleIeTasks();
	console.log('Фонові задачі запущено: Нова Пошта, відстеження посилок, імпорт/експорт за розкладом');
};
