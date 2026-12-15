'use client';
import { createContext, useContext, type ReactNode } from 'react';
import type { PublicSite } from '@/types/site';

// Налаштування сайту з адмінки для клієнтських компонентів (кошик, оформлення, меню)
const SiteContext = createContext<PublicSite | null>(null);

export const SiteProvider = ({ site, children }: { site: PublicSite; children: ReactNode }) => (
	<SiteContext.Provider value={site}>{children}</SiteContext.Provider>
);

export const useSite = (): PublicSite => {
	const site = useContext(SiteContext);
	if (!site) throw new Error('useSite must be used within SiteProvider');
	return site;
};
