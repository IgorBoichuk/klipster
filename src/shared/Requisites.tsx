'use client';
import { useState } from 'react';
import { useSite } from '@/app/providers/SiteProvider';

// Реквізити ФОП з кнопкою «Копіювати» біля IBAN
export const Requisites = ({ purpose }: { purpose: string }) => {
	const { settings } = useSite();
	const REQUISITES = { recipient: settings.requisitesRecipient, iban: settings.requisitesIban, taxId: settings.requisitesTaxId };
	const [copied, setCopied] = useState(false);

	const copyIban = async () => {
		try {
			await navigator.clipboard.writeText(REQUISITES.iban);
			setCopied(true);
			setTimeout(() => setCopied(false), 2000);
		} catch {
			// буфер обміну недоступний (наприклад, http) — IBAN можна виділити вручну
		}
	};

	return (
		<dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 3xl:gap-y-3'>
			<dt className='text-slate-500'>Отримувач</dt>
			<dd>{REQUISITES.recipient}</dd>
			<dt className='text-slate-500'>IBAN</dt>
			<dd className='flex flex-wrap items-center gap-2'>
				<span className='font-mono break-all'>{REQUISITES.iban}</span>
				<button type='button' onClick={copyIban} className='text-sm 3xl:text-lg text-amber-700 underline'>
					{copied ? 'Скопійовано' : 'Копіювати'}
				</button>
			</dd>
			<dt className='text-slate-500'>РНОКПП/ЄДРПОУ</dt>
			<dd>{REQUISITES.taxId}</dd>
			<dt className='text-slate-500'>Призначення</dt>
			<dd className='font-semibold'>{purpose}</dd>
		</dl>
	);
};
