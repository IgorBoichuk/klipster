'use client';
import { useRef, useState } from 'react';
import { Button, Field, inputClass } from './ui';

interface ImagesEditorProps {
	baseUrl: string;
	image: string;
	images: string[];
	onChange: (image: string, images: string[]) => void;
	categoryId?: number | null; // основна категорія: у її папку зберігаються завантажені фото
}

const Preview = ({ src }: { src: string }) =>
	src ? (
		// eslint-disable-next-line @next/next/no-img-element
		<img src={src} alt='' className='h-16 w-16 3xl:h-24 3xl:w-24 shrink-0 rounded border border-slate-200 object-contain bg-slate-50' />
	) : (
		<div className='h-16 w-16 3xl:h-24 3xl:w-24 shrink-0 rounded border border-dashed border-slate-300 bg-slate-50' />
	);

// Фото задаються шляхом від папки image/ (як в OpenCart): catalog/products/clip.jpg
export const ImagesEditor = ({ baseUrl, image, images, onChange, categoryId }: ImagesEditorProps) => {
	const url = (path: string) => (!path.trim() ? '' : /^https?:\/\//i.test(path.trim()) || path.trim().startsWith('/') ? path.trim() : baseUrl + encodeURI(path.trim()));
	const fileInput = useRef<HTMLInputElement>(null);
	const [isUploading, setIsUploading] = useState(false);
	const [uploadError, setUploadError] = useState<string | null>(null);

	// Фото з комп’ютера зберігаються на сайті (папка категорії) і додаються в кінець списку; перше стає головним, якщо його немає
	const upload = async (files: FileList | null) => {
		if (!files?.length) return;
		setIsUploading(true);
		setUploadError(null);
		let main = image;
		const extra = [...images];
		try {
			for (const file of Array.from(files)) {
				const query = new URLSearchParams({ name: file.name, ...(categoryId ? { category: String(categoryId) } : {}) });
				const response = await fetch(`/api/admin/images?${query}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file, cache: 'no-store' });
				const data = await response.json().catch(() => null);
				if (!response.ok) throw new Error(data?.error ?? `Помилка ${response.status}`);
				if (!main.trim()) main = data.path;
				else extra.push(data.path);
				onChange(main, [...extra]);
			}
		} catch (error) {
			setUploadError((error as Error).message);
		} finally {
			setIsUploading(false);
			if (fileInput.current) fileInput.current.value = '';
		}
	};
	const move = (index: number, shift: number) => {
		const next = [...images];
		const [item] = next.splice(index, 1);
		next.splice(index + shift, 0, item);
		onChange(image, next);
	};

	return (
		<div className='grid gap-4'>
			<Field label='Головне фото' hint={`Шлях від ${baseUrl} або посилання https://…`} htmlFor='main-image'>
				<div className='flex items-center gap-3'>
					<Preview src={url(image)} />
					<input id='main-image' value={image} onChange={event => onChange(event.target.value, images)} placeholder='catalog/products/photo.jpg' className={inputClass} />
				</div>
			</Field>
			<div className='grid gap-2'>
				<span className='text-sm 3xl:text-lg font-medium text-slate-700'>Додаткові фото</span>
				{images.map((path, index) => (
					<div key={index} className='flex items-center gap-2'>
						<Preview src={url(path)} />
						<input
							value={path}
							onChange={event => onChange(image, images.map((item, i) => (i === index ? event.target.value : item)))}
							aria-label={`Додаткове фото ${index + 1}`}
							className={inputClass}
						/>
						<Button variant='ghost' className='px-2' disabled={index === 0} onClick={() => move(index, -1)} aria-label='Вище'>↑</Button>
						<Button variant='ghost' className='px-2' disabled={index === images.length - 1} onClick={() => move(index, 1)} aria-label='Нижче'>↓</Button>
						<Button variant='ghost' className='px-2' onClick={() => onChange(image, images.filter((_, i) => i !== index))} aria-label='Видалити фото'>✕</Button>
					</div>
				))}
				<div className='flex flex-wrap items-center gap-2'>
					<Button onClick={() => onChange(image, [...images, ''])}>+ Додати шлях або посилання</Button>
					<Button onClick={() => fileInput.current?.click()} disabled={isUploading}>
						{isUploading ? 'Завантаження…' : 'Завантажити з комп’ютера'}
					</Button>
					<input ref={fileInput} type='file' accept='image/webp,image/jpeg,image/png,image/avif,image/gif' multiple className='sr-only' onChange={event => upload(event.target.files)} />
					<span className='text-xs 3xl:text-base text-slate-500'>WebP, JPEG, PNG, AVIF до 15 МБ — у папку основної категорії</span>
				</div>
				{uploadError && <p className='text-sm 3xl:text-lg text-red-700'>{uploadError}</p>}
			</div>
		</div>
	);
};
