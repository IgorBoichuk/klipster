import { cn } from '@/config';

interface SectionTitleProps {
	title: string | null;
	custom?: string;
	as?: 'h1' | 'h2';
}

export const SectionTitle = ({ title, custom, as: Tag = 'h2' }: SectionTitleProps) => {
	return <Tag className={cn('text-left text-xl 3xl:text-3xl py-6 3xl:py-10 font-medium', custom)}>{title}</Tag>;
};
