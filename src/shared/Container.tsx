import React, { FC } from 'react';
import { cn } from '@/config';

interface ContainerProps {
	children: React.ReactNode;
	custom?: string;
}

export const Container: FC<ContainerProps> = ({ children, custom }) => {
	return (
		<div className={cn('px-4 md:px-[30px] lg:px-[38px] xl:px-[160px] 3xl:px-[240px]', custom)}>{children}</div>
	);
};
