'use client';
import Form from 'next/form';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useRequest } from '../hooks/useRequest';
import { searchProducts } from '@/helpers/api';
import { SectionTitle } from '@/shared/SectionTitle';
import { Articles } from '@/shared/Articles';
import { Pagination } from '@/shared/Pagination';
import { Loader } from '@/shared/Loader';
import { cn, DEFAULT_PAGE_SIZE } from '@/config';

const Search = () => {
	const searchParams = useSearchParams();
	const router = useRouter();
	const pathname = usePathname();
	const query = (searchParams?.get('query') ?? '').trim();
	const page = Math.max(1, Number(searchParams?.get('page')) || 1);

	const { data, isLoading, error } = useRequest(
		signal => (query ? searchProducts(query, page, DEFAULT_PAGE_SIZE, signal) : null),
		[query, page]
	);

	const changePage = (newPage: number) => {
		router.push(`${pathname}?${new URLSearchParams({ query, page: String(newPage) })}`);
		window.scrollTo({ top: 0, behavior: 'smooth' });
	};

	return (
		<div>
			<SectionTitle title={query ? `Пошук: «${query}»` : 'Пошук'} />

			{/* Поле пошуку тут потрібне насамперед на мобільних, де в шапці його немає */}
			<Form action='/search' className='flex gap-2 pb-6 max-w-2xl 3xl:max-w-4xl'>
				<input
					key={query}
					name='query'
					defaultValue={query}
					placeholder='Артикул або назва товару'
					className='flex-1 border rounded-lg px-3 py-2 3xl:py-4 3xl:text-xl'
				/>
				<button type='submit' className='rounded-lg bg-cyellow px-4 3xl:px-8 3xl:text-xl'>
					Знайти
				</button>
			</Form>

			{!query ? (
				<p className='3xl:text-xl'>Введіть артикул (наприклад, 50100) або частину назви товару.</p>
			) : !data ? (
				isLoading ? <Loader /> : <p className='text-red-600'>{error}</p>
			) : (
				<div className={cn('transition-opacity', isLoading && 'opacity-50')}>
					<p className='pb-4 text-sm 3xl:text-xl text-slate-500'>Знайдено товарів: {data.totalCount}</p>
					{data.products.length > 0 ? (
						<Articles products={data.products} />
					) : (
						<p className='py-6 3xl:text-xl'>Нічого не знайдено. Спробуйте інший запит.</p>
					)}
					<Pagination
						page={data.page}
						maxPages={Math.ceil(data.totalCount / data.pageSize)}
						onPageChange={changePage}
					/>
				</div>
			)}
		</div>
	);
};

export default Search;
