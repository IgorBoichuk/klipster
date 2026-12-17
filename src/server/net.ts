/** Завантаження з інтернету лише з публічних адрес: сервер не повинен ходити у внутрішню мережу (SSRF) */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AdminError } from './adminAuth';

const isPrivateAddress = (address: string) => {
	if (isIP(address) === 4) {
		const [a, b] = address.split('.').map(Number);
		return (
			a === 10 ||
			a === 127 ||
			a === 0 ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 100 && b >= 64 && b <= 127)
		);
	}
	const lower = address.toLowerCase();
	return (
		lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower.startsWith('::ffff:')
	);
};

/** Ім’я сервера має вказувати лише на публічні адреси (для FTP теж) */
export const assertPublicHost = async (hostname: string) => {
	const addresses = isIP(hostname) ? [{ address: hostname }] : await lookup(hostname, { all: true }).catch(() => []);
	if (!addresses.length) throw new AdminError(`Сервер ${hostname} не знайдено`);
	if (addresses.some(item => isPrivateAddress(item.address))) throw new AdminError('Посилання на внутрішні адреси заборонені');
};

/** Посилання лише на публічні http(s)-адреси: сервер не повинен ходити у внутрішню мережу */
const assertPublicUrl = async (raw: string) => {
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new AdminError('Невірне посилання');
	}
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new AdminError('Посилання має починатися з http:// або https://');
	const addresses = isIP(url.hostname) ? [{ address: url.hostname }] : await lookup(url.hostname, { all: true }).catch(() => []);
	if (!addresses.length) throw new AdminError(`Сайт ${url.hostname} не знайдено`);
	if (addresses.some(item => isPrivateAddress(item.address))) throw new AdminError('Посилання на внутрішні адреси заборонені');
	return url;
};

interface FetchLimits {
	maxBytes: number;
	timeoutMs: number;
	what: string; // «Файл», «Фото» — для повідомлень
	method?: 'GET' | 'POST';
	headers?: Record<string, string>;
	body?: string;
}

/** Завантажує публічну http(s)-адресу з обмеженням розміру й часу; кожне перенаправлення перевіряється */
export const fetchPublic = async (
	raw: string,
	{ maxBytes, timeoutMs, what, method = 'GET', headers = {}, body }: FetchLimits
): Promise<{ data: Buffer; url: URL; contentType: string }> => {
	let url = await assertPublicUrl(raw.trim());
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	const tooLarge = `${what} за посиланням завеликий (максимум ${Math.round(maxBytes / 1024 / 1024)} МБ)`;
	try {
		let response: Response | null = null;
		// Перенаправлення обробляємо самі, щоб перевірити кожну адресу
		for (let hop = 0; hop < 5; hop++) {
			// Після перенаправлення POST стає GET (як у браузерах)
			const post = method === 'POST' && hop === 0;
			response = await fetch(url, {
				method: post ? 'POST' : 'GET',
				body: post ? body : undefined,
				redirect: 'manual',
				signal: controller.signal,
				headers: { 'user-agent': 'Mozilla/5.0 (compatible; shop-import)', ...headers },
			});
			const location = response.headers.get('location');
			if (response.status >= 300 && response.status < 400 && location) {
				url = await assertPublicUrl(new URL(location, url).toString());
				continue;
			}
			break;
		}
		if (!response || !response.ok || !response.body) throw new AdminError(`Сервер відповів помилкою ${response?.status ?? ''}`.trim());
		const declared = Number(response.headers.get('content-length') ?? 0);
		if (declared > maxBytes) throw new AdminError(tooLarge);

		const chunks: Uint8Array[] = [];
		let size = 0;
		const reader = response.body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > maxBytes) {
				controller.abort();
				throw new AdminError(tooLarge);
			}
			chunks.push(value);
		}
		return { data: Buffer.concat(chunks), url, contentType: response.headers.get('content-type') ?? '' };
	} catch (error) {
		if (error instanceof AdminError) throw error;
		throw new AdminError(controller.signal.aborted ? 'Сервер не відповів вчасно' : `Не вдалося завантажити: ${raw.slice(0, 200)}`);
	} finally {
		clearTimeout(timer);
	}
};
