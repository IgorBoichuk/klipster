'use client';
import { useState } from 'react';
import { adminFetch } from './api';
import { Button, Field, inputClass } from './ui';
import type { IeProfile } from '@/types/importExport';

interface ProfileBarProps<T extends IeProfile> {
	kind: T['kind'];
	profiles: T[];
	selectedId: number;
	/** Обрано профіль зі списку (null — «без профілю»): батьківський компонент підставляє його налаштування */
	onSelect: (profile: T | null) => void;
	/** Назву змінено — профіль відв'язується, поточні налаштування лишаються й збережуться як новий профіль */
	onDetach: () => void;
	getSettings: () => T['settings'];
	onSaved: (profile: T) => void;
	onDeleted: () => void;
	onError: (message: string) => void;
	onMessage: (message: string) => void;
}

/**
 * Вибір, збереження й видалення профілю імпорту або експорту.
 * Обрано профіль — «Зберегти» оновлює його; не обрано (або змінено назву) — створюється новий.
 */
export const ProfileBar = <T extends IeProfile>({
	kind,
	profiles,
	selectedId,
	onSelect,
	onDetach,
	getSettings,
	onSaved,
	onDeleted,
	onError,
	onMessage,
}: ProfileBarProps<T>) => {
	const selected = profiles.find(profile => profile.id === selectedId) ?? null;
	const [name, setName] = useState(selected?.name ?? '');
	const [isBusy, setIsBusy] = useState(false);

	const changeName = (value: string) => {
		setName(value);
		if (selected && value.trim() !== selected.name) onDetach();
	};

	const save = async () => {
		const profileName = name.trim();
		if (!profileName) {
			onError('Вкажіть назву профілю');
			return;
		}
		setIsBusy(true);
		try {
			const body = { kind, name: profileName, settings: getSettings() };
			const profile = await adminFetch<T>(selected ? 'PUT' : 'POST', selected ? `/ie-profiles/${selected.id}` : '/ie-profiles', body);
			setName(profile.name);
			onSaved(profile);
			onMessage(selected ? `Профіль «${profile.name}» оновлено` : `Створено профіль «${profile.name}»`);
		} catch (error) {
			onError((error as Error).message);
		} finally {
			setIsBusy(false);
		}
	};

	const remove = async () => {
		if (!selected || !window.confirm(`Видалити профіль «${selected.name}»?`)) return;
		setIsBusy(true);
		try {
			await adminFetch('DELETE', `/ie-profiles/${selected.id}`);
			setName('');
			onDeleted();
			onMessage('Профіль видалено');
		} catch (error) {
			onError((error as Error).message);
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<div className='grid gap-3 md:grid-cols-[1fr_1fr_auto] items-end'>
			<Field label='Профіль' htmlFor={`${kind}-profile`}>
				<select
					id={`${kind}-profile`}
					value={selectedId}
					onChange={event => {
						const profile = profiles.find(item => item.id === Number(event.target.value)) ?? null;
						setName(profile?.name ?? '');
						onSelect(profile);
					}}
					className={inputClass}
				>
					<option value={0}>— Новий (без профілю) —</option>
					{profiles.map(profile => (
						<option key={profile.id} value={profile.id}>
							{profile.name}
						</option>
					))}
				</select>
			</Field>
			<Field label='Назва профілю' hint={selected ? 'Змініть назву, щоб зберегти як новий профіль' : undefined} htmlFor={`${kind}-profile-name`}>
				<input
					id={`${kind}-profile-name`}
					value={name}
					onChange={event => changeName(event.target.value)}
					placeholder={kind === 'import' ? 'Напр.: Прайс постачальника' : 'Напр.: Ціни й залишки'}
					className={inputClass}
					maxLength={100}
				/>
			</Field>
			<div className='flex flex-wrap gap-2'>
				<Button variant='primary' onClick={save} disabled={isBusy}>
					{selected ? 'Зберегти профіль' : 'Зберегти як новий профіль'}
				</Button>
				{selected && (
					<Button variant='danger' onClick={remove} disabled={isBusy}>
						Видалити
					</Button>
				)}
			</div>
		</div>
	);
};
