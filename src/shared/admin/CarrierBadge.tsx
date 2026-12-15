import { cn } from '@/config';
import type { Carrier } from '@/types/shipping';

const CARRIERS: Record<Carrier, { name: string; short: string; className: string }> = {
	novaposhta: { name: 'Нова Пошта', short: 'НП', className: 'bg-[#DA291C] text-white' },
	ukrposhta: { name: 'Укрпошта', short: 'УП', className: 'bg-[#FFC20E] text-[#1E1E1E]' },
};

export const carrierName = (carrier: Carrier) => CARRIERS[carrier].name;

/** Позначка поштової служби у фірмових кольорах (замість логотипа) */
export const CarrierBadge = ({ carrier, withName = true, className }: { carrier: Carrier; withName?: boolean; className?: string }) => (
	<span className={cn('inline-flex items-center gap-2 align-middle', className)}>
		<span aria-hidden='true' className={cn('inline-grid h-6 w-6 3xl:h-8 3xl:w-8 place-items-center rounded text-[10px] 3xl:text-xs font-bold', CARRIERS[carrier].className)}>
			{CARRIERS[carrier].short}
		</span>
		{withName ? <span>{CARRIERS[carrier].name}</span> : <span className='sr-only'>{CARRIERS[carrier].name}</span>}
	</span>
);
