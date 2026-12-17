/**
 * Автозавдання імпорту й експорту (аналог CRON): профіль + розклад.
 * Запускаються вбудованим планувальником сервера (щохвилини перевіряє, чи настав час)
 * або зовнішнім cron за секретним посиланням /api/cron/ie?key=…&task=…
 * Час розкладу — київський (як у базі).
 */
import { randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { str, toNumber } from '../admin/common';
import { getProfile } from './profiles';
import { publishFeed, siteOrigin } from './exporter';
import { fetchSource } from './source';
import { startImport } from './jobs';
import type { IeLogEntry, IeTask, ImportJob, TaskSchedule } from '@/types/importExport';
import { A } from '@/server/tables';

const TIME_ZONE = process.env.DB_TIME_ZONE || 'Europe/Kyiv';
const CRON_KEY_SETTING = 'ie_cron_key';

// ---------- час ----------

const pad = (value: number) => String(value).padStart(2, '0');

/** Поточний київський час як «стінний» Date (поля UTC = місцеві поля) */
const wallNow = () => {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-US', {
			timeZone: TIME_ZONE,
			hourCycle: 'h23',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
		})
			.formatToParts(new Date())
			.map(part => [part.type, Number(part.value)])
	);
	return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second));
};
const wallText = (date: Date) =>
	`${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:00`;

/** Наступний запуск після from за розкладом (у київському часі); null — лише вручну / за посиланням */
export const nextRunAfter = (schedule: TaskSchedule, from = wallNow()): string | null => {
	if (schedule.type === 'manual') return null;
	if (schedule.type === 'interval') {
		const next = new Date(from.getTime() + Math.max(5, schedule.everyMinutes) * 60_000);
		next.setUTCSeconds(0, 0);
		return wallText(next);
	}
	const [hours, minutes] = schedule.time.split(':').map(Number);
	for (let offset = 0; offset <= 7; offset++) {
		const candidate = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + offset, hours, minutes));
		if (candidate <= from) continue;
		const weekday = candidate.getUTCDay() || 7; // 1 — понеділок … 7 — неділя
		if (schedule.type === 'weekly' && !schedule.weekdays.includes(weekday)) continue;
		return wallText(candidate);
	}
	return null;
};

export const parseSchedule = (raw: unknown): TaskSchedule => {
	const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const type = (['interval', 'daily', 'weekly', 'manual'] as const).includes(body.type as TaskSchedule['type'])
		? (body.type as TaskSchedule['type'])
		: 'daily';
	const time = typeof body.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(body.time) ? body.time : '06:00';
	const everyMinutes = Math.min(10080, Math.max(5, Math.trunc(Number(body.everyMinutes) || 60)));
	const weekdays = Array.isArray(body.weekdays) ? [...new Set(body.weekdays.map(Number).filter(day => day >= 1 && day <= 7))].sort() : [];
	if (type === 'weekly' && !weekdays.length) throw new AdminError('Оберіть хоча б один день тижня');
	return { type, time, everyMinutes, weekdays };
};

// ---------- секретний ключ для зовнішнього cron ----------

export const getCronKey = async (): Promise<string> => {
	await ensureSiteTables();
	const [row] = await prisma.$queryRaw<Array<{ value: string }>>`SELECT value FROM ${A.setting} WHERE name = ${CRON_KEY_SETTING}`;
	if (row?.value) return row.value;
	return regenerateCronKey();
};

export const regenerateCronKey = async () => {
	const key = randomBytes(24).toString('hex');
	await prisma.$executeRaw`
		INSERT INTO ${A.setting} (name, value) VALUES (${CRON_KEY_SETTING}, ${key}) ON DUPLICATE KEY UPDATE value = VALUES(value)`;
	return key;
};

/** Порівняння за сталий час: ключ не вгадується посимвольно */
export const checkCronKey = async (key: string) => {
	const expected = await getCronKey();
	if (key.length !== expected.length) return false;
	let difference = 0;
	for (let index = 0; index < key.length; index++) difference |= key.charCodeAt(index) ^ expected.charCodeAt(index);
	return difference === 0;
};

// ---------- завдання ----------

interface TaskRow {
	id: number;
	name: string;
	profileId: number;
	enabled: number;
	schedule: string;
	lastRunAt: string | null;
	nextRunAt: string | null;
	lastStatus: string | null;
	lastMessage: string;
	profileName: string | null;
	kind: string | null;
}

const loadTaskRows = async (id?: number) => {
	await ensureSiteTables();
	return prisma.$queryRaw<TaskRow[]>`
		SELECT t.task_id AS id, t.name, t.profile_id AS profileId, t.enabled, t.schedule, CAST(t.last_run_at AS CHAR) AS lastRunAt,
			CAST(t.next_run_at AS CHAR) AS nextRunAt, t.last_status AS lastStatus, t.last_message AS lastMessage, p.name AS profileName, p.kind
		FROM ${A.ie_task} t LEFT JOIN ${A.import_profile} p ON p.profile_id = t.profile_id
		${id ? Prisma.sql`WHERE t.task_id = ${id}` : Prisma.empty}
		ORDER BY t.name`;
};
const runningTasks = new Set<number>();

const toTask = (row: TaskRow, origin: string, key: string): IeTask => {
	let schedule: TaskSchedule = { type: 'manual', everyMinutes: 60, time: '06:00', weekdays: [] };
	try {
		schedule = parseSchedule(JSON.parse(row.schedule));
	} catch {
		// лишаємо «вручну»
	}
	const id = toNumber(row.id);
	return {
		id,
		name: row.name,
		profileId: toNumber(row.profileId),
		profileName: row.profileName ?? '(профіль видалено)',
		kind: row.kind === 'export' ? 'export' : 'import',
		enabled: Boolean(toNumber(row.enabled)),
		schedule,
		lastRunAt: row.lastRunAt ? row.lastRunAt.slice(0, 16) : null,
		nextRunAt: row.nextRunAt ? row.nextRunAt.slice(0, 16) : null,
		lastStatus: runningTasks.has(id) ? 'running' : row.lastStatus === 'ok' || row.lastStatus === 'error' ? row.lastStatus : null,
		lastMessage: row.lastMessage,
		runUrl: `${origin}/api/cron/ie?key=${key}&task=${id}`,
	};
};

export const listTasks = async (requestOrigin = ''): Promise<IeTask[]> => {
	const [rows, origin, key] = await Promise.all([loadTaskRows(), siteOrigin(requestOrigin), getCronKey()]);
	return rows.map(row => toTask(row, origin, key));
};

export const saveTask = async (id: number | null, body: Record<string, unknown>) => {
	await ensureSiteTables();
	const name = str(body.name, 100, 'Назва завдання', true);
	const profileId = Math.trunc(Number(body.profileId));
	const profile = await getProfile(profileId);
	if (profile.kind === 'import' && profile.settings.source.type === 'file') {
		throw new AdminError(
			'Профіль імпорту читає файл з комп’ютера — для автозавдання оберіть у ньому джерело «Посилання», «FTP», «API» або «Файл на сервері»'
		);
	}
	if (profile.kind === 'export' && !profile.settings.publish.enabled) {
		throw new AdminError('У профілі експорту увімкніть «Публікувати прайс на сайті» — автозавдання оновлює саме цей файл');
	}
	const schedule = parseSchedule(body.schedule);
	const enabled = body.enabled !== false ? 1 : 0;
	const next = enabled ? nextRunAfter(schedule) : null;
	const json = JSON.stringify(schedule);
	if (id) {
		const updated = await prisma.$executeRaw`
			UPDATE ${A.ie_task} SET name = ${name}, profile_id = ${profileId}, enabled = ${enabled}, schedule = ${json}, next_run_at = ${next}
			WHERE task_id = ${id}`;
		if (!updated) throw new AdminError('Завдання не знайдено', 404);
	} else {
		await prisma.$executeRaw`
			INSERT INTO ${A.ie_task} (name, profile_id, enabled, schedule, next_run_at, created_at)
			VALUES (${name}, ${profileId}, ${enabled}, ${json}, ${next}, NOW())`;
	}
	return { ok: true };
};

export const deleteTask = async (id: number) => {
	await ensureSiteTables();
	await prisma.$executeRaw`DELETE FROM ${A.ie_task} WHERE task_id = ${id}`;
	return { ok: true };
};

// ---------- журнал ----------

const writeLog = async (entry: {
	taskId: number | null;
	taskName: string;
	kind: 'import' | 'export';
	status: 'ok' | 'error';
	message: string;
	startedAt: string;
}) => {
	await prisma.$executeRaw`
		INSERT INTO ${A.ie_log} (task_id, task_name, kind, status, message, started_at, finished_at)
		VALUES (${entry.taskId}, ${entry.taskName.slice(0, 100)}, ${entry.kind}, ${entry.status}, ${entry.message.slice(0, 2000)}, ${entry.startedAt}, ${wallText(wallNow())})`;
	// Журнал не росте безмежно: останні 500 записів
	await prisma.$executeRaw`
		DELETE FROM ${A.ie_log} WHERE log_id < (SELECT min_id FROM (SELECT log_id AS min_id FROM ${A.ie_log} ORDER BY log_id DESC LIMIT 1 OFFSET 499) AS keep)`;
};

export const listLogs = async (taskId?: number): Promise<IeLogEntry[]> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<
		Array<{
			id: number;
			taskId: number | null;
			taskName: string;
			kind: string;
			status: string;
			message: string;
			startedAt: string;
			finishedAt: string;
		}>
	>`
		SELECT log_id AS id, task_id AS taskId, task_name AS taskName, kind, status, message,
			CAST(started_at AS CHAR) AS startedAt, CAST(finished_at AS CHAR) AS finishedAt
		FROM ${A.ie_log} ${taskId ? Prisma.sql`WHERE task_id = ${taskId}` : Prisma.empty}
		ORDER BY log_id DESC LIMIT 100`;
	return rows.map(row => ({
		id: toNumber(row.id),
		taskId: row.taskId === null ? null : toNumber(row.taskId),
		taskName: row.taskName,
		kind: row.kind === 'export' ? 'export' : 'import',
		status: row.status === 'ok' ? 'ok' : 'error',
		message: row.message,
		startedAt: row.startedAt.slice(0, 16),
		finishedAt: row.finishedAt.slice(0, 16),
	}));
};

// ---------- виконання ----------

const importSummary = (job: ImportJob) => {
	if (job.status === 'failed') return `Помилка: ${job.error ?? 'невідома'}`;
	const parts = [`оброблено ${job.processed} з ${job.total}`, `створено ${job.created}`, `оновлено ${job.updated}`];
	if (job.missing) parts.push(`вимкнено/обнулено/видалено відсутніх ${job.missing}`);
	if (job.failed) parts.push(`помилок ${job.failed}`);
	if (job.status === 'cancelled') parts.push('зупинено');
	return `${job.fileName}: ${parts.join(', ')}`;
};

/** Виконує профіль (імпорт або публікацію прайсу) і пише результат у журнал */
export const runProfile = async (
	profileId: number,
	task: { id: number | null; name: string },
	requestOrigin = ''
): Promise<{ ok: boolean; message: string }> => {
	await ensureSiteTables();
	const startedAt = wallText(wallNow());
	const profile = await getProfile(profileId);
	let ok = true;
	let message: string;
	try {
		if (profile.kind === 'export') {
			if (!profile.settings.publish.enabled) throw new AdminError('У профілі експорту не увімкнено публікацію прайсу');
			const result = await publishFeed(profile.settings, await siteOrigin(requestOrigin));
			message = `Прайс ${result.url} оновлено: записів ${result.rows}, ${Math.round(result.size / 1024)} КБ`;
		} else {
			const token = await fetchSource(profile.settings.source);
			const { done } = await startImport({ token, settings: profile.settings, profileName: profile.name }, `автозавдання: ${task.name}`);
			const job = await done;
			ok = job.status === 'done' && !job.failed;
			message = importSummary(job);
		}
	} catch (error) {
		ok = false;
		message = error instanceof AdminError ? error.message : 'Помилка сервера';
		if (!(error instanceof AdminError)) console.error(`Task "${task.name}" failed:`, error);
	}
	await writeLog({ taskId: task.id, taskName: task.name, kind: profile.kind, status: ok ? 'ok' : 'error', message, startedAt }).catch(error =>
		console.error('Task log failed:', error)
	);
	return { ok, message };
};

export const runTask = async (taskId: number, requestOrigin = ''): Promise<{ ok: boolean; message: string }> => {
	const [row] = await loadTaskRows(taskId);
	if (!row) throw new AdminError('Завдання не знайдено', 404);
	if (runningTasks.has(taskId)) throw new AdminError('Завдання вже виконується', 409);
	runningTasks.add(taskId);
	try {
		const result = await runProfile(toNumber(row.profileId), { id: taskId, name: row.name }, requestOrigin);
		const task = toTask(row, '', '');
		const next = task.enabled ? nextRunAfter(task.schedule) : null;
		await prisma.$executeRaw`
			UPDATE ${A.ie_task} SET last_run_at = ${wallText(wallNow())}, next_run_at = ${next}, last_status = ${result.ok ? 'ok' : 'error'},
				last_message = ${result.message.slice(0, 1000)}
			WHERE task_id = ${taskId}`;
		return result;
	} finally {
		runningTasks.delete(taskId);
	}
};

// ---------- планувальник ----------

const memory = globalThis as unknown as { storeIeTimer?: NodeJS.Timeout; storeIeTicking?: boolean };

/** Щохвилини запускає завдання, час яких настав (по одному, щоб імпорти не накладались) */
export const scheduleIeTasks = () => {
	if (memory.storeIeTimer || process.env.IE_SCHEDULER === 'off') return;
	const tick = async () => {
		if (memory.storeIeTicking) return;
		memory.storeIeTicking = true;
		try {
			await ensureSiteTables();
			const now = wallText(wallNow());
			const due = await prisma.$queryRaw<Array<{ id: number }>>`
				SELECT task_id AS id FROM ${A.ie_task} WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ${now} ORDER BY next_run_at`;
			for (const { id } of due) {
				await runTask(toNumber(id)).catch(error => console.error(`Scheduled task ${id} failed:`, error));
			}
		} catch (error) {
			console.error('Import/export scheduler failed:', error);
		} finally {
			memory.storeIeTicking = false;
		}
	};
	memory.storeIeTimer = setInterval(tick, 60 * 1000);
	memory.storeIeTimer.unref?.();
	setTimeout(tick, 90 * 1000).unref?.();
};
