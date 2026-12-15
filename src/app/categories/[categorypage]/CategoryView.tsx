'use client';
import { useState, useTransition } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Articles } from '@/shared/Articles';
import { FiltersForCategory } from '@/shared/FiltersForCategory';
import { Pagination } from '@/shared/Pagination';
import { cn, isFilterParam } from '@/config';
import type { ActiveFilters, CategoryPage, FilterKey } from '@/types';

interface CategoryViewProps {
	data: CategoryPage;
	filters: ActiveFilters;
}

// Фільтри й товари категорії. Дані приходять із сервера; зміна фільтра — це перехід на нову адресу
export const CategoryView = ({ data, filters }: CategoryViewProps) => {
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const router = useRouter();
	const [isPending, startTransition] = useTransition();
	const [showFilters, setShowFilters] = useState(false); // на мобільних фільтри згорнуті

	const navigate = (update: (params: URLSearchParams) => void, scroll = false) => {
		const next = new URLSearchParams(searchParams?.toString());
		update(next);
		const query = next.toString();
		startTransition(() => router.push(query ? `${pathname}?${query}` : (pathname ?? '/'), { scroll }));
	};

	const toggleFilter = (key: FilterKey, value: string) =>
		navigate(next => {
			const current = next.getAll(key);
			next.delete(key);
			const updated = current.includes(value) ? current.filter(item => item !== value) : [...current, value];
			updated.forEach(item => next.append(key, item));
			if (key === 'brand') next.delete('model'); // моделі залежать від марки
			next.delete('page'); // нові фільтри — з першої сторінки
		});

	const resetFilters = () =>
		navigate(next => {
			[...new Set(next.keys())].filter(isFilterParam).forEach(key => next.delete(key));
			next.delete('page');
		});

	const changePage = (newPage: number) =>
		navigate(next => (newPage > 1 ? next.set('page', String(newPage)) : next.delete('page')), true);

	const hasFilters = Object.values(filters).some(values => values.length > 0);
	const facets = data.facets.filter(facet => facet.values.length > 0);
	const maxPages = Math.ceil(data.totalCount / data.pageSize);

	return (
		<div className='grid grid-cols-1 md:grid-cols-10 lg:grid-cols-12 gap-4 3xl:gap-8'>
			<aside className='md:col-span-3 lg:col-span-2'>
				<button
					type='button'
					onClick={() => setShowFilters(prev => !prev)}
					aria-expanded={showFilters}
					className='md:hidden w-full rounded-xl border px-4 py-2 mb-2 text-left font-medium'
				>
					Фільтри {hasFilters && '•'} {showFilters ? '▲' : '▼'}
				</button>
				<div className={cn('grid gap-4 content-start', !showFilters && 'hidden md:grid')}>
					{hasFilters && (
						<button type='button' onClick={resetFilters} className='text-left text-sm 3xl:text-lg text-amber-600 underline'>
							Скинути всі фільтри
						</button>
					)}
					{facets.map(facet => (
						<FiltersForCategory
							key={facet.key}
							facet={facet}
							selected={filters[facet.key] ?? []}
							onToggle={value => toggleFilter(facet.key, value)}
							hint={
								facet.key === 'model' && !filters.brand?.length && !filters.model?.length
									? 'Спершу оберіть марку автомобіля'
									: undefined
							}
						/>
					))}
				</div>
			</aside>

			<div className={cn('md:col-span-7 lg:col-span-10 transition-opacity', isPending && 'opacity-50')}>
				<p className='pb-4 text-sm 3xl:text-xl text-slate-500'>Знайдено товарів: {data.totalCount}</p>
				{data.products.length > 0 ? (
					<Articles products={data.products} />
				) : (
					<p className='py-10 3xl:text-xl'>
						{hasFilters ? 'За вибраними фільтрами товарів немає.' : 'У цій категорії поки немає товарів.'}
					</p>
				)}
				<Pagination page={data.page} maxPages={maxPages} onPageChange={changePage} />
			</div>
		</div>
	);
};
