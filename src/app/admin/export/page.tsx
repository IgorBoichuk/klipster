'use client';
import { PageHeader } from '@/shared/admin/ui';
import { ExportPanel } from './ExportPanel';

export default function ExportPage() {
	return (
		<>
			<PageHeader title='Експорт'>
				<p className='text-sm 3xl:text-lg text-slate-500'>Вивантаження товарів і категорій у файл.</p>
			</PageHeader>
			<ExportPanel />
		</>
	);
}
