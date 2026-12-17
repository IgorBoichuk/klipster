/**
 * Імпорт виконується у фоні: великий файл пишеться в базу хвилинами, а сторінка адмінки
 * опитує стан. Одночасно — лише один імпорт. Його можна призупинити й продовжити або зупинити.
 */
import { randomUUID } from 'node:crypto';
import { AdminError } from '../adminAuth';
import { applyProductImport, planProductImport, type ProgressReporter } from './products';
import { applyCategoryImport, planCategoryImport } from './categories';
import { applyEntityImport, planEntityImport } from './entities';
import { getSource, mapSource } from './source';
import type { ImportJob, ImportPreview, ImportProfileSettings } from '@/types/importExport';

export interface ImportRequest {
	token: string;
	settings: ImportProfileSettings;
	profileName?: string;
}

const store = globalThis as unknown as { storeImportJob?: ImportJob };

export const getImportJob = () => store.storeImportJob ?? null;
const active = (job: ImportJob | undefined) => job && (job.status === 'running' || job.status === 'paused');

/** Зупинка: поточний товар (або пачка) дописується, решта — ні. Вже записане не відкочується */
export const cancelImport = () => {
	const job = store.storeImportJob;
	if (!active(job)) throw new AdminError('Немає імпорту, що виконується', 409);
	job!.cancelRequested = true;
	job!.pauseRequested = false;
	job!.stage = 'Зупинка…';
	return job!;
};

/** Пауза / продовження */
export const pauseImport = (pause: boolean) => {
	const job = store.storeImportJob;
	if (!active(job)) throw new AdminError('Немає імпорту, що виконується', 409);
	job!.pauseRequested = pause;
	job!.status = pause ? 'paused' : 'running';
	return job!;
};

const pad = (value: number) => String(value).padStart(2, '0');

/** Мітка імпорту з тегами: [profile] — назва профілю, [day] [month] [year] — дата, [date] — 17.12.2026 */
export const resolveLabel = (template: string, profileName = '') => {
	const now = new Date();
	return template
		.replace(/\[profile\]/gi, profileName)
		.replace(/\[day\]/gi, pad(now.getDate()))
		.replace(/\[month\]/gi, pad(now.getMonth() + 1))
		.replace(/\[year\]/gi, String(now.getFullYear()))
		.replace(/\[date\]/gi, `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`)
		.trim()
		.slice(0, 64);
};

const plan = async ({ token, settings, profileName }: ImportRequest) => {
	const table = await mapSource(token, settings);
	const options = { ...settings.options, label: resolveLabel(settings.options.label ?? '', profileName) };
	if (settings.entity === 'products') return planProductImport(table, options);
	if (settings.entity === 'productUpdate') return planProductImport(table, { ...options, createNew: false }, 'productUpdate');
	if (settings.entity === 'categories') return planCategoryImport(table, options);
	return planEntityImport(settings.entity, table, options);
};

/** Перевірка без запису: що буде створено, змінено, які помилки */
export const previewImport = async (request: ImportRequest): Promise<ImportPreview> => (await plan(request)).preview;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Запуск у фоні; done — проміс завершення (для автозавдань) */
export const startImport = async (request: ImportRequest, user: string): Promise<{ job: ImportJob; done: Promise<ImportJob> }> => {
	if (active(store.storeImportJob)) throw new AdminError('Вже виконується інший імпорт — дочекайтеся його завершення', 409);
	const job: ImportJob = {
		id: randomUUID(),
		entity: request.settings.entity,
		fileName: getSource(request.token).fileName,
		status: 'running',
		stage: 'Аналіз файлу…',
		cancelRequested: false,
		pauseRequested: false,
		total: 0,
		processed: 0,
		created: 0,
		updated: 0,
		failed: 0,
		missing: 0,
		issues: [],
		startedAt: new Date().toISOString(),
		finishedAt: null,
		error: null,
		user,
		label: resolveLabel(request.settings.options.label ?? '', request.profileName),
	};
	// Слот займаємо одразу, поки файл аналізується
	store.storeImportJob = job;

	let planned: Awaited<ReturnType<typeof plan>>;
	try {
		planned = await plan(request);
	} catch (error) {
		store.storeImportJob = undefined;
		throw error;
	}
	job.total = planned.rows.length;
	job.stage = null;
	job.issues = planned.preview.issues.slice(0, 200);

	const progress: ProgressReporter = {
		step: (line, outcome, message) => {
			job.processed++;
			if (outcome === 'created') job.created++;
			else if (outcome === 'updated') job.updated++;
			else {
				job.failed++;
				if (job.issues.length < 500) job.issues.push({ line, message: message ?? 'Помилка' });
			}
		},
		note: (line, message) => {
			if (job.issues.length < 500) job.issues.push({ line, message });
		},
		stage: text => {
			if (!job.cancelRequested) job.stage = text;
		},
		cancelled: () => job.cancelRequested,
		halt: async () => {
			while (job.pauseRequested && !job.cancelRequested) await sleep(500);
			return job.cancelRequested;
		},
		removed: count => {
			job.missing += count;
		},
	};

	const entity = request.settings.entity;
	const run =
		entity === 'products' || entity === 'productUpdate'
			? applyProductImport(planned as Awaited<ReturnType<typeof planProductImport>>, progress)
			: entity === 'categories'
				? applyCategoryImport(planned as Awaited<ReturnType<typeof planCategoryImport>>, progress)
				: applyEntityImport(planned as Awaited<ReturnType<typeof planEntityImport>>, progress);
	const done = run
		.then(() => {
			job.status = job.cancelRequested ? 'cancelled' : 'done';
		})
		.catch(error => {
			console.error('Import failed:', error);
			job.status = 'failed';
			job.error = error instanceof AdminError ? error.message : 'Імпорт перервано через помилку сервера';
		})
		.then(() => {
			job.finishedAt = new Date().toISOString();
			job.stage = null;
			job.pauseRequested = false;
			return job;
		});
	return { job, done };
};
