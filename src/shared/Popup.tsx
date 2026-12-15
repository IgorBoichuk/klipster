'use client';

import { useEffect } from 'react';
import { usePopup } from '@/app/hooks/usePopup';
import { cn } from '@/config';

interface PopupProps {
	children?: React.ReactNode;
	customOverlay?: string;
}

// Напівпрозорий фон на весь екран; клік по ньому або Escape закриває всі вікна
export const Popup = ({ children, customOverlay }: PopupProps) => {
	const { closePopup, closeCart } = usePopup();

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				closePopup();
				closeCart();
			}
		};
		document.addEventListener('keydown', onKeyDown);
		return () => document.removeEventListener('keydown', onKeyDown);
	}, [closePopup, closeCart]);

	const handleClickOutside = (event: React.MouseEvent<HTMLDivElement>) => {
		if (event.target === event.currentTarget) {
			closePopup();
			closeCart();
		}
	};

	return (
		<div onClick={handleClickOutside} className={cn('fixed inset-0 z-50', customOverlay)}>
			{children}
		</div>
	);
};
