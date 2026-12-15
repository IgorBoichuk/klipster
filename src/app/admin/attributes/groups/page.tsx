'use client';
import Link from 'next/link';
import { useAdminData } from '@/shared/admin/api';
import { Alert, buttonClass, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import { AttributeTabs } from '@/shared/admin/AttributeTabs';
import type { AdminAttributeGroup } from '@/types/admin';

const AdminAttributeGroups = () => {
	const { data, error } = useAdminData<AdminAttributeGroup[]>('/attribute-groups');

	return (
		<div className='max-w-6xl 3xl:max-w-[1600px]'>
			<PageHeader
				title='Групи характеристик'
				actions={
					<Link href='/admin/attributes/groups/new' className={buttonClass('primary')}>
						+ Додати групу
					</Link>
				}
			/>
			<AttributeTabs />
			{error && <Alert>{error}</Alert>}
			{!data ? (
				!error && <Spinner />
			) : (
				<div className='overflow-x-auto rounded-xl border border-slate-200 bg-white'>
					<table className='w-full text-sm 3xl:text-lg'>
						<thead className='bg-slate-50 text-left text-slate-600'>
							<tr>
								<th className='px-3 py-2 font-medium'>Назва</th>
								<th className='px-3 py-2 font-medium text-right'>Порядок</th>
								<th className='px-3 py-2 font-medium text-right'>Характеристик</th>
								<th className='px-3 py-2 font-medium'>На сайті</th>
							</tr>
						</thead>
						<tbody>
							{data.map(group => (
								<tr key={group.id} className='border-t border-slate-100 hover:bg-amber-50/50'>
									<td className='px-3 py-2'>
										<Link href={`/admin/attributes/groups/${group.id}`} className='font-medium text-slate-900 hover:text-amber-700 hover:underline'>
											{group.name}
										</Link>
										{group.isDefault && <span className='pl-2 text-xs 3xl:text-base text-slate-500'>нові характеристики з форми товару</span>}
									</td>
									<td className='px-3 py-2 text-right'>{group.sortOrder}</td>
									<td className='px-3 py-2 text-right'>
										<Link href={`/admin/attributes?group=${group.id}`} className='text-amber-700 hover:underline'>
											{group.attributeCount}
										</Link>
									</td>
									<td className='px-3 py-2'>
										<StatusBadge on={group.showOnSite} labels={['Показується', 'Прихована']} />
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	);
};

export default AdminAttributeGroups;
