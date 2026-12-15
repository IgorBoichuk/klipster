'use client';
import Link from 'next/link';
import { useAdminData } from '@/shared/admin/api';
import { Alert, buttonClass, Card, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import type { SitePage } from '@/types/site';

const AdminPages = () => {
	const { data, error } = useAdminData<SitePage[]>('/pages');

	return (
		<div className='grid gap-4 max-w-5xl 3xl:max-w-7xl'>
			<PageHeader
				title='Сторінки'
				actions={
					<Link href='/admin/pages/new' className={buttonClass('primary')}>
						Додати сторінку
					</Link>
				}
			>
				<p className='text-sm 3xl:text-lg text-slate-500'>Текстові сторінки сайту: оплата і доставка, контакти, про нас…</p>
			</PageHeader>
			{error && <Alert>{error}</Alert>}
			{!data ? (
				!error && <Spinner />
			) : (
				<Card>
					<table className='w-full text-sm 3xl:text-lg'>
						<thead className='text-left text-slate-500'>
							<tr>
								<th className='py-2 pr-3 font-medium'>Заголовок</th>
								<th className='py-2 pr-3 font-medium'>Адреса</th>
								<th className='py-2 pr-3 font-medium'>Меню</th>
								<th className='py-2 pr-3 font-medium'>Статус</th>
							</tr>
						</thead>
						<tbody>
							{data.map(page => (
								<tr key={page.id} className='border-t border-slate-100'>
									<td className='py-2 pr-3'>
										<Link href={`/admin/pages/${page.id}`} className='font-medium text-amber-700 hover:underline'>
											{page.title}
										</Link>
									</td>
									<td className='py-2 pr-3'>
										<a href={`/${page.slug}`} target='_blank' rel='noreferrer' className='text-slate-600 hover:underline'>
											/{page.slug}
										</a>
									</td>
									<td className='py-2 pr-3'>{page.showInMenu ? 'так' : '—'}</td>
									<td className='py-2 pr-3'>
										<StatusBadge on={page.status} />
									</td>
								</tr>
							))}
							{data.length === 0 && (
								<tr>
									<td colSpan={4} className='py-6 text-center text-slate-500'>
										Сторінок ще немає
									</td>
								</tr>
							)}
						</tbody>
					</table>
				</Card>
			)}
		</div>
	);
};

export default AdminPages;
