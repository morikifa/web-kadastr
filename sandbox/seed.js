'use strict';

/** Demo data mirrors database/cadastral_mysql.sql. All people and documents are fictional. */
module.exports = function createSeed() {
  return {
    version: 1,
    users: [
      { user_id: 1, login: 'admin', password_hash: 'pbkdf2_sha256$120000$a1b2c3d4e5f60718293a4b5c6d7e8f90$bc716e6536d904bbd6a0b76342bf95a5c1284531a4c7dc9916903fec9cb22857', full_name: 'Александров Александр Александрович', phone: '+7-861-278-22-70', email: 'admin@imsit-kadastr.ru', snils: '100-000-001 01', role: 'admin', is_active: 1, created_at: '2026-12-01 09:00:00' },
      { user_id: 2, login: 'spec1', password_hash: 'pbkdf2_sha256$120000$b2c3d4e5f60718293a4b5c6d7e8f90a1$121d737af4f3cfa77c1300ac3216a9198396df7748b2cb563b0d1033dc4bc067', full_name: 'Михайлов Михаил Михайлович', phone: '+7-918-100-00-01', email: 'spec1@imsit-kadastr.ru', snils: '100-000-002 02', role: 'specialist', is_active: 1, created_at: '2026-12-01 09:05:00' },
      { user_id: 3, login: 'spec2', password_hash: 'pbkdf2_sha256$120000$c3d4e5f60718293a4b5c6d7e8f90a1b2$e935e0f936c8730ebdbf90b1c3f9d8a258354b248d202a69c52f93d7446c5989', full_name: 'Сергеев Сергей Сергеевич', phone: '+7-918-100-00-02', email: 'spec2@imsit-kadastr.ru', snils: '100-000-003 03', role: 'specialist', is_active: 1, created_at: '2026-12-01 09:10:00' },
      { user_id: 4, login: 'ivanov', password_hash: 'pbkdf2_sha256$120000$d4e5f60718293a4b5c6d7e8f90a1b2c3$aad8376ba06950077450292a16cfdc0a0195324b875cec4325821918e1228a67', full_name: 'Иванов Иван Иванович', phone: '+7-918-200-00-01', email: 'ivanov@mail.ru', snils: '112-233-445 95', role: 'applicant', is_active: 1, created_at: '2026-12-01 10:00:00' },
      { user_id: 5, login: 'petrov', password_hash: 'pbkdf2_sha256$120000$e5f60718293a4b5c6d7e8f90a1b2c3d4$46489cf4b07f248e66c506d89aceb67669f2319ecb0c7342d98c014fb19e1f08', full_name: 'Петров Петр Петрович', phone: '+7-918-200-00-02', email: 'petrov@mail.ru', snils: '223-344-556 96', role: 'applicant', is_active: 1, created_at: '2026-12-01 10:15:00' },
      { user_id: 6, login: 'sidorov', password_hash: 'pbkdf2_sha256$120000$f60718293a4b5c6d7e8f90a1b2c3d4e5$4b86509825df7ac4978a81484ebc8dce1a6d7c2859a7045da12870e0a23fecb8', full_name: 'Сидоров Сидор Сидорович', phone: '+7-918-200-00-03', email: 'sidorov@mail.ru', snils: '334-455-667 97', role: 'applicant', is_active: 1, created_at: '2026-12-01 10:30:00' },
    ],
    cadastral_districts: [
      { district_id: 1, district_code: '23:07', district_name: 'Динской кадастровый район', region_name: 'Краснодарский край' },
      { district_id: 2, district_code: '23:43', district_name: 'Краснодарский кадастровый район', region_name: 'Краснодарский край' },
      { district_id: 3, district_code: '23:47', district_name: 'Новороссийский кадастровый район', region_name: 'Краснодарский край' },
      { district_id: 4, district_code: '23:49', district_name: 'Сочинский кадастровый район', region_name: 'Краснодарский край' },
    ],
    operation_types: [
      { operation_type_id: 1, code: 'GKU-01', title: 'Постановка объекта на кадастровый учет', norm_days: 7, state_duty: 2000.00, description: 'Первичная регистрация объекта' },
      { operation_type_id: 2, code: 'GKU-02', title: 'Уточнение границ и площади земельного участка', norm_days: 7, state_duty: 1500.00, description: 'Уточнение координат границ' },
      { operation_type_id: 3, code: 'GKU-03', title: 'Учет изменений характеристик объекта', norm_days: 5, state_duty: 1000.00, description: 'Изменение площади или назначения' },
      { operation_type_id: 4, code: 'GKU-04', title: 'Раздел земельного участка', norm_days: 10, state_duty: 2500.00, description: 'Образование новых участков' },
      { operation_type_id: 5, code: 'GKU-05', title: 'Снятие объекта с кадастрового учета', norm_days: 5, state_duty: 0.00, description: 'Снятие по акту обследования' },
    ],
    property_objects: [
      { object_id: 1, cadastral_number: '23:43:0105012:145', district_id: 2, object_type: 'Земельный участок', address: 'г. Краснодар, ул. Красная, д. 118, уч. 4', area_sqm: 640.00, purpose: 'Индивидуальное жилищное строительство', cadastral_value: 4250000.00, owner_id: 4 },
      { object_id: 2, cadastral_number: '23:43:0109044:512', district_id: 2, object_type: 'Помещение', address: 'г. Краснодар, ул. Северная, д. 309, пом. 12', area_sqm: 58.40, purpose: 'Нежилое офисное помещение', cadastral_value: 5100000.00, owner_id: 4 },
      { object_id: 3, cadastral_number: '23:43:0208019:208', district_id: 2, object_type: 'Здание', address: 'г. Краснодар, ул. Ставропольская, д. 74', area_sqm: 142.50, purpose: 'Жилой дом', cadastral_value: 7800000.00, owner_id: 5 },
      { object_id: 4, cadastral_number: '23:07:0301004:89', district_id: 1, object_type: 'Земельный участок', address: 'ст. Динская, ул. Советская, д. 31', area_sqm: 1200.00, purpose: 'Личное подсобное хозяйство', cadastral_value: 2900000.00, owner_id: 5 },
      { object_id: 5, cadastral_number: '23:47:0112008:304', district_id: 3, object_type: 'Здание', address: 'г. Новороссийск, ул. Советов, д. 52', area_sqm: 96.00, purpose: 'Хозяйственная постройка', cadastral_value: 1950000.00, owner_id: 6 },
    ],
    cadastral_requests: [
      { request_id: 1, request_number: 'КАД-2026-0001', applicant_id: 4, specialist_id: 2, object_id: 1, operation_type_id: 2, status: 'Одобрена', description: 'Прошу выполнить уточнение границ и площади земельного участка в соответствии с прилагаемым межевым планом и схемой расположения характерных точек (МСК-23).', decision_comment: 'Границы участка проверены по координатам МСК-23, пересечений со смежными участками не выявлено. Изменения внесены в реестр.', due_date: '2026-12-11', created_at: '2026-12-02 10:15:00', updated_at: '2026-12-05 14:40:00' },
      { request_id: 2, request_number: 'КАД-2026-0002', applicant_id: 5, specialist_id: 2, object_id: 3, operation_type_id: 3, status: 'В работе', description: 'Прошу учесть изменения характеристик жилого здания после завершения реконструкции и перепланировки второго этажа.', decision_comment: null, due_date: '2026-12-14', created_at: '2026-12-05 11:30:00', updated_at: '2026-12-06 09:20:00' },
      { request_id: 3, request_number: 'КАД-2026-0003', applicant_id: 5, specialist_id: 3, object_id: 4, operation_type_id: 4, status: 'Приостановлена', description: 'Прошу провести раздел земельного участка площадью 1200 кв. м на два самостоятельных участка по 600 кв. м.', decision_comment: 'Требуется догрузить согласие смежного землепользователя и схему раздела.', due_date: '2026-12-21', created_at: '2026-12-07 15:05:00', updated_at: '2026-12-09 16:10:00' },
      { request_id: 4, request_number: 'КАД-2026-0004', applicant_id: 4, specialist_id: null, object_id: 2, operation_type_id: 1, status: 'Новая', description: 'Прошу поставить на государственный кадастровый учет нежилое офисное помещение в административном здании.', decision_comment: null, due_date: '2026-12-17', created_at: '2026-12-10 09:45:00', updated_at: '2026-12-10 09:45:00' },
      { request_id: 5, request_number: 'КАД-2026-0005', applicant_id: 6, specialist_id: 3, object_id: 5, operation_type_id: 5, status: 'Отклонена', description: 'Прошу снять здание с кадастрового учета в связи с планируемым сносом.', decision_comment: 'Отсутствует акт обследования, подтверждающий прекращение существования объекта.', due_date: '2026-12-10', created_at: '2026-12-03 13:20:00', updated_at: '2026-12-08 12:00:00' },
    ],
    request_documents: [
      { document_id: 1, request_id: 1, uploaded_by: 4, doc_category: 'Межевой план', original_filename: 'mezh_plan_23_43_145.txt', stored_filename: 'mezh_plan_23_43_145.txt', mime_type: 'text/plain', file_size: 888, uploaded_at: '2026-12-02 10:15:00' },
      { document_id: 2, request_id: 1, uploaded_by: 4, doc_category: 'Схема участка', original_filename: 'shema_uchastka_145.png', stored_filename: 'shema_uchastka_145.png', mime_type: 'image/png', file_size: 6469, uploaded_at: '2026-12-02 10:18:00' },
      { document_id: 3, request_id: 2, uploaded_by: 5, doc_category: 'Правоустанавливающий документ', original_filename: 'scan_pravo_208.png', stored_filename: 'scan_pravo_208.png', mime_type: 'image/png', file_size: 18112, uploaded_at: '2026-12-05 11:32:00' },
    ],
    status_history: [
      { history_id: 1, request_id: 1, changed_by: 4, old_status: '', new_status: 'Новая', comment: 'Заявка подана заявителем', changed_at: '2026-12-02 10:15:00' },
      { history_id: 2, request_id: 1, changed_by: 1, old_status: 'Новая', new_status: 'В работе', comment: 'Назначен специалист Михайлов М.М.', changed_at: '2026-12-03 09:00:00' },
      { history_id: 3, request_id: 1, changed_by: 2, old_status: 'В работе', new_status: 'Одобрена', comment: 'Границы участка проверены по координатам МСК-23, пересечений со смежными участками не выявлено. Изменения внесены в реестр.', changed_at: '2026-12-05 14:40:00' },
      { history_id: 4, request_id: 2, changed_by: 5, old_status: '', new_status: 'Новая', comment: 'Заявка подана заявителем', changed_at: '2026-12-05 11:30:00' },
      { history_id: 5, request_id: 2, changed_by: 2, old_status: 'Новая', new_status: 'В работе', comment: 'Принято в работу специалистом', changed_at: '2026-12-06 09:20:00' },
      { history_id: 6, request_id: 3, changed_by: 5, old_status: '', new_status: 'Новая', comment: 'Заявка подана заявителем', changed_at: '2026-12-07 15:05:00' },
      { history_id: 7, request_id: 3, changed_by: 3, old_status: 'Новая', new_status: 'Приостановлена', comment: 'Требуется догрузить согласие смежного землепользователя и схему раздела.', changed_at: '2026-12-09 16:10:00' },
      { history_id: 8, request_id: 4, changed_by: 4, old_status: '', new_status: 'Новая', comment: 'Заявка подана заявителем', changed_at: '2026-12-10 09:45:00' },
      { history_id: 9, request_id: 5, changed_by: 6, old_status: '', new_status: 'Новая', comment: 'Заявка подана заявителем', changed_at: '2026-12-03 13:20:00' },
      { history_id: 10, request_id: 5, changed_by: 3, old_status: 'Новая', new_status: 'Отклонена', comment: 'Отсутствует акт обследования, подтверждающий прекращение существования объекта.', changed_at: '2026-12-08 12:00:00' },
    ],
    cadastral_extracts: [
      {
        extract_id: 1,
        request_id: 1,
        extract_number: 'ВЫП-2026-0001',
        issued_by: 2,
        summary_text: 'КАДАСТРОВАЯ ВЫПИСКА № ВЫП-2026-0001\nУЧЕБНЫЙ ОБРАЗЕЦ — НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ\nДата выпуска: 2026-12-05 14:40:00\nЗаявка: КАД-2026-0001\nВид работ: Уточнение границ и площади земельного участка (GKU-02)\nОбъект: Земельный участок, КН 23:43:0105012:145\nАдрес: г. Краснодар, ул. Красная, д. 118, уч. 4\nПлощадь: 640.00 кв. м\nЗаявитель: Иванов Иван Иванович\nСпециалист: Михайлов Михаил Михайлович\nЗаключение: Границы участка проверены по координатам МСК-23, пересечений со смежными участками не выявлено. Изменения внесены в реестр.',
        issued_at: '2026-12-05 14:40:00',
      },
    ],
  };
};
