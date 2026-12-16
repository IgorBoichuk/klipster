'use client';
import { useMemo, type CSSProperties } from 'react';
import { SectionTitle } from './SectionTitle';
import { CategoryCard } from './CategoryCard';
import { Loader } from './Loader';
import useCategories from '@/app/hooks/useCategories';
import type { SectionColumns } from '@/types/home';

interface SectionsProps {
	title?: string;
	columns?: SectionColumns;
	hidden?: number[];
	order?: number[];
	showCount?: boolean;
}

const DEFAULT_COLUMNS: SectionColumns = { mobile: 2, tablet: 3, desktop: 4, wide: 5 };

// Кореневі розділи каталогу на головній; які показувати, в якому порядку і скільки в ряд — з адмінки («Головна сторінка»)
export const Sections = ({ title = 'Розділи', columns = DEFAULT_COLUMNS, hidden = [], order = [], showCount = true }: SectionsProps) => {
	const { sections, isLoading, error } = useCategories();

	const visible = useMemo(() => {
		const position = new Map(order.map((id, index) => [id, index]));
		return sections
			.filter(section => !hidden.includes(section.id))
			.map((section, index) => ({ section, rank: position.get(section.id) ?? order.length + index }))
			.sort((a, b) => a.rank - b.rank)
			.map(item => item.section);
	}, [sections, hidden, order]);

	const gridStyle = {
		'--cols-mobile': columns.mobile,
		'--cols-tablet': columns.tablet,
		'--cols-desktop': columns.desktop,
		'--cols-wide': columns.wide,
	} as CSSProperties;

	if (!isLoading && !error && !visible.length) return null;

	return (
		<div>
			{title && <SectionTitle title={title} />}
			{isLoading && <Loader />}
			{error && <p className='text-red-600'>Не вдалося завантажити розділи</p>}
			<ul
				style={gridStyle}
				className='grid gap-4 3xl:gap-8 grid-cols-[repeat(var(--cols-mobile),minmax(0,1fr))] md:grid-cols-[repeat(var(--cols-tablet),minmax(0,1fr))] lg:grid-cols-[repeat(var(--cols-desktop),minmax(0,1fr))] 3xl:grid-cols-[repeat(var(--cols-wide),minmax(0,1fr))]'
			>
				{visible.map(section => (
					<li key={section.id} className='h-full'>
						<CategoryCard
							title={section.name}
							image={section.image}
							count={showCount ? section.productCount : undefined}
							href={`/categories/${encodeURIComponent(section.slug)}`}
						/>
					</li>
				))}
			</ul>
		</div>
	);
};
