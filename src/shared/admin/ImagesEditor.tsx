'use client';
import { Button, Field, inputClass } from './ui';

interface ImagesEditorProps {
	baseUrl: string;
	image: string;
	images: string[];
	onChange: (image: string, images: string[]) => void;
}

const Preview = ({ src }: { src: string }) =>
	src ? (
		// eslint-disable-next-line @next/next/no-img-element
		<img src={src} alt='' className='h-16 w-16 3xl:h-24 3xl:w-24 shrink-0 rounded border border-slate-200 object-contain bg-slate-50' />
	) : (
		<div className='h-16 w-16 3xl:h-24 3xl:w-24 shrink-0 rounded border border-dashed border-slate-300 bg-slate-50' />
	);

// Фото задаються шляхом від папки image/ (як в OpenCart): catalog/products/clip.jpg
export const ImagesEditor = ({ baseUrl, image, images, onChange }: ImagesEditorProps) => {
	const url = (path: string) => (path.trim() ? baseUrl + encodeURI(path.trim()) : '');
	const move = (index: number, shift: number) => {
		const next = [...images];
		const [item] = next.splice(index, 1);
		next.splice(index + shift, 0, item);
		onChange(image, next);
	};

	return (
		<div className='grid gap-4'>
			<Field label='Головне фото' hint={`Шлях від ${baseUrl}`} htmlFor='main-image'>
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
				<div>
					<Button onClick={() => onChange(image, [...images, ''])}>+ Додати фото</Button>
				</div>
			</div>
		</div>
	);
};
