import { readStoredImage } from '@/server/images';

// Фото товарів, збережені сайтом (storage/images/<категорія>/<файл>). Назви унікальні й не перезаписуються — кешуємо надовго
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
	const { path } = await params;
	const file = await readStoredImage(path);
	if (!file) return new Response('Not found', { status: 404 });
	return new Response(new Uint8Array(file.data), {
		headers: {
			'Content-Type': file.mime,
			'Cache-Control': 'public, max-age=31536000, immutable',
			'X-Content-Type-Options': 'nosniff',
		},
	});
}
