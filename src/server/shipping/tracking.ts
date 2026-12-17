/**
 * Відстеження ЕН і автоматичні статуси замовлень:
 * передано перевізнику → «Відправлено», отримано покупцем → «Виконано».
 * Перевіряється кожні 30 хвилин (і кнопкою в замовленні).
 */
import { Prisma } from '@prisma/client';
import prisma from '../../../prisma/lib/prisma';
import { AdminError } from '../adminAuth';
import { ensureSiteTables } from '../schema';
import { toNumber } from '../admin/common';
import { advanceOrderStatus, getOrderStatusIds } from '../admin/orderStatuses';
import { getShippingSettings } from './settings';
import { npCall } from './novaposhtaApi';
import { getShipmentLifecycle } from './ukrposhtaApi';
import type { Carrier } from '@/types/shipping';
import { T, A } from '@/server/tables';

type Stage = 'created' | 'shipped' | 'completed' | 'none';

interface TrackResult {
	code: string;
	text: string;
	stage: Stage;
}

// Нова Пошта: 1 — створена, ще не передана; 2 — видалена; 3 — не знайдена; 9/10/11 — отримана
const npStage = (code: string): Stage => {
	if (code === '1') return 'created';
	if (code === '2' || code === '3' || code === '') return 'none';
	if (code === '9' || code === '10' || code === '11') return 'completed';
	return 'shipped';
};

const UP_TEXT: Record<string, string> = {
	CREATED: 'Створено, ще не передано у відділення',
	REGISTERED: 'Прийнято у відділенні',
	DELIVERING: 'Прямує до відділення отримувача',
	IN_DEPARTMENT: 'Прибуло у відділення отримувача',
	FORWARDING: 'Переадресовано',
	STORAGE: 'Передано на зберігання',
	RETURNING: 'Повертається відправнику',
	RETURNED: 'Повернуто відправнику',
	DELIVERED: 'Вручено отримувачу',
	CANCELED: 'Реєстрацію скасовано',
	DELETED: 'Видалено',
};
const upStage = (status: string): Stage =>
	status === 'DELIVERED'
		? 'completed'
		: status === 'CREATED'
			? 'created'
			: status === 'CANCELED' || status === 'DELETED' || !status
				? 'none'
				: 'shipped';

interface Candidate {
	orderId: number;
	carrier: Carrier;
	number: string;
	ref: string;
	telephone: string;
}

const trackNovaPoshta = async (apiKey: string, items: Candidate[]) => {
	const results = new Map<number, TrackResult>();
	for (let index = 0; index < items.length; index += 100) {
		const chunk = items.slice(index, index + 100);
		const response = await npCall<{ Number: string; StatusCode: string | number; Status: string }>(apiKey, 'TrackingDocument', 'getStatusDocuments', {
			Documents: chunk.map(item => ({ DocumentNumber: item.number, Phone: item.telephone.replace(/\D/g, '') })),
		});
		for (const row of response.data) {
			const item = chunk.find(candidate => candidate.number === String(row.Number));
			if (item)
				results.set(item.orderId, { code: String(row.StatusCode ?? ''), text: row.Status ?? '', stage: npStage(String(row.StatusCode ?? '')) });
		}
	}
	return results;
};

const trackUkrposhta = async (items: Candidate[]) => {
	const settings = (await getShippingSettings()).ukrposhta;
	const results = new Map<number, TrackResult>();
	for (const item of items) {
		const status = await getShipmentLifecycle(settings, item.ref);
		results.set(item.orderId, { code: status, text: UP_TEXT[status] ?? status, stage: upStage(status) });
	}
	return results;
};

const STAGE_COMMENT: Record<'shipped' | 'completed', string> = {
	shipped: 'Передано перевізнику',
	completed: 'Отримано покупцем',
};

/** Оновлює стан доставки; без orderId — усі замовлення, що ще в дорозі */
export const refreshTracking = async (orderId?: number) => {
	await ensureSiteTables();
	const ids = await getOrderStatusIds();
	// Одне замовлення — завжди; автоматично — лише ті, що чекають передачі або в дорозі
	const where = orderId ? Prisma.sql`s.order_id = ${orderId}` : Prisma.sql`o.order_status_id IN (${ids.awaitingPickup}, ${ids.shipped})`;
	const candidates = (
		await prisma.$queryRaw<Array<{ orderId: number; carrier: string; number: string; ref: string; telephone: string }>>`
			SELECT s.order_id AS orderId, s.carrier, s.number, s.ref, o.telephone
			FROM ${A.order_shipment} s JOIN ${T.order} o ON o.order_id = s.order_id
			WHERE ${where}`
	).map(row => ({ ...row, orderId: toNumber(row.orderId), carrier: row.carrier as Carrier }));
	if (!candidates.length) return null;

	const settings = await getShippingSettings();
	const results = new Map<number, TrackResult>();
	const np = candidates.filter(item => item.carrier === 'novaposhta');
	const up = candidates.filter(item => item.carrier === 'ukrposhta');
	if (np.length && settings.novaposhta.apiKey)
		for (const [id, result] of await trackNovaPoshta(settings.novaposhta.apiKey, np)) results.set(id, result);
	if (up.length && settings.ukrposhta.bearer && settings.ukrposhta.token)
		for (const [id, result] of await trackUkrposhta(up)) results.set(id, result);

	for (const [id, result] of results) {
		await prisma.$executeRaw`
			INSERT INTO ${A.shipment_tracking} (order_id, status_code, status_text, checked_at)
			VALUES (${id}, ${result.code.slice(0, 30)}, ${result.text.slice(0, 255)}, NOW())
			ON DUPLICATE KEY UPDATE status_code = VALUES(status_code), status_text = VALUES(status_text), checked_at = VALUES(checked_at)`;
		if (result.stage === 'shipped' || result.stage === 'completed') {
			const number = candidates.find(item => item.orderId === id)?.number ?? '';
			await advanceOrderStatus(id, result.stage, `${STAGE_COMMENT[result.stage]} (ЕН ${number}): ${result.text}`.slice(0, 500));
		}
	}
	return orderId ? (results.get(orderId) ?? null) : null;
};

/** Ручна перевірка одного замовлення */
export const refreshOrderTracking = async (orderId: number) => {
	const result = await refreshTracking(orderId);
	if (!result) throw new AdminError('Служба не повернула стан цієї ЕН (перевірте ключі в налаштуваннях)');
	return result;
};

const memory = globalThis as unknown as { storeTrackingTimer?: NodeJS.Timeout; storeTrackingRunning?: boolean };

export const scheduleTracking = () => {
	if (memory.storeTrackingTimer) return;
	const tick = async () => {
		if (memory.storeTrackingRunning) return;
		memory.storeTrackingRunning = true;
		try {
			await refreshTracking();
		} catch (error) {
			console.error('Shipment tracking failed:', error);
		} finally {
			memory.storeTrackingRunning = false;
		}
	};
	memory.storeTrackingTimer = setInterval(tick, 30 * 60 * 1000);
	memory.storeTrackingTimer.unref?.();
	setTimeout(tick, 2 * 60 * 1000).unref?.();
};
