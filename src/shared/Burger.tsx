'use client';
import Image from 'next/image';
import BurgerMenu from '../../public/svg/burger.svg';
import Cross from '../../public/svg/cross.svg';
import { Popup } from './Popup';
import { NavMenu } from './NavMenu';
import { usePopup } from '@/app/hooks/usePopup';

export const Burger = () => {
	const { isOpenPopup, togglePopup } = usePopup();
	return (
		<div className='lg:hidden'>
			<button
				type='button'
				onClick={togglePopup}
				aria-label={isOpenPopup ? 'Закрити меню' : 'Відкрити меню'}
				aria-expanded={isOpenPopup}
				className='relative z-[60] flex w-6 h-6 items-center'
			>
				<Image src={isOpenPopup ? Cross : BurgerMenu} fill alt='' />
			</button>
			{isOpenPopup && (
				<Popup>
					<NavMenu burger />
				</Popup>
			)}
		</div>
	);
};
