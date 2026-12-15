import Image from 'next/image';
import Form from 'next/form';
import Link from 'next/link';
import { Container } from '../Container';
import Phone from '../../../public/svg/phone.svg';
import Find from '../../../public/svg/find.svg';
import User from '../../../public/svg/user.svg';
import { Burger } from '../Burger';
import { NavMenu } from '../NavMenu';
import { Logo } from '../Logo';
import { ShoppingCart } from '../ShoppingCart';
import { getSiteSettings } from '@/server/siteSettings';

const iconClass = 'relative block w-6 h-6 lg:w-8 lg:h-8 3xl:w-11 3xl:h-11';

export const Header = async () => {
	const settings = await getSiteSettings();
	return (
		<header className='sticky top-0 z-[100] bg-cdark border-b-cyellow border-b-[3px]'>
			<Container>
				<div className='py-4 3xl:py-6 flex justify-between items-center'>
					<Link
						href='/'
						aria-label={`${settings.companyName} — на головну`}
						className='relative block w-[102px] h-[46px] xl:w-[180px] xl:h-[80px] 2xl:w-[231px] 2xl:h-[103px] 3xl:w-[300px] 3xl:h-[134px]'
					>
						<Logo settings={settings} priority />
					</Link>
					{/* Після відправки значення поля додається до URL: /search?query=abc */}
					<Form action='/search' className='relative hidden lg:block w-1/2 h-8 xl:h-10 3xl:h-14'>
						<input
							name='query'
							type='search'
							aria-label='Пошук товарів'
							placeholder='Пошук за назвою, артикулом або категорією'
							className='absolute w-full px-2 3xl:px-4 h-full rounded-lg bg-cdark border-cdarkgray border text-cwhite 3xl:text-xl'
						/>
						<button
							type='submit'
							aria-label='Шукати'
							className='absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 xl:h-8 xl:w-8 3xl:h-11 3xl:w-11 3xl:right-2'
						>
							<Image src={Find} fill alt='' />
						</button>
					</Form>
					<div className='flex gap-6 3xl:gap-10'>
						<a href={`tel:${settings.phone}`} className={iconClass} aria-label='Зателефонувати'>
							<Image src={Phone} fill alt='' />
						</a>
						<Link href='/search' className={`${iconClass} lg:hidden`} aria-label='Пошук'>
							<Image src={Find} fill alt='' />
						</Link>
						<button type='button' className={iconClass} aria-label='Увійти'>
							<Image src={User} fill alt='' />
						</button>
						<ShoppingCart />
						<Burger />
					</div>
				</div>
				<NavMenu header />
			</Container>
		</header>
	);
};
