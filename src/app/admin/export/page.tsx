'use client';
import { PageHeader } from '@/shared/admin/ui';
import { ExportPanel } from './ExportPanel';

export default function ExportPage() {
	return (
		<>
			<PageHeader title='Експорт'>
				<p className='text-sm 3xl:text-lg text-slate-500'>
					Вивантаження товарів, категорій, брендів, характеристик, фільтрів, відгуків, клієнтів, замовлень і сторінок у XLSX, CSV, XML, JSON або YML;
					публікація прайсу на сайті.
				</p>
			</PageHeader>
			<ExportPanel />
		</>
	);
}
