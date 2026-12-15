import type { Metadata } from 'next';
import Form from 'next/form';
import Link from 'next/link';
import { searchProducts } from '@/server/catalog';
import { SectionTitle } from '@/shared/SectionTitle';
import { Articles } from '@/shared/Articles';
import { UrlPagination } from '@/shared/UrlPagination';
import { DEFAULT_PAGE_SIZE } from '@/config';

interface PageProps {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? '';

// Результати пошуку не індексуємо (і в robots.txt вони закриті)
export const metadata: Metadata = { title: 'Пошук', robots: { index: false, follow: true } };

export default async function SearchPageRoute({ searchParams }: PageProps) {
	const params = await searchParams;
	const query = first(params.query).trim().slice(0, 100);
	const page = Math.min(Math.max(1, Number(first(params.page)) || 1), 1000);
	const data = query ? await searchProducts(query, page, DEFAULT_PAGE_SIZE) : null;

	return (
		<div>
			<SectionTitle as='h1' title={query ? `Пошук: «${query}»` : 'Пошук'} />

			{/* Поле пошуку тут потрібне насамперед на мобільних, де в шапці його немає */}
			<Form action='/search' className='flex gap-2 pb-6 max-w-2xl 3xl:max-w-4xl'>
				<input
					key={query}
					name='query'
					type='search'
					aria-label='Пошук товарів'
					defaultValue={query}
					placeholder='Артикул, назва товару або категорії'
					className='flex-1 border rounded-lg px-3 py-2 3xl:py-4 3xl:text-xl'
				/>
				<button type='submit' className='rounded-lg bg-cyellow px-4 3xl:px-8 3xl:text-xl'>
					Знайти
				</button>
			</Form>

			{!data ? (
				<p className='3xl:text-xl'>Введіть артикул (наприклад, 50100), частину назви товару або назву категорії.</p>
			) : (
				<div>
					{data.categories.length > 0 && page === 1 && (
						<div className='pb-6 3xl:pb-10'>
							<h2 className='pb-2 font-medium 3xl:text-xl'>Категорії</h2>
							<ul className='flex flex-wrap gap-2 3xl:gap-4'>
								{data.categories.map(category => (
									<li key={category.id}>
										<Link
											href={`/categories/${encodeURIComponent(category.slug)}`}
											className='block rounded-xl border border-amber-400 px-3 py-1 3xl:px-5 3xl:py-2 hover:bg-cyellow 3xl:text-xl'
										>
											{category.name}
										</Link>
									</li>
								))}
							</ul>
						</div>
					)}
					<p className='pb-4 text-sm 3xl:text-xl text-slate-500'>Знайдено товарів: {data.totalCount}</p>
					{data.products.length > 0 ? (
						<Articles products={data.products} />
					) : (
						<p className='py-6 3xl:text-xl'>Нічого не знайдено. Спробуйте інший запит.</p>
					)}
					<UrlPagination page={data.page} maxPages={Math.ceil(data.totalCount / data.pageSize)} />
				</div>
			)}
		</div>
	);
}
