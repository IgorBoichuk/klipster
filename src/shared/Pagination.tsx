import Image from 'next/image';
import Arrow from '../../public/svg/arrow.svg';
import { cn } from '@/config';

interface PaginationProps {
	page: number;
	maxPages: number;
	onPageChange: (page: number) => void;
}

// Показуємо першу, останню і кілька сторінок навколо поточної: 1 … 4 5 [6] 7 8 … 20
const getVisiblePages = (page: number, maxPages: number): Array<number | '…'> => {
	const pages: Array<number | '…'> = [];
	for (let i = 1; i <= maxPages; i++) {
		if (i === 1 || i === maxPages || Math.abs(i - page) <= 2) {
			pages.push(i);
		} else if (pages[pages.length - 1] !== '…') {
			pages.push('…');
		}
	}
	return pages;
};

const arrowButton =
	'bg-cblack w-6 h-6 3xl:w-9 3xl:h-9 flex justify-center items-center rounded disabled:opacity-30 disabled:cursor-not-allowed';

export const Pagination = ({ page, maxPages, onPageChange }: PaginationProps) => {
	if (maxPages <= 1) return null;

	return (
		<nav aria-label='Пагінація' className='flex justify-end items-center gap-4 py-10 3xl:text-xl'>
			<button className={arrowButton} onClick={() => onPageChange(page - 1)} disabled={page <= 1}>
				<Image src={Arrow} alt='Попередня сторінка' width={8} className='rotate-180 3xl:w-3' />
			</button>
			<div className='flex gap-2 3xl:gap-4'>
				{getVisiblePages(page, maxPages).map((item, index) =>
					item === '…' ? (
						<span key={`gap-${index}`}>…</span>
					) : (
						<button
							key={item}
							onClick={() => onPageChange(item)}
							disabled={item === page}
							aria-current={item === page ? 'page' : undefined}
							className={cn(item === page && 'font-bold text-xl 3xl:text-2xl bg-cyellow px-1 rounded-md')}
						>
							{item}
						</button>
					)
				)}
			</div>
			<button className={arrowButton} onClick={() => onPageChange(page + 1)} disabled={page >= maxPages}>
				<Image src={Arrow} alt='Наступна сторінка' width={8} className='3xl:w-3' />
			</button>
		</nav>
	);
};
