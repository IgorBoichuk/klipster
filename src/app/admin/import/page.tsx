'use client';
import { PageHeader } from '@/shared/admin/ui';
import { ImportPanel } from './ImportPanel';

export default function ImportPage() {
	return (
		<>
			<PageHeader title='Імпорт'>
				<p className='text-sm 3xl:text-lg text-slate-500'>
					Товари, категорії, бренди, характеристики, фільтри, відгуки, клієнти, замовлення, статуси й сторінки — з файлу, за посиланням, з FTP, API
					або папки на сервері. Наведіть на «?» біля поля, щоб побачити підказку.
				</p>
			</PageHeader>
			<ImportPanel />
		</>
	);
}
