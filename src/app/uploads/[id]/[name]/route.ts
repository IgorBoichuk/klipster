import { getUpload } from '@/server/uploads';

// Файл з адмінки. Вміст за id не змінюється, тому кешуємо надовго
export async function GET(_request: Request, { params }: { params: Promise<{ id: string; name: string }> }) {
	const { id } = await params;
	const uploadId = Number(id);
	if (!Number.isInteger(uploadId) || uploadId < 1) return new Response('Not found', { status: 404 });

	const file = await getUpload(uploadId);
	if (!file) return new Response('Not found', { status: 404 });

	return new Response(Buffer.from(file.data), {
		headers: {
			'Content-Type': file.mime,
			'Cache-Control': 'public, max-age=31536000, immutable',
			'X-Content-Type-Options': 'nosniff',
			// SVG може містити скрипти — забороняємо їх виконання, якщо файл відкрити напряму
			'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
		},
	});
}
