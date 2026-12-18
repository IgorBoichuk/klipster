'use client';
import Image from 'next/image';
import Link from 'next/link';
import Cart from '../../public/svg/cartt.svg';
import CloseIcon from '../../public/svg/close.svg';
import EmptyCart from '../../public/images/cartpicture.png';
import { Popup } from './Popup';
import { usePopup } from '@/app/hooks/usePopup';
import { SectionTitle } from './SectionTitle';
import { QuantityInput } from './QuantityInput';
import { useCart } from '@/app/providers/CartContext';
import { formatMoney, formatPrice } from '@/config';
import { useSite } from '@/app/providers/SiteProvider';

export const ShoppingCart = () => {
	const { partsInCart, totalPrice, removeFromCart, updateQuantity } = useCart();
	const { isOpenCart, openCart, closeCart } = usePopup();
	const { minOrderSum } = useSite().settings;
	const canOrder = totalPrice >= minOrderSum;

	return (
		<div>
			<button type='button' onClick={openCart} aria-label='Кошик' data-icon className='relative block w-6 h-6 lg:w-8 lg:h-8 3xl:w-11 3xl:h-11'>
				<Image src={Cart} fill alt='' />
				{partsInCart.length > 0 && (
					<span className='absolute -top-2 -right-2 min-[400px]:-right-4 w-5 h-5 text-xs min-[400px]:w-6 min-[400px]:h-6 min-[400px]:text-base 3xl:w-8 3xl:h-8 3xl:text-lg rounded-full bg-cyellow text-cblack flex items-center justify-center'>
						{partsInCart.length}
					</span>
				)}
			</button>
			{isOpenCart && (
				<Popup customOverlay='bg-cblack/30'>
					<div className='absolute top-0 right-0 w-[80%] md:w-[50%] lg:w-[40%] 3xl:w-[30%] h-full flex flex-col gap-2 3xl:gap-4 pl-6 pr-2 pb-2 3xl:pl-10 3xl:pr-6 3xl:pb-6 bg-cwhite text-cblack'>
						<div className='flex justify-between items-center'>
							<SectionTitle title='Ваш кошик' />
							<button type='button' onClick={closeCart} aria-label='Закрити кошик' className='w-6 h-6 3xl:w-9 3xl:h-9'>
								<Image src={CloseIcon} alt='' className='w-full h-full' />
							</button>
						</div>

						{partsInCart.length === 0 ? (
							<div className='overflow-y-auto 3xl:text-xl'>
								<Image src={EmptyCart} alt='Порожній кошик' className='m-auto w-1/2' />
								<SectionTitle title='В кошику поки що пусто' />
								<span>Але це не пізно виправити :)</span>
							</div>
						) : (
							<div className='flex-1 overflow-y-auto grid gap-2 3xl:gap-4 content-start'>
								{partsInCart.map(part => (
									<div key={part.id} className='grid grid-cols-2 pb-2 border-b border-b-cdarkgray items-center'>
										<Image src={part.image} alt={part.title} width={500} height={500} className='rounded-lg drop-shadow-md w-32 3xl:w-48' />

										<div className='flex flex-col gap-2 pl-2'>
											<h2 className='text-sm 3xl:text-xl font-medium'>{part.title}</h2>
											<QuantityInput
												value={part.quantity}
												onChange={quantity => updateQuantity(part.id, quantity)}
												custom='w-20 h-8 3xl:w-32 3xl:h-11 3xl:text-xl'
											/>
											<span className='text-xs 3xl:text-lg'>Сума {formatMoney(part.quantity * part.price)} грн.</span>
											<button
												type='button'
												onClick={() => removeFromCart(part.id)}
												className='bg-cyellow text-cwhite w-max px-2 rounded-lg text-sm md:text-base 3xl:text-xl'
											>
												Видалити
											</button>
										</div>
									</div>
								))}
							</div>
						)}

						<div className='3xl:text-xl'>
							{!canOrder && <p className='text-red-600'>Мінімальна сума до замовлення {minOrderSum} грн</p>}
							<p>Сума Вашого замовлення {formatPrice(totalPrice)}</p>
						</div>

						{canOrder ? (
							<Link
								href='/checkout'
								onClick={closeCart}
								className='block text-center text-cwhite w-full py-2 3xl:py-4 rounded-lg text-lg 3xl:text-2xl font-medium bg-cyellow hover:bg-amber-500'
							>
								Оформити замовлення
							</Link>
						) : (
							<button
								type='button'
								disabled
								className='text-cwhite w-full py-2 3xl:py-4 rounded-lg text-lg 3xl:text-2xl font-medium bg-cgray cursor-not-allowed'
							>
								Оформити замовлення
							</button>
						)}
					</div>
				</Popup>
			)}
		</div>
	);
};
