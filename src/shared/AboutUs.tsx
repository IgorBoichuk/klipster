import Image from 'next/image';
import DefaultPhoto from '../../public/images/about.jpg';
import { sanitizeHtml } from '@/server/html';
import { SectionTitle } from './SectionTitle';

interface AboutUsProps {
	html: string;
	title?: string;
	image?: string; // фото з адмінки; порожньо — стандартне (public/images/about.jpg)
	alt: string;
}

// Опис компанії на головній — редагується в адмінці («Головна сторінка»)
export const AboutUs = ({ html, title, image, alt }: AboutUsProps) => {
	if (!html.trim()) return null;
	return (
		<div>
			{title && <SectionTitle title={title} />}
			<div
				className='bg-no-repeat bg-contain bg-center md:!bg-none md:grid md:grid-cols-2 md:gap-6 md:py-10 lg:py-14 lg:gap-20 3xl:gap-32 3xl:py-20 md:items-center'
				style={{ backgroundImage: `url('${image || DefaultPhoto.src}')` }}
			>
				{image ? (
					// eslint-disable-next-line @next/next/no-img-element
					<img src={image} alt={alt} loading='lazy' className='hidden md:block w-full h-auto rounded-xl' />
				) : (
					<Image src={DefaultPhoto} alt={alt} className='hidden md:block w-full h-auto rounded-xl' />
				)}
				<div
					className='about-text bg-cwhite bg-opacity-70 md:bg-opacity-0 py-10 md:py-0 text-xl xl:text-2xl 2xl:text-[32px] 3xl:text-[40px] 3xl:leading-snug [&_p]:mb-6 3xl:[&_p]:mb-10 [&_p:last-child]:mb-0'
					dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) }}
				/>
			</div>
		</div>
	);
};
