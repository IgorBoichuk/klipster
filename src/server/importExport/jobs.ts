/**
 * Імпорт виконується у фоні: великий файл пишеться в базу хвилинами, а сторінка адмінки
 * опитує стан. Одночасно — лише один імпорт.
 */
import { randomUUID } from 'node:crypto';
import { AdminError } from '../adminAuth';
import { applyProductImport, planProductImport } from './products';
import { applyCategoryImport, planCategoryImport } from './categories';
import { getSource, mapSource } from './source';
import type { ColumnMapping, ImportEntity, ImportJob, ImportOptions, ImportPreview } from '@/types/importExport';

export interface ImportRequest {
	token: string;
	entity: ImportEntity;
	mapping: ColumnMapping;
	options: ImportOptions;
	xmlItemPath?: string;
}

const store = globalThis as unknown as { klipImportJob?: ImportJob };

export const getImportJob = () => store.klipImportJob ?? null;

/** Зупинка: поточний товар (або пачка) дописується, решта — ні. Вже записане не відкочується */
export const cancelImport = () => {
	const job = store.klipImportJob;
	if (!job || job.status !== 'running') throw new AdminError('Немає імпорту, що виконується', 409);
	job.cancelRequested = true;
	job.stage = 'Зупинка…';
	return job;
};

const plan = async ({ token, entity, mapping, options, xmlItemPath }: ImportRequest) => {
	const table = await mapSource(token, entity, mapping, xmlItemPath);
	return entity === 'products' ? planProductImport(table, options) : planCategoryImport(table, options);
};

/** Перевірка без запису: що буде створено, змінено, які помилки */
export const previewImport = async (request: ImportRequest): Promise<ImportPreview> => (await plan(request)).preview;

export const startImport = async (request: ImportRequest, user: string): Promise<ImportJob> => {
	if (store.klipImportJob?.status === 'running') throw new AdminError('Вже виконується інший імпорт — дочекайтеся його завершення', 409);
	const job: ImportJob = {
		id: randomUUID(),
		entity: request.entity,
		fileName: getSource(request.token).fileName,
		status: 'running',
		stage: 'Аналіз файлу…',
		cancelRequested: false,
		total: 0,
		processed: 0,
		created: 0,
		updated: 0,
		failed: 0,
		issues: [],
		startedAt: new Date().toISOString(),
		finishedAt: null,
		error: null,
		user,
	};
	// Слот займаємо одразу, поки файл аналізується
	store.klipImportJob = job;

	let planned: Awaited<ReturnType<typeof plan>>;
	try {
		planned = await plan(request);
	} catch (error) {
		store.klipImportJob = undefined;
		throw error;
	}
	job.total = planned.rows.length;
	job.stage = null;
	job.issues = planned.preview.issues.slice(0, 200);

	const progress = {
		step: (line: number, outcome: 'created' | 'updated' | 'failed', message?: string) => {
			job.processed++;
			if (outcome === 'created') job.created++;
			else if (outcome === 'updated') job.updated++;
			else {
				job.failed++;
				if (job.issues.length < 500) job.issues.push({ line, message: message ?? 'Помилка' });
			}
		},
		note: (line: number, message: string) => {
			if (job.issues.length < 500) job.issues.push({ line, message });
		},
		stage: (text: string | null) => {
			if (!job.cancelRequested) job.stage = text;
		},
		cancelled: () => job.cancelRequested,
	};

	const run =
		request.entity === 'products'
			? applyProductImport(planned as Awaited<ReturnType<typeof planProductImport>>, progress)
			: applyCategoryImport(planned as Awaited<ReturnType<typeof planCategoryImport>>, progress);
	run
		.then(() => {
			job.status = job.cancelRequested ? 'cancelled' : 'done';
		})
		.catch(error => {
			console.error('Import failed:', error);
			job.status = 'failed';
			job.error = error instanceof AdminError ? error.message : 'Імпорт перервано через помилку сервера';
		})
		.finally(() => {
			job.finishedAt = new Date().toISOString();
			job.stage = null;
		});
	return job;
};
