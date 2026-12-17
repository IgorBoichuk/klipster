'use client';
import { PageHeader } from '@/shared/admin/ui';
import { ImportPanel } from './ImportPanel';

export default function ImportPage() {
	return (
		<>
			<PageHeader title='Імпорт'>
				<p className='text-sm 3xl:text-lg text-slate-500'>Завантаження товарів і категорій з файлу або за посиланням.</p>
			</PageHeader>
			<ImportPanel />
		</>
	);
}
