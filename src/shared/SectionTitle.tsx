import { cn } from '@/config';

interface SectionTitleProps {
	title: string | null;
	custom?: string;
}

export const SectionTitle = ({ title, custom }: SectionTitleProps) => {
	return <h2 className={cn('text-left text-xl 3xl:text-3xl py-6 3xl:py-10 font-medium', custom)}>{title}</h2>;
};
