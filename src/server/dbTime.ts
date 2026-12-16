/**
 * Час у базі.
 * OpenCart і наші запити пишуть дати через NOW() — це місцевий час сервера MySQL (Київ), без позначки часового поясу.
 * Prisma читає DATETIME так, ніби це UTC, тож без перетворення час зсувається на 2–3 години.
 * Поясом бази можна керувати змінною DB_TIME_ZONE (IANA-назва, напр. Europe/Kyiv).
 */
const DB_TIME_ZONE = process.env.DB_TIME_ZONE || 'Europe/Kyiv';

const zoneFormat = new Intl.DateTimeFormat('en-US', {
	timeZone: DB_TIME_ZONE,
	hourCycle: 'h23',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit',
	hour: '2-digit',
	minute: '2-digit',
	second: '2-digit',
});

/** Зміщення поясу бази відносно UTC у мілісекундах у заданий момент (враховує літній час) */
const zoneOffset = (instant: number) => {
	const parts = Object.fromEntries(zoneFormat.formatToParts(new Date(instant)).map(part => [part.type, Number(part.value)]));
	const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
	return wall - Math.floor(instant / 1000) * 1000;
};

/** DATETIME з бази (місцевий час, прочитаний Prisma як UTC) → справжній момент часу в ISO */
export const fromDbTime = (value: Date | string): string => {
	const wall = new Date(value).getTime();
	let instant = wall - zoneOffset(wall);
	// Біля переходу на літній/зимовий час зміщення в момент instant може відрізнятися — уточнюємо
	const corrected = wall - zoneOffset(instant);
	if (corrected !== instant) instant = corrected;
	return new Date(instant).toISOString();
};

export const fromDbTimeOrNull = (value: Date | string | null | undefined) => (value ? fromDbTime(value) : null);
