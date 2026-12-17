/**
 * Фото товарів, які зберігає сам сайт (імпорт за посиланням, завантаження в адмінці).
 * Лежать у папці IMAGE_STORAGE_DIR (типово storage/images) по папках категорій латиницею:
 * storage/images/klipsy/klipsa-bampera.webp → у базі й на сайті «/images/klipsy/klipsa-bampera.webp».
 * Фото, що вже лежать у папці image/ OpenCart, не переносяться й не змінюються.
 */
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import prisma from '../../prisma/lib/prisma';
import { AdminError } from './adminAuth';
import { ensureSiteTables } from './schema';
import { slugify } from './admin/common';
import { fetchPublic } from './net';
import { A } from '@/server/tables';

export const LOCAL_IMAGE_PREFIX = '/images/';
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const IMAGE_ACCEPT = 'image/webp,image/jpeg,image/png,image/avif,image/gif';

const storageDir = () => path.resolve(process.env.IMAGE_STORAGE_DIR || path.join(process.cwd(), 'storage', 'images'));

// Папки зі статикою сайту (public/images/demo — фото демо-товарів) і банерів головної — щоб фото товарів їх не перекривали
const RESERVED_FOLDERS = new Set(['demo', 'banners']);
const DEFAULT_FOLDER = 'tovary';

export const IMAGE_TYPES = {
	jpg: 'image/jpeg',
	png: 'image/png',
	webp: 'image/webp',
	avif: 'image/avif',
	gif: 'image/gif',
} as const;
export type ImageExtension = keyof typeof IMAGE_TYPES;

/** Тип за вмістом файлу, а не за назвою чи заголовками: сервер постачальника може віддати HTML-сторінку помилки */
export const detectImageType = (data: Buffer): ImageExtension | null => {
	if (data.length < 12) return null;
	if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpg';
	if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
	if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'webp';
	if (data.toString('ascii', 0, 4) === 'GIF8') return 'gif';
	if (data.toString('ascii', 4, 8) === 'ftyp') {
		// AVIF: основний бренд або один із сумісних — avif / avis
		const boxSize = Math.min(data.readUInt32BE(0), data.length, 64);
		for (let offset = 8; offset + 4 <= boxSize; offset += 4) {
			const brand = data.toString('ascii', offset, offset + 4);
			if (brand === 'avif' || brand === 'avis') return 'avif';
		}
	}
	return null;
};

/** Назва папки категорії латиницею: «Кліпси» → klipsy */
export const imageFolder = (categoryName: string | null | undefined) => {
	const slug =
		slugify((categoryName ?? '').replace(/&[a-z0-9#]+;/gi, ' '))
			.slice(0, 60)
			.replace(/-+$/, '') || DEFAULT_FOLDER;
	return RESERVED_FOLDERS.has(slug) ? `${slug}-tovary` : slug;
};

const SEGMENT = /^[a-z0-9][a-z0-9._-]*$/i;

/** Шлях у сховищі за адресою /images/…; null — якщо адреса не наша або підозріла */
const resolveStored = (segments: string[]) => {
	if (segments.length !== 2 || !segments.every(segment => SEGMENT.test(segment) && !segment.includes('..'))) return null;
	const root = storageDir();
	const file = path.resolve(root, ...segments);
	return file.startsWith(root + path.sep) ? file : null;
};

export const readStoredImage = async (segments: string[]) => {
	const file = resolveStored(segments);
	const extension = path
		.extname(segments[1] ?? '')
		.slice(1)
		.toLowerCase()
		.replace('jpeg', 'jpg') as ImageExtension;
	if (!file || !IMAGE_TYPES[extension]) return null;
	try {
		return { data: await readFile(file), mime: IMAGE_TYPES[extension] };
	} catch {
		return null;
	}
};

const safeFolder = (folderName: string) => (SEGMENT.test(folderName) ? folderName : DEFAULT_FOLDER);
const safeBase = (baseName: string) => slugify(baseName).slice(0, 80).replace(/-+$/, '') || 'foto';

/**
 * Зберігає фото в папку категорії під унікальною назвою; повертає шлях для бази («/images/klipsy/x.webp»).
 * overwrite — перезаписати файл з такою самою назвою (браузери можуть ще якийсь час показувати старе фото з кешу).
 */
export const saveImage = async (data: Buffer, folderName: string, baseName: string, overwrite = false): Promise<string> => {
	const extension = detectImageType(data);
	if (!extension) throw new AdminError('Файл не є зображенням WebP, JPEG, PNG, AVIF чи GIF');
	if (data.length > MAX_IMAGE_BYTES) throw new AdminError('Фото завелике (максимум 15 МБ)');
	const folder = safeFolder(folderName);
	const directory = path.join(storageDir(), folder);
	await mkdir(directory, { recursive: true });

	const base = safeBase(baseName);
	if (overwrite) {
		await writeFile(path.join(directory, `${base}.${extension}`), data);
		return `${LOCAL_IMAGE_PREFIX}${folder}/${base}.${extension}`;
	}
	for (let attempt = 1; attempt < 1000; attempt++) {
		const name = `${attempt === 1 ? base : `${base}-${attempt}`}.${extension}`;
		try {
			// «wx» — не перезаписувати: наявні фото не чіпаємо
			await writeFile(path.join(directory, name), data, { flag: 'wx' });
			return `${LOCAL_IMAGE_PREFIX}${folder}/${name}`;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
		}
	}
	throw new AdminError('Не вдалося підібрати назву файлу');
};

const baseNameOf = (url: URL) => {
	const last = url.pathname.split('/').filter(Boolean).pop() ?? '';
	try {
		return decodeURIComponent(last).replace(/\.[a-z0-9]{2,5}$/i, '');
	} catch {
		return last.replace(/\.[a-z0-9]{2,5}$/i, '');
	}
};

// ---------- фото з інтернету (імпорт) ----------

const hashUrl = (url: string) => createHash('sha256').update(url).digest('hex');

/** Які з посилань уже завантажувалися раніше: посилання → шлях на сайті */
export const knownImageSources = async (urls: string[]): Promise<Map<string, string>> => {
	const result = new Map<string, string>();
	const unique = [...new Set(urls)];
	if (!unique.length) return result;
	await ensureSiteTables();
	const byHash = new Map(unique.map(url => [hashUrl(url), url]));
	const hashes = [...byHash.keys()];
	for (let index = 0; index < hashes.length; index += 1000) {
		const rows = await prisma.$queryRaw<Array<{ hash: string; path: string }>>`
			SELECT url_hash AS hash, path FROM ${A.image_source} WHERE url_hash IN (${Prisma.join(hashes.slice(index, index + 1000))})`;
		for (const row of rows) result.set(byHash.get(row.hash)!, row.path);
	}
	return result;
};

/** Уже збережене фото з такою назвою в папці (будь-якого формату) */
const findStored = async (folderName: string, baseName: string): Promise<string | null> => {
	const folder = safeFolder(folderName);
	const base = safeBase(baseName);
	for (const extension of Object.keys(IMAGE_TYPES)) {
		try {
			await access(path.join(storageDir(), folder, `${base}.${extension}`));
			return `${LOCAL_IMAGE_PREFIX}${folder}/${base}.${extension}`;
		} catch {
			// немає — шукаємо далі
		}
	}
	return null;
};

/** Зменшує фото, щоб уміщалось у ширину × висоту (не збільшує); формат лишається той самий */
const resizeImage = async (data: Buffer, maxWidth: number, maxHeight: number): Promise<Buffer> => {
	if (!maxWidth && !maxHeight) return data;
	try {
		// sharp — бібліотека під платформу сервера; якщо її немає (інша ОС), фото зберігається як є
		const { default: sharp } = await import('sharp');
		return await sharp(data)
			.rotate()
			.resize({ width: maxWidth || undefined, height: maxHeight || undefined, fit: 'inside', withoutEnlargement: true })
			.toBuffer();
	} catch {
		return data; // не вдалося обробити — зберігаємо як є
	}
};

export interface DownloadOptions {
	baseName?: string; // назва файлу (без розширення); інакше — з посилання
	exists?: 'keep' | 'rename' | 'overwrite'; // файл з такою назвою вже є: взяти його / нова назва / перезаписати
	maxWidth?: number;
	maxHeight?: number;
}

/** Завантажує фото за посиланням у папку категорії й запам'ятовує, щоб не качати повторно */
export const downloadImage = async (url: string, folder: string, fallbackName: string, options: DownloadOptions = {}): Promise<string> => {
	let requested: URL | null = null;
	try {
		requested = new URL(url);
	} catch {
		// перевірить fetchPublic
	}
	const plannedName = options.baseName || (requested ? baseNameOf(requested) : '') || fallbackName;
	const existing = options.exists === 'keep' ? await findStored(folder, plannedName) : null;
	let stored: string;
	if (existing) stored = existing;
	else {
		const { data, url: finalUrl } = await fetchPublic(url, { maxBytes: MAX_IMAGE_BYTES, timeoutMs: 60_000, what: 'Фото' });
		if (!detectImageType(data)) throw new AdminError(`За посиланням не фото (підтримуються WebP, JPEG, PNG, AVIF, GIF): ${url.slice(0, 200)}`);
		const resized = await resizeImage(data, options.maxWidth ?? 0, options.maxHeight ?? 0);
		stored = await saveImage(resized, folder, options.baseName || baseNameOf(finalUrl) || fallbackName, options.exists === 'overwrite');
	}
	await ensureSiteTables();
	await prisma.$executeRaw`
		INSERT INTO ${A.image_source} (url_hash, url, path, created_at) VALUES (${hashUrl(url)}, ${url}, ${stored}, NOW())
		ON DUPLICATE KEY UPDATE path = VALUES(path)`;
	return stored;
};

export const isRemoteImage = (value: string) => /^https?:\/\//i.test(value);
