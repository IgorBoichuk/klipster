import LoaderImg from '../../public/images/avatar/avatar4.svg';
import Image from 'next/image';

export const Loader = () => {
	return (
		<div role='status' aria-label='Завантаження' className='flex justify-center py-10'>
			<Image src={LoaderImg} alt='' className='w-20 h-20 3xl:w-28 3xl:h-28' />
		</div>
	);
};
