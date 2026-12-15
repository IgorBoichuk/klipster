'use client';
import { createContext, useMemo, useState } from 'react';

export interface IPopupContext {
	isOpenPopup: boolean;
	closePopup: () => void;
	openPopup: () => void;
	togglePopup: () => void;
	openCart: () => void;
	closeCart: () => void;
	isOpenCart: boolean;
}

interface PopupProps {
	children: React.ReactNode;
}

const noop = () => {};

export const PopupContext = createContext<IPopupContext>({
	isOpenPopup: false,
	closePopup: noop,
	openPopup: noop,
	togglePopup: noop,
	openCart: noop,
	closeCart: noop,
	isOpenCart: false,
});

export const PopupProvider = ({ children }: PopupProps) => {
	const [isOpenPopup, setIsOpenPopup] = useState(false);
	const [isOpenCart, setIsOpenCart] = useState(false);

	const contextValue = useMemo<IPopupContext>(
		() => ({
			isOpenPopup,
			isOpenCart,
			closePopup: () => setIsOpenPopup(false),
			openPopup: () => setIsOpenPopup(true),
			togglePopup: () => setIsOpenPopup(prev => !prev),
			openCart: () => setIsOpenCart(true),
			closeCart: () => setIsOpenCart(false),
		}),
		[isOpenPopup, isOpenCart]
	);

	return <PopupContext.Provider value={contextValue}>{children}</PopupContext.Provider>;
};
