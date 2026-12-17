/**
 * Службові таблиці сайту (налаштування, користувачі адмінки, сторінки, доставка, оплата…).
 * Таблиці магазину не змінюються — поруч створюються службові з приставкою appPrefix
 * (типово <приставка>app_, див. config.ts), якщо їх ще немає.
 */
import prisma from '../../prisma/lib/prisma';
import { requireConfig } from './config';

/** Службові таблиці сайту; p — приставка службових таблиць */
export const appTables = (p: string) => [
	// Які характеристики показувати в товарах категорії і за якими фільтрувати.
	// Якщо для категорії рядків немає — діють налаштування батьківської категорії
	`CREATE TABLE IF NOT EXISTS ${p}category_attribute (
		category_id INT NOT NULL,
		attribute_id INT NOT NULL,
		show_in_product TINYINT(1) NOT NULL DEFAULT 1,
		is_filter TINYINT(1) NOT NULL DEFAULT 0,
		sort_order INT NOT NULL DEFAULT 0,
		PRIMARY KEY (category_id, attribute_id),
		KEY attribute_id (attribute_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Користувачі адмінки. Логін унікальний без урахування регістру (колація _ci)
	`CREATE TABLE IF NOT EXISTS ${p}admin_user (
		user_id INT NOT NULL AUTO_INCREMENT,
		name VARCHAR(100) NOT NULL,
		login VARCHAR(50) NOT NULL,
		password_hash VARCHAR(255) NOT NULL,
		must_change_password TINYINT(1) NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		last_login_at DATETIME NULL,
		PRIMARY KEY (user_id),
		UNIQUE KEY login (login)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

	// Сесії адмінки: у cookie — випадковий токен, тут — лише його SHA-256
	`CREATE TABLE IF NOT EXISTS ${p}admin_session (
		token_hash CHAR(64) NOT NULL,
		user_id INT NOT NULL,
		expires_at DATETIME NOT NULL,
		created_at DATETIME NOT NULL,
		ip VARCHAR(45) NOT NULL DEFAULT '',
		PRIMARY KEY (token_hash),
		KEY user_id (user_id),
		KEY expires_at (expires_at)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Налаштування сайту (назва, логотип, контакти, реквізити…) — JSON за ключем
	`CREATE TABLE IF NOT EXISTS ${p}setting (
		name VARCHAR(64) NOT NULL,
		value MEDIUMTEXT NOT NULL,
		PRIMARY KEY (name)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Завантажені через адмінку файли (логотип тощо) — у базі, щоб сайт не залежав від диска сервера
	`CREATE TABLE IF NOT EXISTS ${p}upload (
		upload_id INT NOT NULL AUTO_INCREMENT,
		name VARCHAR(150) NOT NULL,
		mime VARCHAR(100) NOT NULL,
		size INT NOT NULL,
		data MEDIUMBLOB NOT NULL,
		created_at DATETIME NOT NULL,
		PRIMARY KEY (upload_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Профілі імпорту/експорту: співставлення колонок, джерело (файл або посилання), налаштування
	`CREATE TABLE IF NOT EXISTS ${p}import_profile (
		profile_id INT NOT NULL AUTO_INCREMENT,
		kind VARCHAR(10) NOT NULL,
		name VARCHAR(100) NOT NULL,
		settings MEDIUMTEXT NOT NULL,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		PRIMARY KEY (profile_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Автозавдання імпорту / експорту (як CRON): профіль, розклад, останній запуск
	`CREATE TABLE IF NOT EXISTS ${p}ie_task (
		task_id INT NOT NULL AUTO_INCREMENT,
		name VARCHAR(100) NOT NULL,
		profile_id INT NOT NULL,
		enabled TINYINT(1) NOT NULL DEFAULT 1,
		schedule VARCHAR(500) NOT NULL,
		last_run_at DATETIME NULL,
		next_run_at DATETIME NULL,
		last_status VARCHAR(10) NULL,
		last_message VARCHAR(1000) NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL,
		PRIMARY KEY (task_id),
		KEY next_run (enabled, next_run_at)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Журнал запусків імпорту / експорту (вручну й за розкладом)
	`CREATE TABLE IF NOT EXISTS ${p}ie_log (
		log_id INT NOT NULL AUTO_INCREMENT,
		task_id INT NULL,
		task_name VARCHAR(100) NOT NULL DEFAULT '',
		kind VARCHAR(10) NOT NULL,
		status VARCHAR(10) NOT NULL,
		message VARCHAR(2000) NOT NULL DEFAULT '',
		started_at DATETIME NOT NULL,
		finished_at DATETIME NOT NULL,
		PRIMARY KEY (log_id),
		KEY started (started_at)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Міста й відділення Нової Пошти — власна синхронізація з API (таблиці модуля OpenCart не чіпаємо)
	`CREATE TABLE IF NOT EXISTS ${p}np_city (
		ref CHAR(36) NOT NULL,
		name VARCHAR(150) NOT NULL,
		area VARCHAR(100) NOT NULL DEFAULT '',
		type VARCHAR(60) NOT NULL DEFAULT '',
		synced_at DATETIME NOT NULL,
		PRIMARY KEY (ref),
		KEY name (name)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
	`CREATE TABLE IF NOT EXISTS ${p}np_warehouse (
		ref CHAR(36) NOT NULL,
		city_ref CHAR(36) NOT NULL,
		number INT NOT NULL DEFAULT 0,
		name VARCHAR(255) NOT NULL,
		type_ref CHAR(36) NOT NULL DEFAULT '',
		status VARCHAR(30) NOT NULL DEFAULT '',
		synced_at DATETIME NOT NULL,
		PRIMARY KEY (ref),
		KEY city_ref (city_ref)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Доставка замовлення з ідентифікаторами служби (у order лише назви) — потрібні для ЕН
	`CREATE TABLE IF NOT EXISTS ${p}order_delivery (
		order_id INT NOT NULL,
		carrier VARCHAR(20) NOT NULL,
		service VARCHAR(20) NOT NULL,
		city_ref VARCHAR(36) NOT NULL DEFAULT '',
		city_name VARCHAR(150) NOT NULL DEFAULT '',
		area VARCHAR(100) NOT NULL DEFAULT '',
		warehouse_ref VARCHAR(36) NOT NULL DEFAULT '',
		warehouse_name VARCHAR(255) NOT NULL DEFAULT '',
		address VARCHAR(255) NOT NULL DEFAULT '',
		postcode VARCHAR(10) NOT NULL DEFAULT '',
		PRIMARY KEY (order_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Створені електронні накладні
	`CREATE TABLE IF NOT EXISTS ${p}order_shipment (
		order_id INT NOT NULL,
		carrier VARCHAR(20) NOT NULL,
		number VARCHAR(40) NOT NULL,
		ref VARCHAR(64) NOT NULL,
		cost DECIMAL(10,2) NULL,
		created_at DATETIME NOT NULL,
		created_by VARCHAR(64) NOT NULL DEFAULT '',
		PRIMARY KEY (order_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Скільки товару списано зі складу замовленням — щоб при скасуванні повернути рівно це
	`CREATE TABLE IF NOT EXISTS ${p}order_stock (
		order_id INT NOT NULL,
		product_id INT NOT NULL,
		quantity INT NOT NULL,
		PRIMARY KEY (order_id, product_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Останній стан доставки ЕН зі служби (відстеження)
	`CREATE TABLE IF NOT EXISTS ${p}shipment_tracking (
		order_id INT NOT NULL,
		status_code VARCHAR(30) NOT NULL DEFAULT '',
		status_text VARCHAR(255) NOT NULL DEFAULT '',
		checked_at DATETIME NOT NULL,
		PRIMARY KEY (order_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Фото, завантажені імпортом за посиланням: повторний імпорт того ж прайсу не качає їх знову
	`CREATE TABLE IF NOT EXISTS ${p}image_source (
		url_hash CHAR(64) NOT NULL,
		url TEXT NOT NULL,
		path VARCHAR(255) NOT NULL,
		created_at DATETIME NOT NULL,
		PRIMARY KEY (url_hash)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Текстові сторінки сайту: «Контакти», «Оплата і доставка» та будь-які нові
	`CREATE TABLE IF NOT EXISTS ${p}page (
		page_id INT NOT NULL AUTO_INCREMENT,
		slug VARCHAR(100) NOT NULL,
		title VARCHAR(255) NOT NULL,
		content MEDIUMTEXT NOT NULL,
		meta_title VARCHAR(255) NOT NULL DEFAULT '',
		meta_description VARCHAR(500) NOT NULL DEFAULT '',
		status TINYINT(1) NOT NULL DEFAULT 1,
		show_in_menu TINYINT(1) NOT NULL DEFAULT 0,
		sort_order INT NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		PRIMARY KEY (page_id),
		UNIQUE KEY slug (slug)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Оплата замовлення: спосіб, статус, дані платежу з сервісу. reference — номер платежу в сервісі (для повторних спроб — новий)
	`CREATE TABLE IF NOT EXISTS ${p}order_payment (
		order_id INT NOT NULL,
		method VARCHAR(20) NOT NULL,
		status VARCHAR(20) NOT NULL,
		reference VARCHAR(64) NOT NULL DEFAULT '',
		invoice_id VARCHAR(100) NOT NULL DEFAULT '',
		token CHAR(32) NOT NULL,
		amount DECIMAL(15,2) NOT NULL,
		provider_status VARCHAR(40) NOT NULL DEFAULT '',
		details TEXT NULL,
		auto_receipt TINYINT(1) NOT NULL DEFAULT 0,
		attempts INT NOT NULL DEFAULT 0,
		paid_at DATETIME NULL,
		checked_at DATETIME NULL,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		PRIMARY KEY (order_id),
		KEY reference (reference),
		KEY invoice_id (invoice_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Фіскальні чеки Checkbox. receipt_id генеруємо самі (UUID) — повторний запит з тим самим id не створить другий чек
	`CREATE TABLE IF NOT EXISTS ${p}order_receipt (
		order_id INT NOT NULL,
		receipt_id CHAR(36) NOT NULL,
		status VARCHAR(20) NOT NULL,
		fiscal_code VARCHAR(64) NOT NULL DEFAULT '',
		tax_url VARCHAR(500) NOT NULL DEFAULT '',
		error VARCHAR(1000) NOT NULL DEFAULT '',
		created_by VARCHAR(64) NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		PRIMARY KEY (order_id),
		UNIQUE KEY receipt_id (receipt_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// SEO-поля товару, яких немає в OpenCart (alt головного фото)
	`CREATE TABLE IF NOT EXISTS ${p}product_seo (
		product_id INT NOT NULL,
		image_alt VARCHAR(255) NOT NULL DEFAULT '',
		PRIMARY KEY (product_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

let ready: { key: string; promise: Promise<void> } | null = null;

/** Створює таблиці один раз за запуск сервера (і заново — якщо змінилась база чи приставка) */
export const ensureSiteTables = (): Promise<void> => {
	const { databaseUrl, appPrefix } = requireConfig();
	const key = `${databaseUrl}|${appPrefix}`;
	if (ready?.key !== key) {
		const promise = (async () => {
			for (const sql of appTables(appPrefix)) await prisma.$executeRawUnsafe(sql);
		})().catch(error => {
			ready = null; // спробуємо ще раз при наступному запиті
			throw error;
		});
		ready = { key, promise };
	}
	return ready.promise;
};
