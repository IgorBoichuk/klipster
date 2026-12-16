'use client';
import Link from 'next/link';
import { useAdminData } from '@/shared/admin/api';
import { Alert, buttonClass, Card, PageHeader, Spinner, StatusBadge } from '@/shared/admin/ui';
import type { SitePage } from '@/types/site';

// Вбудовані частини сайту з власними налаштуваннями — завжди на початку списку
const BUILT_IN = [
	{ href: '/admin/pages/home', title: 'Головна сторінка', hint: 'Банер, розділи каталогу, рекомендовані товари, опис компанії', address: '/' },
	{
		href: '/admin/pages/header',
		title: 'Хедер',
		hint: 'Шапка: розміри, кольори, пошук, іконки, меню, смуга-оголошення',
		address: 'на всіх сторінках',
	},
	{
		href: '/admin/pages/footer',
		title: 'Футер',
		hint: 'Підвал: розміри, кольори, блоки, текст, копірайт, кнопка «Нагору»',
		address: 'на всіх сторінках',
	},
];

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
				<p className='text-sm 3xl:text-lg text-slate-500'>Головна, хедер, футер і текстові сторінки сайту: оплата і доставка, контакти, про нас…</p>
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
							{BUILT_IN.map(item => (
								<tr key={item.href} className='border-t border-slate-100 bg-amber-50/40'>
									<td className='py-2 pr-3'>
										<Link href={item.href} className='font-medium text-amber-700 hover:underline'>
											{item.title}
										</Link>
										<p className='text-xs 3xl:text-base text-slate-500'>{item.hint}</p>
									</td>
									<td className='py-2 pr-3 text-slate-600'>{item.address}</td>
									<td className='py-2 pr-3'>—</td>
									<td className='py-2 pr-3'>
										<StatusBadge on />
									</td>
								</tr>
							))}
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
										Інших сторінок ще немає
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
