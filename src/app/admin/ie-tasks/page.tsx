'use client';
import { useCallback, useEffect, useState } from 'react';
import { adminFetch } from '@/shared/admin/api';
import { Alert, Button, Card, Checkbox, Field, HelpPanel, inputClass, PageHeader } from '@/shared/admin/ui';
import { SCHEDULE_HELP, TASKS_HELP } from '@/shared/admin/ieHelp';
import { cn } from '@/config';
import type { IeLogEntry, IeProfile, IeTask, TaskSchedule } from '@/types/importExport';

interface TasksData {
	tasks: IeTask[];
	logs: IeLogEntry[];
	cronUrl: string;
	origin: string;
}

interface Draft {
	id: number | null;
	name: string;
	profileId: number;
	enabled: boolean;
	schedule: TaskSchedule;
}

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const EMPTY: Draft = { id: null, name: '', profileId: 0, enabled: true, schedule: { type: 'daily', everyMinutes: 60, time: '06:00', weekdays: [] } };

const describe = (schedule: TaskSchedule) => {
	if (schedule.type === 'manual') return 'вручну / за посиланням';
	if (schedule.type === 'interval') return `кожні ${schedule.everyMinutes} хв`;
	if (schedule.type === 'weekly') return `${schedule.weekdays.map(day => WEEKDAYS[day - 1]).join(', ')} о ${schedule.time}`;
	return `щодня о ${schedule.time}`;
};
const formatDate = (value: string | null) => (value ? new Date(value.replace(' ', 'T')).toLocaleString('uk-UA') : '—');

export default function IeTasksPage() {
	const [data, setData] = useState<TasksData | null>(null);
	const [profiles, setProfiles] = useState<IeProfile[]>([]);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [message, setMessage] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		const [tasks, list] = await Promise.all([adminFetch<TasksData>('GET', '/ie-tasks'), adminFetch<IeProfile[]>('GET', '/ie-profiles')]);
		setData(tasks);
		setProfiles(list);
	}, []);

	useEffect(() => {
		load().catch(err => setError((err as Error).message));
	}, [load]);

	// Поки щось виконується — оновлюємо стан
	const isRunning = data?.tasks.some(task => task.lastStatus === 'running');
	useEffect(() => {
		if (!isRunning) return;
		const timer = setInterval(() => load().catch(() => undefined), 3000);
		return () => clearInterval(timer);
	}, [isRunning, load]);

	const act = async (work: () => Promise<string | void>) => {
		setBusy(true);
		setError(null);
		setMessage(null);
		try {
			const text = await work();
			if (text) setMessage(text);
			await load();
		} catch (err) {
			setError((err as Error).message);
		} finally {
			setBusy(false);
		}
	};

	const save = () =>
		act(async () => {
			if (!draft) return;
			const body = { name: draft.name, profileId: draft.profileId, enabled: draft.enabled, schedule: draft.schedule };
			if (draft.id) await adminFetch('PUT', `/ie-tasks/${draft.id}`, body);
			else await adminFetch('POST', '/ie-tasks', body);
			setDraft(null);
			return 'Завдання збережено';
		});

	const copy = (text: string) => navigator.clipboard?.writeText(text).then(() => setMessage('Скопійовано'));
	const updateSchedule = (patch: Partial<TaskSchedule>) =>
		setDraft(previous => previous && { ...previous, schedule: { ...previous.schedule, ...patch } });
	const profile = profiles.find(item => item.id === draft?.profileId);
	const profileWarning =
		profile?.kind === 'import' && profile.settings.source.type === 'file'
			? 'Цей профіль читає файл з комп’ютера — змініть у ньому джерело на «Посилання», «FTP», «API» або «Файл на сервері».'
			: profile?.kind === 'export' && !profile.settings.publish?.enabled
				? 'У цьому профілі не увімкнено «Публікацію прайсу» — завдання не матиме що оновлювати.'
				: null;

	return (
		<>
			<PageHeader title='Автозавдання'>
				<p className='text-sm 3xl:text-lg text-slate-500'>Імпорт і публікація прайсів за розкладом або за посиланням для cron.</p>
			</PageHeader>
			<div className='grid gap-4'>
				<Card title='Як налаштувати'>
					<HelpPanel title='Розклад, cron і приклади налаштування'>{TASKS_HELP(data?.cronUrl ?? 'https://ваш-сайт/api/cron/ie?key=КЛЮЧ')}</HelpPanel>
					{data && (
						<div className='grid gap-2'>
							<Field label='Посилання для зовнішнього cron' help='Додайте &task=ID завдання. Посилання містить секретний ключ — не публікуйте його.'>
								<div className='flex flex-wrap gap-2'>
									<input
										readOnly
										value={`${data.cronUrl}&task=`}
										className={cn(inputClass, 'flex-1 font-mono')}
										onFocus={event => event.target.select()}
									/>
									<Button onClick={() => copy(`${data.cronUrl}&task=`)}>Копіювати</Button>
									<Button
										variant='danger'
										disabled={busy}
										onClick={() =>
											window.confirm('Створити новий ключ? Старі посилання в cron перестануть працювати — їх треба буде замінити.') &&
											act(async () => {
												await adminFetch('POST', '/ie-tasks?key=new');
												return 'Створено новий ключ — оновіть посилання в cron';
											})
										}
									>
										Новий ключ
									</Button>
								</div>
							</Field>
						</div>
					)}
				</Card>

				<Card
					title='Завдання'
					actions={
						!draft && (
							<Button variant='primary' onClick={() => setDraft(EMPTY)}>
								Додати завдання
							</Button>
						)
					}
				>
					{draft && (
						<div className='mb-4 grid gap-3 rounded-lg border border-amber-300 bg-amber-50/40 p-3 md:grid-cols-2'>
							<Field label='Назва'>
								<input
									value={draft.name}
									onChange={event => setDraft({ ...draft, name: event.target.value })}
									placeholder='Введіть назву завдання'
									className={inputClass}
								/>
							</Field>
							<Field
								label='Профіль'
								help='Профіль імпорту (з джерелом «Посилання», «FTP», «API» чи «Файл на сервері») або експорту з увімкненою публікацією прайсу.'
								hint={profileWarning ?? undefined}
							>
								<select
									value={draft.profileId}
									onChange={event => setDraft({ ...draft, profileId: Number(event.target.value) })}
									className={inputClass}
								>
									<option value={0}>— оберіть —</option>
									<optgroup label='Імпорт'>
										{profiles
											.filter(item => item.kind === 'import')
											.map(item => (
												<option key={item.id} value={item.id}>
													{item.name}
												</option>
											))}
									</optgroup>
									<optgroup label='Експорт (публікація прайсу)'>
										{profiles
											.filter(item => item.kind === 'export')
											.map(item => (
												<option key={item.id} value={item.id}>
													{item.name}
												</option>
											))}
									</optgroup>
								</select>
							</Field>
							<Field label='Розклад' help={SCHEDULE_HELP}>
								<select
									value={draft.schedule.type}
									onChange={event => updateSchedule({ type: event.target.value as TaskSchedule['type'] })}
									className={inputClass}
								>
									<option value='daily'>Щодня</option>
									<option value='weekly'>По днях тижня</option>
									<option value='interval'>Інтервал</option>
									<option value='manual'>Лише вручну / за посиланням</option>
								</select>
							</Field>
							{(draft.schedule.type === 'daily' || draft.schedule.type === 'weekly') && (
								<Field label='Час (Київ)'>
									<input
										type='time'
										value={draft.schedule.time}
										onChange={event => updateSchedule({ time: event.target.value })}
										className={inputClass}
									/>
								</Field>
							)}
							{draft.schedule.type === 'interval' && (
								<Field label='Кожні, хвилин' hint='Від 5 хвилин до тижня (10080).'>
									<input
										type='number'
										min={5}
										max={10080}
										value={draft.schedule.everyMinutes}
										onChange={event => updateSchedule({ everyMinutes: Math.trunc(Number(event.target.value)) || 60 })}
										className={inputClass}
									/>
								</Field>
							)}
							{draft.schedule.type === 'weekly' && (
								<Field label='Дні'>
									<div className='flex flex-wrap gap-3 py-2'>
										{WEEKDAYS.map((label, index) => (
											<Checkbox
												key={label}
												checked={draft.schedule.weekdays.includes(index + 1)}
												onChange={checked =>
													updateSchedule({
														weekdays: checked
															? [...draft.schedule.weekdays, index + 1].sort()
															: draft.schedule.weekdays.filter(day => day !== index + 1),
													})
												}
												label={label}
											/>
										))}
									</div>
								</Field>
							)}
							<div className='flex items-end pb-2'>
								<Checkbox checked={draft.enabled} onChange={enabled => setDraft({ ...draft, enabled })} label='Увімкнено' />
							</div>
							<div className='flex gap-2 md:col-span-2'>
								<Button variant='primary' onClick={save} disabled={busy || !draft.name.trim() || !draft.profileId}>
									Зберегти
								</Button>
								<Button variant='ghost' onClick={() => setDraft(null)}>
									Скасувати
								</Button>
							</div>
						</div>
					)}

					{!data ? null : data.tasks.length ? (
						<div className='overflow-x-auto'>
							<table className='w-full text-sm 3xl:text-lg'>
								<thead className='text-left text-slate-500'>
									<tr>
										<th className='py-2 pr-3 font-medium'>ID</th>
										<th className='py-2 pr-3 font-medium'>Завдання</th>
										<th className='py-2 pr-3 font-medium'>Розклад</th>
										<th className='py-2 pr-3 font-medium'>Останній запуск</th>
										<th className='py-2 pr-3 font-medium'>Наступний</th>
										<th className='py-2 font-medium' />
									</tr>
								</thead>
								<tbody>
									{data.tasks.map(task => (
										<tr key={task.id} className={cn('border-t border-slate-100 align-top', !task.enabled && 'opacity-60')}>
											<td className='py-2 pr-3 text-slate-500'>{task.id}</td>
											<td className='py-2 pr-3'>
												<div className='font-medium'>{task.name}</div>
												<div className='text-xs 3xl:text-base text-slate-500'>
													{task.kind === 'import' ? 'Імпорт' : 'Експорт'}: {task.profileName}
												</div>
											</td>
											<td className='py-2 pr-3'>{task.enabled ? describe(task.schedule) : 'вимкнено'}</td>
											<td className='py-2 pr-3'>
												{formatDate(task.lastRunAt)}
												{task.lastStatus && (
													<div
														className={cn(
															'text-xs 3xl:text-base',
															task.lastStatus === 'error' ? 'text-red-700' : task.lastStatus === 'running' ? 'text-amber-700' : 'text-green-700'
														)}
													>
														{task.lastStatus === 'running' ? 'виконується…' : task.lastMessage}
													</div>
												)}
											</td>
											<td className='py-2 pr-3'>{task.enabled && task.schedule.type !== 'manual' ? formatDate(task.nextRunAt) : '—'}</td>
											<td className='py-2'>
												<div className='flex flex-wrap justify-end gap-1'>
													<Button
														className='px-2 py-1'
														disabled={busy || task.lastStatus === 'running'}
														onClick={() =>
															act(async () => {
																await adminFetch('POST', `/ie-tasks/${task.id}`);
																return 'Запущено — результат з’явиться в журналі';
															})
														}
													>
														Запустити
													</Button>
													<Button className='px-2 py-1' onClick={() => copy(task.runUrl)} title={task.runUrl}>
														Посилання
													</Button>
													<Button
														className='px-2 py-1'
														onClick={() =>
															setDraft({ id: task.id, name: task.name, profileId: task.profileId, enabled: task.enabled, schedule: task.schedule })
														}
													>
														Змінити
													</Button>
													<Button
														variant='ghost'
														className='px-2 py-1 text-red-700'
														disabled={busy}
														onClick={() =>
															window.confirm(`Видалити завдання «${task.name}»?`) &&
															act(async () => {
																await adminFetch('DELETE', `/ie-tasks/${task.id}`);
																return 'Завдання видалено';
															})
														}
													>
														✕
													</Button>
												</div>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					) : (
						!draft && <p className='text-sm 3xl:text-lg text-slate-500'>Завдань ще немає.</p>
					)}
				</Card>

				{message && <Alert kind='success'>{message}</Alert>}
				{error && <Alert>{error}</Alert>}

				<Card
					title='Журнал'
					actions={
						<Button variant='ghost' onClick={() => load().catch(err => setError((err as Error).message))}>
							Оновити
						</Button>
					}
				>
					{data?.logs.length ? (
						<div className='max-h-[32rem] overflow-auto'>
							<table className='w-full text-sm 3xl:text-lg'>
								<thead className='sticky top-0 bg-white text-left text-slate-500'>
									<tr>
										<th className='py-2 pr-3 font-medium'>Час</th>
										<th className='py-2 pr-3 font-medium'>Завдання</th>
										<th className='py-2 font-medium'>Результат</th>
									</tr>
								</thead>
								<tbody>
									{data.logs.map(log => (
										<tr key={log.id} className='border-t border-slate-100 align-top'>
											<td className='py-1.5 pr-3 whitespace-nowrap text-slate-500'>{formatDate(log.startedAt)}</td>
											<td className='py-1.5 pr-3'>
												{log.taskName}
												<span className='text-xs text-slate-400'> · {log.kind === 'import' ? 'імпорт' : 'експорт'}</span>
											</td>
											<td className={cn('py-1.5', log.status === 'error' ? 'text-red-700' : 'text-slate-700')}>{log.message}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					) : (
						<p className='text-sm 3xl:text-lg text-slate-500'>Записів немає.</p>
					)}
				</Card>
			</div>
		</>
	);
}
