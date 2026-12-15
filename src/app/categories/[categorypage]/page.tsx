'use client';
import { useMemo, useState } from 'react';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useRequest } from '@/app/hooks/useRequest';
import { fetchCategoryPage } from '@/helpers/api';
import { Articles } from '@/shared/Articles';
import { AllCategories } from '@/shared/AllCategories';
import BreadCrumb from '@/shared/BreadCrumb';
import { SectionTitle } from '@/shared/SectionTitle';
import { ErrorPage } from '@/shared/ErrorPage';
import { FiltersForCategory } from '@/shared/FiltersForCategory';
import { Pagination } from '@/shared/Pagination';
import { Loader } from '@/shared/Loader';
import { cn, DEFAULT_PAGE_SIZE, isFilterParam, safeDecode } from '@/config';
import type { ActiveFilters, FilterKey } from '@/types';

const toPositiveInt = (value: string | null | undefined, fallback: number) => {
	const number = Number(value);
	return Number.isInteger(number) && number > 0 ? number : fallback;
};

const Categorypage = () => {
	const params = useParams<{ categorypage: string }>();
	const slug = safeDecode(params?.categorypage ?? '');
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const router = useRouter();
	const [showFilters, setShowFilters] = useState(false); // на мобільних фільтри згорнуті

	// URL — єдине джерело правди: сторінку з фільтрами можна оновити або надіслати посиланням
	const page = toPositiveInt(searchParams?.get('page'), 1);
	const pageSize = toPositiveInt(searchParams?.get('pageSize'), DEFAULT_PAGE_SIZE);
	const filtersKey = searchParams?.toString() ?? '';
	const filters = useMemo<ActiveFilters>(() => {
		// Фільтри категорії задаються в адмінці, тому беремо всі параметри-фільтри з URL
		const result: ActiveFilters = {};
		for (const key of new Set(searchParams?.keys() ?? [])) {
			if (isFilterParam(key)) result[key] = searchParams?.getAll(key) ?? [];
		}
		return result;
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [filtersKey]);

	const { data, isLoading, error } = useRequest(
		signal => fetchCategoryPage(slug, page, pageSize, filters, signal),
		[slug, page, pageSize, filters]
	);

	const navigate = (update: (params: URLSearchParams) => void) => {
		const next = new URLSearchParams(searchParams?.toString());
		update(next);
		const query = next.toString();
		router.push(query ? `${pathname}?${query}` : (pathname ?? '/'), { scroll: false });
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

	const changePage = (newPage: number) => {
		navigate(next => next.set('page', String(newPage)));
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	if (!data) {
		return isLoading ? <Loader /> : <ErrorPage message={error ?? 'Категорію не знайдено'} />;
	}

	const hasFilters = Object.values(filters).some(values => values.length > 0);
	const facets = data.facets.filter(facet => facet.values.length > 0);
	const maxPages = Math.ceil(data.totalCount / data.pageSize);

	return (
		<div>
			<BreadCrumb items={data.breadcrumbs} />
			<SectionTitle title={data.category.name} />

			{data.children.length > 0 && (
				<div className='pb-8 3xl:pb-12'>
					<AllCategories categories={data.children} />
				</div>
			)}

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

				<div className={cn('md:col-span-7 lg:col-span-10 transition-opacity', isLoading && 'opacity-50')}>
					<p className='pb-4 text-sm 3xl:text-xl text-slate-500'>Знайдено товарів: {data.totalCount}</p>
					{error && <p className='pb-4 text-red-600'>{error}</p>}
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
		</div>
	);
};

export default Categorypage;
