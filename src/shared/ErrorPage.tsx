'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

interface ErrorPageProps {
	message?: string;
}

export const ErrorPage = ({ message = 'Щось пішло не так' }: ErrorPageProps) => {
	const router = useRouter();

	return (
		<div className='flex flex-col items-start gap-4 py-10 3xl:py-16 3xl:text-2xl'>
			<p className='text-xl 3xl:text-3xl font-medium'>{message}</p>
			<div className='flex gap-4'>
				<button type='button' onClick={() => router.back()} className='rounded-xl bg-cyellow px-4 py-2 3xl:px-6 3xl:py-3'>
					Повернутись назад
				</button>
				<Link href='/' className='rounded-xl border px-4 py-2 3xl:px-6 3xl:py-3'>
					На головну
				</Link>
			</div>
		</div>
	);
};
