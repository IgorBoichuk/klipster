/**
 * Власні таблиці сайту в базі myparts. Таблиці OpenCart не змінюються —
 * поруч створюються нові з префіксом klip_, якщо їх ще немає.
 */
import prisma from '../../prisma/lib/prisma';

const TABLES = [
	// Які характеристики показувати в товарах категорії і за якими фільтрувати.
	// Якщо для категорії рядків немає — діють налаштування батьківської категорії
	`CREATE TABLE IF NOT EXISTS klip_category_attribute (
		category_id INT NOT NULL,
		attribute_id INT NOT NULL,
		show_in_product TINYINT(1) NOT NULL DEFAULT 1,
		is_filter TINYINT(1) NOT NULL DEFAULT 0,
		sort_order INT NOT NULL DEFAULT 0,
		PRIMARY KEY (category_id, attribute_id),
		KEY attribute_id (attribute_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Користувачі адмінки. Логін унікальний без урахування регістру (колація _ci)
	`CREATE TABLE IF NOT EXISTS klip_admin_user (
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
	`CREATE TABLE IF NOT EXISTS klip_admin_session (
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
	`CREATE TABLE IF NOT EXISTS klip_setting (
		name VARCHAR(64) NOT NULL,
		value MEDIUMTEXT NOT NULL,
		PRIMARY KEY (name)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Завантажені через адмінку файли (логотип тощо) — у базі, щоб сайт не залежав від диска сервера
	`CREATE TABLE IF NOT EXISTS klip_upload (
		upload_id INT NOT NULL AUTO_INCREMENT,
		name VARCHAR(150) NOT NULL,
		mime VARCHAR(100) NOT NULL,
		size INT NOT NULL,
		data MEDIUMBLOB NOT NULL,
		created_at DATETIME NOT NULL,
		PRIMARY KEY (upload_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Профілі імпорту/експорту: співставлення колонок, джерело (файл або посилання), налаштування
	`CREATE TABLE IF NOT EXISTS klip_import_profile (
		profile_id INT NOT NULL AUTO_INCREMENT,
		kind VARCHAR(10) NOT NULL,
		name VARCHAR(100) NOT NULL,
		settings MEDIUMTEXT NOT NULL,
		created_at DATETIME NOT NULL,
		updated_at DATETIME NOT NULL,
		PRIMARY KEY (profile_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Фото, завантажені імпортом за посиланням: повторний імпорт того ж прайсу не качає їх знову
	`CREATE TABLE IF NOT EXISTS klip_image_source (
		url_hash CHAR(64) NOT NULL,
		url TEXT NOT NULL,
		path VARCHAR(255) NOT NULL,
		created_at DATETIME NOT NULL,
		PRIMARY KEY (url_hash)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,

	// Текстові сторінки сайту: «Контакти», «Оплата і доставка» та будь-які нові
	`CREATE TABLE IF NOT EXISTS klip_page (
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

	// SEO-поля товару, яких немає в OpenCart (alt головного фото)
	`CREATE TABLE IF NOT EXISTS klip_product_seo (
		product_id INT NOT NULL,
		image_alt VARCHAR(255) NOT NULL DEFAULT '',
		PRIMARY KEY (product_id)
	) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

let ready: Promise<void> | null = null;

/** Створює таблиці один раз за запуск сервера */
export const ensureSiteTables = (): Promise<void> => {
	ready ??= (async () => {
		for (const sql of TABLES) await prisma.$executeRawUnsafe(sql);
	})().catch(error => {
		ready = null; // спробуємо ще раз при наступному запиті
		throw error;
	});
	return ready;
};
