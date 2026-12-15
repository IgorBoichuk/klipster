'use client';
import { useState } from 'react';
import { PageHeader } from '@/shared/admin/ui';
import { cn } from '@/config';
import { ImportPanel } from './ImportPanel';
import { ExportPanel } from './ExportPanel';

const TABS = [
	{ value: 'import', label: 'Імпорт' },
	{ value: 'export', label: 'Експорт' },
] as const;

export default function ImportExportPage() {
	const [tab, setTab] = useState<(typeof TABS)[number]['value']>('import');

	return (
		<>
			<PageHeader title='Імпорт / експорт' />
			<div role='tablist' className='mb-4 flex gap-1 border-b border-slate-200'>
				{TABS.map(item => (
					<button
						key={item.value}
						type='button'
						role='tab'
						aria-selected={tab === item.value}
						onClick={() => setTab(item.value)}
						className={cn(
							'-mb-px border-b-2 px-4 py-2 text-sm 3xl:text-lg font-medium',
							tab === item.value ? 'border-amber-500 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
						)}
					>
						{item.label}
					</button>
				))}
			</div>
			{/* Обидві панелі лишаються змонтованими, щоб не губити налаштування при перемиканні */}
			<div hidden={tab !== 'import'}>
				<ImportPanel />
			</div>
			<div hidden={tab !== 'export'}>
				<ExportPanel />
			</div>
		</>
	);
}
