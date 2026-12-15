'use client';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { StaticImageData } from 'next/image';

export interface CartItem {
	id: number;
	image: StaticImageData | string;
	title: string;
	article: string;
	price: number;
	quantity: number;
}

interface CartContextType {
	partsInCart: CartItem[];
	// true після того, як кошик прочитано з localStorage
	isReady: boolean;
	totalPrice: number;
	addToCart: (item: CartItem) => void;
	removeFromCart: (id: number) => void;
	updateQuantity: (id: number, quantity: number) => void;
	clearCart: () => void;
}

const STORAGE_KEY = 'cart';

const CartContext = createContext<CartContextType | undefined>(undefined);

const readStoredCart = (): CartItem[] => {
	try {
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
		return Array.isArray(stored) ? stored : [];
	} catch {
		return [];
	}
};

export const CartProvider = ({ children }: { children: ReactNode }) => {
	const [partsInCart, setPartsInCart] = useState<CartItem[]>([]);
	const isLoaded = useRef(false);
	const [isReady, setIsReady] = useState(false);

	// Кошик читаємо після монтування, щоб серверна і клієнтська розмітка збігались
	useEffect(() => {
		setPartsInCart(readStoredCart());
		isLoaded.current = true;
		setIsReady(true);
	}, []);

	useEffect(() => {
		// Не перезаписуємо збережений кошик порожнім масивом до того, як його прочитали
		if (isLoaded.current) {
			localStorage.setItem(STORAGE_KEY, JSON.stringify(partsInCart));
		}
	}, [partsInCart]);

	const addToCart = useCallback((item: CartItem) => {
		setPartsInCart(prev =>
			prev.some(cartItem => cartItem.id === item.id)
				? prev.map(cartItem =>
						cartItem.id === item.id ? { ...cartItem, quantity: cartItem.quantity + item.quantity } : cartItem
				  )
				: [...prev, item]
		);
	}, []);

	const removeFromCart = useCallback((id: number) => {
		setPartsInCart(prev => prev.filter(item => item.id !== id));
	}, []);

	const clearCart = useCallback(() => setPartsInCart([]), []);

	const updateQuantity = useCallback((id: number, quantity: number) => {
		setPartsInCart(prev => prev.map(item => (item.id === id ? { ...item, quantity: Math.max(1, quantity) } : item)));
	}, []);

	const totalPrice = useMemo(
		// Округлення до копійок: 9.1 × 3 у JavaScript дає 27.299999999999997
		() => Math.round(partsInCart.reduce((sum, part) => sum + part.price * part.quantity, 0) * 100) / 100,
		[partsInCart]
	);

	const value = useMemo(
		() => ({ partsInCart, isReady, totalPrice, addToCart, removeFromCart, clearCart, updateQuantity }),
		[partsInCart, isReady, totalPrice, addToCart, removeFromCart, clearCart, updateQuantity]
	);

	return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export const useCart = (): CartContextType => {
	const context = useContext(CartContext);
	if (!context) {
		throw new Error('useCart must be used within a CartProvider');
	}
	return context;
};
