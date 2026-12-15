import Link from 'next/link';
import { Container } from '../Container';
import { NavMenu } from '../NavMenu';
import { Socials } from '../Socials';
import { Logo } from '../Logo';
import { getSiteSettings } from '@/server/siteSettings';

export const Footer = async () => {
	const settings = await getSiteSettings();
	return (
		<footer className='bg-cdark border-2 py-[12px] xl:py-[24px] 3xl:py-[40px]'>
			<Container>
				<div className='grid grid-cols-2 lg:flex justify-between'>
					<div className='flex flex-col gap-3 justify-between'>
						<Link
							href='/'
							aria-label={`${settings.companyName} — на головну`}
							className='relative block w-[102px] h-[46px] xl:w-[180px] xl:h-[80px] 2xl:w-[231px] 2xl:h-[103px] 3xl:w-[300px] 3xl:h-[134px]'
						>
							<Logo settings={settings} />
						</Link>
						<Socials custom='lg:hidden grid grid-cols-4 gap-3 w-max' />
					</div>
					<div className='flex flex-col lg:flex-row gap-3 3xl:gap-12 justify-center'>
						<NavMenu footer />
						<Socials custom='hidden lg:grid grid-cols-2 gap-y-4 gap-x-6 3xl:gap-y-6 3xl:gap-x-10' />
					</div>
				</div>
			</Container>
		</footer>
	);
};
