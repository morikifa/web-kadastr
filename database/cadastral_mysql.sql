-- Информационная система обработки кадастровых заявок (ИСОКЗ)
-- СУБД: MySQL 8.0 / MariaDB (движок InnoDB, кодировка utf8mb4_unicode_ci)
-- Импорт через phpMyAdmin

CREATE DATABASE IF NOT EXISTS `cadastral_system`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `cadastral_system`;

SET NAMES utf8mb4;
SET time_zone = '+00:00';

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS `cadastral_extracts`;
DROP TABLE IF EXISTS `status_history`;
DROP TABLE IF EXISTS `request_documents`;
DROP TABLE IF EXISTS `cadastral_requests`;
DROP TABLE IF EXISTS `property_objects`;
DROP TABLE IF EXISTS `operation_types`;
DROP TABLE IF EXISTS `cadastral_districts`;
DROP TABLE IF EXISTS `users`;
SET FOREIGN_KEY_CHECKS = 1;

-- 1. Пользователи (users)
CREATE TABLE `users` (
  `user_id` INT NOT NULL AUTO_INCREMENT,
  `login` VARCHAR(64) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `full_name` VARCHAR(200) NOT NULL,
  `phone` VARCHAR(32) NOT NULL DEFAULT '',
  `email` VARCHAR(120) NOT NULL DEFAULT '',
  `snils` VARCHAR(20) NOT NULL DEFAULT '',
  `role` VARCHAR(20) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `uq_users_login` (`login`),
  CONSTRAINT `chk_users_role` CHECK (`role` IN ('applicant', 'specialist', 'admin')),
  CONSTRAINT `chk_users_active` CHECK (`is_active` IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Кадастровые районы (cadastral_districts)
CREATE TABLE `cadastral_districts` (
  `district_id` INT NOT NULL AUTO_INCREMENT,
  `district_code` VARCHAR(16) NOT NULL,
  `district_name` VARCHAR(160) NOT NULL,
  `region_name` VARCHAR(160) NOT NULL DEFAULT 'Краснодарский край',
  PRIMARY KEY (`district_id`),
  UNIQUE KEY `uq_districts_code` (`district_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Виды кадастровых работ (operation_types)
CREATE TABLE `operation_types` (
  `operation_type_id` INT NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(32) NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `norm_days` INT NOT NULL,
  `state_duty` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `description` TEXT NULL,
  PRIMARY KEY (`operation_type_id`),
  UNIQUE KEY `uq_operation_code` (`code`),
  CONSTRAINT `chk_op_norm_days` CHECK (`norm_days` > 0),
  CONSTRAINT `chk_op_state_duty` CHECK (`state_duty` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Объекты недвижимости (property_objects)
CREATE TABLE `property_objects` (
  `object_id` INT NOT NULL AUTO_INCREMENT,
  `cadastral_number` VARCHAR(40) NOT NULL,
  `district_id` INT NOT NULL,
  `object_type` VARCHAR(40) NOT NULL,
  `address` VARCHAR(255) NOT NULL,
  `area_sqm` DECIMAL(12,2) NOT NULL,
  `purpose` VARCHAR(200) NOT NULL DEFAULT '',
  `cadastral_value` DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  `owner_id` INT NOT NULL,
  PRIMARY KEY (`object_id`),
  UNIQUE KEY `uq_objects_cadastral` (`cadastral_number`),
  KEY `idx_objects_district` (`district_id`),
  KEY `idx_objects_owner` (`owner_id`),
  CONSTRAINT `fk_objects_district` FOREIGN KEY (`district_id`) REFERENCES `cadastral_districts` (`district_id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_objects_owner` FOREIGN KEY (`owner_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_objects_type` CHECK (`object_type` IN ('Земельный участок', 'Здание', 'Помещение', 'Сооружение')),
  CONSTRAINT `chk_objects_area` CHECK (`area_sqm` > 0),
  CONSTRAINT `chk_objects_value` CHECK (`cadastral_value` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Кадастровые заявки (cadastral_requests)
CREATE TABLE `cadastral_requests` (
  `request_id` INT NOT NULL AUTO_INCREMENT,
  `request_number` VARCHAR(32) NOT NULL,
  `applicant_id` INT NOT NULL,
  `specialist_id` INT NULL,
  `object_id` INT NOT NULL,
  `operation_type_id` INT NOT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'Новая',
  `description` TEXT NOT NULL,
  `decision_comment` TEXT NULL,
  `due_date` DATE NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`request_id`),
  UNIQUE KEY `uq_requests_number` (`request_number`),
  KEY `idx_requests_applicant` (`applicant_id`),
  KEY `idx_requests_specialist` (`specialist_id`),
  KEY `idx_requests_status` (`status`),
  CONSTRAINT `fk_requests_applicant` FOREIGN KEY (`applicant_id`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_requests_specialist` FOREIGN KEY (`specialist_id`) REFERENCES `users` (`user_id`) ON DELETE SET NULL,
  CONSTRAINT `fk_requests_object` FOREIGN KEY (`object_id`) REFERENCES `property_objects` (`object_id`) ON DELETE RESTRICT,
  CONSTRAINT `fk_requests_operation` FOREIGN KEY (`operation_type_id`) REFERENCES `operation_types` (`operation_type_id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_requests_status` CHECK (`status` IN ('Новая', 'В работе', 'Приостановлена', 'Одобрена', 'Отклонена'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Документы заявок (request_documents)
CREATE TABLE `request_documents` (
  `document_id` INT NOT NULL AUTO_INCREMENT,
  `request_id` INT NOT NULL,
  `uploaded_by` INT NOT NULL,
  `doc_category` VARCHAR(64) NOT NULL,
  `original_filename` VARCHAR(255) NOT NULL,
  `stored_filename` VARCHAR(255) NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `file_size` INT NOT NULL,
  `uploaded_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`document_id`),
  UNIQUE KEY `uq_docs_stored` (`stored_filename`),
  KEY `idx_docs_request` (`request_id`),
  CONSTRAINT `fk_docs_request` FOREIGN KEY (`request_id`) REFERENCES `cadastral_requests` (`request_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_docs_uploader` FOREIGN KEY (`uploaded_by`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT,
  CONSTRAINT `chk_docs_category` CHECK (`doc_category` IN ('Межевой план', 'Технический план', 'Схема участка', 'Правоустанавливающий документ', 'Иной документ')),
  CONSTRAINT `chk_docs_size` CHECK (`file_size` >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. История статусов (status_history)
CREATE TABLE `status_history` (
  `history_id` INT NOT NULL AUTO_INCREMENT,
  `request_id` INT NOT NULL,
  `changed_by` INT NOT NULL,
  `old_status` VARCHAR(32) NOT NULL DEFAULT '',
  `new_status` VARCHAR(32) NOT NULL,
  `comment` TEXT NULL,
  `changed_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`history_id`),
  KEY `idx_history_request` (`request_id`),
  CONSTRAINT `fk_history_request` FOREIGN KEY (`request_id`) REFERENCES `cadastral_requests` (`request_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_history_user` FOREIGN KEY (`changed_by`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Кадастровые выписки (cadastral_extracts)
CREATE TABLE `cadastral_extracts` (
  `extract_id` INT NOT NULL AUTO_INCREMENT,
  `request_id` INT NOT NULL,
  `extract_number` VARCHAR(32) NOT NULL,
  `issued_by` INT NOT NULL,
  `summary_text` TEXT NOT NULL,
  `issued_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`extract_id`),
  UNIQUE KEY `uq_extracts_request` (`request_id`),
  UNIQUE KEY `uq_extracts_number` (`extract_number`),
  CONSTRAINT `fk_extracts_request` FOREIGN KEY (`request_id`) REFERENCES `cadastral_requests` (`request_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_extracts_issuer` FOREIGN KEY (`issued_by`) REFERENCES `users` (`user_id`) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ==========================================================
-- ТЕСТОВЫЕ ДАННЫЕ (соответствуют скриншотам отчета)
-- ==========================================================
INSERT INTO `users` (`user_id`, `login`, `password_hash`, `full_name`, `phone`, `email`, `snils`, `role`, `is_active`, `created_at`) VALUES
(1, 'admin',   'pbkdf2_sha256$120000$a1b2c3d4e5f60718293a4b5c6d7e8f90$bc716e6536d904bbd6a0b76342bf95a5c1284531a4c7dc9916903fec9cb22857',   'Александров Александр Александрович', '+7-861-278-22-70', 'admin@imsit-kadastr.ru', '100-000-001 01', 'admin',      1, '2026-12-01 09:00:00'),
(2, 'spec1',   'pbkdf2_sha256$120000$b2c3d4e5f60718293a4b5c6d7e8f90a1$121d737af4f3cfa77c1300ac3216a9198396df7748b2cb563b0d1033dc4bc067',   'Михайлов Михаил Михайлович',          '+7-918-100-00-01', 'spec1@imsit-kadastr.ru', '100-000-002 02', 'specialist', 1, '2026-12-01 09:05:00'),
(3, 'spec2',   'pbkdf2_sha256$120000$c3d4e5f60718293a4b5c6d7e8f90a1b2$e935e0f936c8730ebdbf90b1c3f9d8a258354b248d202a69c52f93d7446c5989',   'Сергеев Сергей Сергеевич',            '+7-918-100-00-02', 'spec2@imsit-kadastr.ru', '100-000-003 03', 'specialist', 1, '2026-12-01 09:10:00'),
(4, 'ivanov',  'pbkdf2_sha256$120000$d4e5f60718293a4b5c6d7e8f90a1b2c3$aad8376ba06950077450292a16cfdc0a0195324b875cec4325821918e1228a67',  'Иванов Иван Иванович',                '+7-918-200-00-01', 'ivanov@mail.ru',         '112-233-445 95', 'applicant',  1, '2026-12-01 10:00:00'),
(5, 'petrov',  'pbkdf2_sha256$120000$e5f60718293a4b5c6d7e8f90a1b2c3d4$46489cf4b07f248e66c506d89aceb67669f2319ecb0c7342d98c014fb19e1f08',  'Петров Петр Петрович',                '+7-918-200-00-02', 'petrov@mail.ru',         '223-344-556 96', 'applicant',  1, '2026-12-01 10:15:00'),
(6, 'sidorov', 'pbkdf2_sha256$120000$f60718293a4b5c6d7e8f90a1b2c3d4e5$4b86509825df7ac4978a81484ebc8dce1a6d7c2859a7045da12870e0a23fecb8', 'Сидоров Сидор Сидорович',             '+7-918-200-00-03', 'sidorov@mail.ru',        '334-455-667 97', 'applicant',  1, '2026-12-01 10:30:00');

INSERT INTO `cadastral_districts` (`district_id`, `district_code`, `district_name`, `region_name`) VALUES
(1, '23:07', 'Динской кадастровый район',        'Краснодарский край'),
(2, '23:43', 'Краснодарский кадастровый район',  'Краснодарский край'),
(3, '23:47', 'Новороссийский кадастровый район', 'Краснодарский край'),
(4, '23:49', 'Сочинский кадастровый район',      'Краснодарский край');

INSERT INTO `operation_types` (`operation_type_id`, `code`, `title`, `norm_days`, `state_duty`, `description`) VALUES
(1, 'GKU-01', 'Постановка объекта на кадастровый учет',        7,  2000.00, 'Первичная регистрация объекта'),
(2, 'GKU-02', 'Уточнение границ и площади земельного участка', 7,  1500.00, 'Уточнение координат границ'),
(3, 'GKU-03', 'Учет изменений характеристик объекта',          5,  1000.00, 'Изменение площади или назначения'),
(4, 'GKU-04', 'Раздел земельного участка',                     10, 2500.00, 'Образование новых участков'),
(5, 'GKU-05', 'Снятие объекта с кадастрового учета',           5,  0.00,    'Снятие по акту обследования');

INSERT INTO `property_objects` (`object_id`, `cadastral_number`, `district_id`, `object_type`, `address`, `area_sqm`, `purpose`, `cadastral_value`, `owner_id`) VALUES
(1, '23:43:0105012:145', 2, 'Земельный участок', 'г. Краснодар, ул. Красная, д. 118, уч. 4', 640.00, 'Индивидуальное жилищное строительство', 4250000.00, 4),
(2, '23:43:0109044:512', 2, 'Помещение',         'г. Краснодар, ул. Северная, д. 309, пом. 12', 58.40, 'Нежилое офисное помещение', 5100000.00, 4),
(3, '23:43:0208019:208', 2, 'Здание',            'г. Краснодар, ул. Ставропольская, д. 74', 142.50, 'Жилой дом', 7800000.00, 5),
(4, '23:07:0301004:89',  1, 'Земельный участок', 'ст. Динская, ул. Советская, д. 31', 1200.00, 'Личное подсобное хозяйство', 2900000.00, 5),
(5, '23:47:0112008:304', 3, 'Здание',            'г. Новороссийск, ул. Советов, д. 52', 96.00, 'Хозяйственная постройка', 1950000.00, 6);

INSERT INTO `cadastral_requests` (`request_id`, `request_number`, `applicant_id`, `specialist_id`, `object_id`, `operation_type_id`, `status`, `description`, `decision_comment`, `due_date`, `created_at`, `updated_at`) VALUES
(1, 'КАД-2026-0001', 4, 2, 1, 2, 'Одобрена',      'Прошу выполнить уточнение границ и площади земельного участка в соответствии с прилагаемым межевым планом и схемой расположения характерных точек (МСК-23).', 'Границы участка проверены по координатам МСК-23, пересечений со смежными участками не выявлено. Изменения внесены в реестр.', '2026-12-11', '2026-12-02 10:15:00', '2026-12-05 14:40:00'),
(2, 'КАД-2026-0002', 5, 2, 3, 3, 'В работе',      'Прошу учесть изменения характеристик жилого здания после завершения реконструкции и перепланировки второго этажа.', NULL, '2026-12-14', '2026-12-05 11:30:00', '2026-12-06 09:20:00'),
(3, 'КАД-2026-0003', 5, 3, 4, 4, 'Приостановлена','Прошу провести раздел земельного участка площадью 1200 кв. м на два самостоятельных участка по 600 кв. м.', 'Требуется догрузить согласие смежного землепользователя и схему раздела.', '2026-12-21', '2026-12-07 15:05:00', '2026-12-09 16:10:00'),
(4, 'КАД-2026-0004', 4, NULL, 2, 1, 'Новая',      'Прошу поставить на государственный кадастровый учет нежилое офисное помещение в административном здании.', NULL, '2026-12-17', '2026-12-10 09:45:00', '2026-12-10 09:45:00'),
(5, 'КАД-2026-0005', 6, 3, 5, 5, 'Отклонена',     'Прошу снять здание с кадастрового учета в связи с планируемым сносом.', 'Отсутствует акт обследования, подтверждающий прекращение существования объекта.', '2026-12-10', '2026-12-03 13:20:00', '2026-12-08 12:00:00');

INSERT INTO `request_documents` (`document_id`, `request_id`, `uploaded_by`, `doc_category`, `original_filename`, `stored_filename`, `mime_type`, `file_size`, `uploaded_at`) VALUES
(1, 1, 4, 'Межевой план',                  'mezh_plan_23_43_145.txt', 'mezh_plan_23_43_145.txt', 'text/plain', 888, '2026-12-02 10:15:00'),
(2, 1, 4, 'Схема участка',                 'shema_uchastka_145.png',  'shema_uchastka_145.png',  'image/png',  6469, '2026-12-02 10:18:00'),
(3, 2, 5, 'Правоустанавливающий документ', 'scan_pravo_208.png',      'scan_pravo_208.png',      'image/png',  18112,  '2026-12-05 11:32:00');

INSERT INTO `status_history` (`history_id`, `request_id`, `changed_by`, `old_status`, `new_status`, `comment`, `changed_at`) VALUES
(1, 1, 4, '',         'Новая',          'Заявка подана заявителем', '2026-12-02 10:15:00'),
(2, 1, 1, 'Новая',    'В работе',       'Назначен специалист Михайлов М.М.', '2026-12-03 09:00:00'),
(3, 1, 2, 'В работе', 'Одобрена',       'Границы участка проверены по координатам МСК-23, пересечений со смежными участками не выявлено. Изменения внесены в реестр.', '2026-12-05 14:40:00'),
(4, 2, 5, '',         'Новая',          'Заявка подана заявителем', '2026-12-05 11:30:00'),
(5, 2, 2, 'Новая',    'В работе',       'Принято в работу специалистом', '2026-12-06 09:20:00'),
(6, 3, 5, '',         'Новая',          'Заявка подана заявителем', '2026-12-07 15:05:00'),
(7, 3, 3, 'Новая',    'Приостановлена', 'Требуется догрузить согласие смежного землепользователя и схему раздела.', '2026-12-09 16:10:00'),
(8, 4, 4, '',         'Новая',          'Заявка подана заявителем', '2026-12-10 09:45:00'),
(9, 5, 6, '',         'Новая',          'Заявка подана заявителем', '2026-12-03 13:20:00'),
(10,5, 3, 'Новая',    'Отклонена',      'Отсутствует акт обследования, подтверждающий прекращение существования объекта.', '2026-12-08 12:00:00');

INSERT INTO `cadastral_extracts` (`extract_id`, `request_id`, `extract_number`, `issued_by`, `summary_text`, `issued_at`) VALUES
(1, 1, 'ВЫП-2026-0001', 2, 'КАДАСТРОВАЯ ВЫПИСКА № ВЫП-2026-0001
УЧЕБНЫЙ ОБРАЗЕЦ — НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ
Дата выпуска: 2026-12-05 14:40:00
Заявка: КАД-2026-0001
Вид работ: Уточнение границ и площади земельного участка (GKU-02)
Объект: Земельный участок, КН 23:43:0105012:145
Адрес: г. Краснодар, ул. Красная, д. 118, уч. 4
Площадь: 640.00 кв. м
Заявитель: Иванов Иван Иванович
Специалист: Михайлов Михаил Михайлович
Заключение: Границы участка проверены по координатам МСК-23, пересечений со смежными участками не выявлено. Изменения внесены в реестр.', '2026-12-05 14:40:00');
