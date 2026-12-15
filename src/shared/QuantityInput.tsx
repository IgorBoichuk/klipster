import { cn } from '@/config';

interface QuantityInputProps {
	value: number;
	onChange: (value: number) => void;
	custom?: string;
}

// Лічильник «− [n] +», який раніше був скопійований у три компоненти
export const QuantityInput = ({ value, onChange, custom }: QuantityInputProps) => {
	return (
		<div
			// Не даємо кліку «провалитись» до картки товару, яка відкриває сторінку товару
			onClick={event => event.stopPropagation()}
			className={cn('grid grid-cols-3 text-center bg-slate-200 rounded-xl items-center', custom)}
		>
			<button
				type='button'
				aria-label='Зменшити кількість'
				className='relative h-full vertical-after'
				onClick={() => onChange(Math.max(1, value - 1))}
			>
				-
			</button>
			<input
				aria-label='Кількість'
				className='w-full bg-slate-200 text-center appearance-none [&::-webkit-inner-spin-button]:hidden [&::-webkit-outer-spin-button]:hidden'
				type='number'
				min={1}
				value={value}
				onChange={event => {
					const number = parseInt(event.target.value, 10);
					onChange(Number.isNaN(number) || number < 1 ? 1 : number);
				}}
			/>
			<button
				type='button'
				aria-label='Збільшити кількість'
				className='relative h-full vertical-before'
				onClick={() => onChange(value + 1)}
			>
				+
			</button>
		</div>
	);
};
