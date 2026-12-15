/** Збережені профілі імпорту й експорту (klip_import_profile): співставлення, джерело, налаштування */
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { str, toNumber } from '../admin/common';
import type {
	ColumnMapping,
	ExportProfileSettings,
	IeProfile,
	ImportEntity,
	ImportOptions,
	ImportProfileSettings,
} from '@/types/importExport';

const ENTITIES: ImportEntity[] = ['products', 'categories'];
const FORMATS = ['xlsx', 'csv', 'xml'] as const;
const MATCH_KEYS: Record<ImportEntity, string[]> = { products: ['id', 'sku', 'brandSku', 'model'], categories: ['id', 'path'] };

const entityOf = (value: unknown): ImportEntity => (ENTITIES.includes(value as ImportEntity) ? (value as ImportEntity) : 'products');

export const parseImportSettings = (raw: unknown): ImportProfileSettings => {
	const body = (raw ?? {}) as Record<string, unknown>;
	const entity = entityOf(body.entity);
	const source = (body.source ?? {}) as Record<string, unknown>;
	const url = str(source.url, 2000, 'Посилання');
	if (source.type === 'url' && !/^https?:\/\//i.test(url)) throw new AdminError('Вкажіть посилання на файл (http:// або https://)');

	const mappingRaw = (body.mapping ?? {}) as Record<string, unknown>;
	const entries = Object.entries(mappingRaw);
	if (entries.length > 2000) throw new AdminError('Забагато колонок у співставленні');
	const mapping: ColumnMapping = {};
	for (const [column, target] of entries) {
		if (typeof target !== 'string' || column.length > 500 || target.length > 200) continue;
		if (target === '' || /^(f:[a-zA-Z]+|a:\d+|n:.+)$/.test(target)) mapping[column] = target;
	}

	const options = (body.options ?? {}) as Record<string, unknown>;
	const matchBy = MATCH_KEYS[entity].includes(String(options.matchBy)) ? String(options.matchBy) : MATCH_KEYS[entity][0];
	const parsedOptions: ImportOptions = {
		matchBy: matchBy as ImportOptions['matchBy'],
		createNew: options.createNew !== false,
		skipEmpty: options.skipEmpty !== false,
		createMissing: options.createMissing !== false,
	};
	return {
		entity,
		source: source.type === 'url' ? { type: 'url', url } : { type: 'file' },
		xmlItemPath: str(body.xmlItemPath, 300, 'Елемент XML') || undefined,
		mapping,
		options: parsedOptions,
	};
};

export const parseExportSettings = (raw: unknown): ExportProfileSettings => {
	const body = (raw ?? {}) as Record<string, unknown>;
	const format = FORMATS.includes(body.format as (typeof FORMATS)[number]) ? (body.format as ExportProfileSettings['format']) : 'xlsx';
	const fields = Array.isArray(body.fields) ? body.fields.filter((item): item is string => typeof item === 'string' && /^[a-zA-Z]{1,40}$/.test(item)).slice(0, 100) : [];
	return {
		entity: entityOf(body.entity),
		format,
		categoryId: Math.max(0, Math.floor(Number(body.categoryId) || 0)),
		status: body.status === 'on' || body.status === 'off' ? body.status : '',
		fields,
		attributes: body.attributes === 'none' ? 'none' : 'all',
	};
};

interface ProfileRow {
	id: number;
	kind: string;
	name: string;
	settings: string;
	updatedAt: Date;
}

const toProfile = (row: ProfileRow): IeProfile | null => {
	try {
		const json = JSON.parse(row.settings);
		const base = { id: toNumber(row.id), name: row.name, updatedAt: new Date(row.updatedAt).toISOString() };
		return row.kind === 'export'
			? { ...base, kind: 'export', settings: parseExportSettings(json) }
			: { ...base, kind: 'import', settings: parseImportSettings(json) };
	} catch {
		return null;
	}
};

export const listProfiles = async (): Promise<IeProfile[]> => {
	await ensureSiteTables();
	const rows = await prisma.$queryRaw<ProfileRow[]>`
		SELECT profile_id AS id, kind, name, settings, updated_at AS updatedAt FROM klip_import_profile ORDER BY name`;
	return rows.map(toProfile).filter((profile): profile is IeProfile => profile !== null);
};

export const getProfile = async (id: number) => {
	const profile = (await listProfiles()).find(item => item.id === id);
	if (!profile) throw new AdminError('Профіль не знайдено', 404);
	return profile;
};

export const saveProfile = async (id: number | null, body: Record<string, unknown>): Promise<IeProfile> => {
	await ensureSiteTables();
	const kind = body.kind === 'export' ? 'export' : 'import';
	const name = str(body.name, 100, 'Назва профілю', true);
	const settings = kind === 'export' ? parseExportSettings(body.settings) : parseImportSettings(body.settings);
	const json = JSON.stringify(settings);

	const taken = await prisma.$queryRaw<Array<{ id: number }>>`
		SELECT profile_id AS id FROM klip_import_profile WHERE kind = ${kind} AND name = ${name} AND profile_id <> ${id ?? 0} LIMIT 1`;
	if (taken.length) throw new AdminError(`Профіль «${name}» вже є`, 409);

	let profileId = id;
	if (profileId) {
		const exists = await prisma.$queryRaw<Array<{ id: number }>>`SELECT profile_id AS id FROM klip_import_profile WHERE profile_id = ${profileId}`;
		if (!exists.length) throw new AdminError('Профіль не знайдено', 404);
		await prisma.$executeRaw`
			UPDATE klip_import_profile SET kind = ${kind}, name = ${name}, settings = ${json}, updated_at = NOW() WHERE profile_id = ${profileId}`;
	} else {
		await prisma.$executeRaw`
			INSERT INTO klip_import_profile (kind, name, settings, created_at, updated_at) VALUES (${kind}, ${name}, ${json}, NOW(), NOW())`;
		const [row] = await prisma.$queryRaw<Array<{ id: number }>>`
			SELECT profile_id AS id FROM klip_import_profile WHERE kind = ${kind} AND name = ${name} LIMIT 1`;
		profileId = toNumber(row.id);
	}
	return getProfile(profileId);
};

export const deleteProfile = async (id: number) => {
	await ensureSiteTables();
	await prisma.$executeRaw`DELETE FROM klip_import_profile WHERE profile_id = ${id}`;
	return { ok: true };
};
