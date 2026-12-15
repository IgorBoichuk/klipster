import LogoImg from '../../public/logo/logo.svg';
import Image from 'next/image';

export const Logo = ({ priority = false }: { priority?: boolean }) => {
	return <Image src={LogoImg} fill priority={priority} alt='logo klipster' />;
};
