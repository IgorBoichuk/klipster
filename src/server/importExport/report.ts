/**
 * Повний звіт перевірки імпорту (симуляції): що станеться з кожним рядком файлу.
 * Тримається в пам’яті (останні кілька), сторінка адмінки гортає його частинами.
 */
import { randomUUID } from 'node:crypto';
import type { ReportRow, RowAction } from '@/types/importExport';

const MAX_REPORTS = 3;
const memory = globalThis as unknown as { storeImportReports?: Map<string, ReportRow[]> };
const reports = (memory.storeImportReports ??= new Map<string, ReportRow[]>());

export const storeReport = (rows: ReportRow[]) => {
	while (reports.size >= MAX_REPORTS) reports.delete(reports.keys().next().value!);
	const id = randomUUID();
	reports.set(id, rows);
	return id;
};

export interface ReportPage {
	total: number; // рядків з урахуванням фільтра
	offset: number;
	rows: ReportRow[];
	counts: Partial<Record<RowAction, number>>;
}

export const getReportPage = (id: string, offset: number, limit: number, action: string, query: string): ReportPage | null => {
	const all = reports.get(id);
	if (!all) return null;
	const counts: Partial<Record<RowAction, number>> = {};
	for (const row of all) counts[row.action] = (counts[row.action] ?? 0) + 1;
	const text = query.trim().toLowerCase();
	const filtered = all.filter(
		row =>
			(!action || row.action === action) &&
			(!text ||
				row.name.toLowerCase().includes(text) ||
				String(row.id ?? '') === text ||
				String(row.line) === text ||
				row.message.toLowerCase().includes(text))
	);
	// Від’ємний зсув — з кінця («останні»)
	const start = offset < 0 ? Math.max(0, filtered.length + offset) : Math.min(offset, Math.max(0, filtered.length - 1));
	return { total: filtered.length, offset: start, rows: filtered.slice(start, start + limit), counts };
};
