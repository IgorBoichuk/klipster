import { cn } from '@/config';
import { PAYMENT_STATUS_NAMES, PAYMENT_STATUS_TONE } from '@/shared/paymentLabels';
import type { PaymentStatus } from '@/types/payments';

/** Статус оплати кольоровою плашкою: червона — не оплачено, жовта — очікує оплати, зелена — оплачено */
export const PaymentStatusBadge = ({ status, className }: { status: PaymentStatus; className?: string }) => (
	<span className={cn('inline-block rounded-md border px-2 py-0.5 text-xs 3xl:text-base font-medium whitespace-nowrap', PAYMENT_STATUS_TONE[status], className)}>
		{PAYMENT_STATUS_NAMES[status]}
	</span>
);
