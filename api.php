<?php

declare(strict_types=1);

require_once __DIR__ . '/auth.php';

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');

/** Base request query shared by lists, details and exports. */
function request_select_sql(): string
{
    return 'SELECT r.*, op.code AS operation_code, op.title AS operation_title,
        o.cadastral_number, o.object_type, o.address, o.area_sqm, o.purpose,
        d.district_id, d.district_name,
        applicant.full_name AS applicant_name,
        specialist.full_name AS specialist_name,
        (SELECT COUNT(*) FROM request_documents docs WHERE docs.request_id = r.request_id) AS docs_count
        FROM cadastral_requests r
        JOIN operation_types op ON op.operation_type_id = r.operation_type_id
        JOIN property_objects o ON o.object_id = r.object_id
        JOIN cadastral_districts d ON d.district_id = o.district_id
        JOIN users applicant ON applicant.user_id = r.applicant_id
        LEFT JOIN users specialist ON specialist.user_id = r.specialist_id';
}

function can_access_request(array $user, array $request): bool
{
    return in_array($user['role'], ['specialist', 'admin'], true)
        || (int) $request['applicant_id'] === (int) $user['user_id'];
}

function request_list(array $user, array $filters = []): array
{
    $where = [];
    $params = [];

    if ($user['role'] === 'applicant') {
        $where[] = 'r.applicant_id = ?';
        $params[] = (int) $user['user_id'];
    }
    if (isset($filters['request_id'])) {
        $where[] = 'r.request_id = ?';
        $params[] = (int) $filters['request_id'];
    }

    $query = normalized_string($filters['q'] ?? '', 200);
    if ($query !== '') {
        $where[] = '(r.request_number LIKE ? OR o.cadastral_number LIKE ? OR o.address LIKE ?
            OR applicant.full_name LIKE ? OR op.title LIKE ? OR r.description LIKE ?)';
        $term = '%' . $query . '%';
        array_push($params, $term, $term, $term, $term, $term, $term);
    }

    $status = normalized_string($filters['status'] ?? '', 32);
    if ($status !== '') {
        if (!in_array($status, app_config('request_statuses'), true)) {
            json_error('Неизвестный статус заявки');
        }
        $where[] = 'r.status = ?';
        $params[] = $status;
    }

    if (isset($filters['district_id']) && $filters['district_id'] !== '') {
        $districtId = filter_var($filters['district_id'], FILTER_VALIDATE_INT);
        if ($districtId === false || $districtId < 1) {
            json_error('Некорректный кадастровый район');
        }
        $where[] = 'd.district_id = ?';
        $params[] = $districtId;
    }

    $sql = request_select_sql();
    if ($where !== []) {
        $sql .= ' WHERE ' . implode(' AND ', $where);
    }
    $sql .= ' ORDER BY r.created_at DESC, r.request_id DESC';
    return Database::all($sql, $params);
}

function find_request_or_fail(int $requestId, array $user, bool $forUpdate = false): array
{
    $sql = request_select_sql() . ' WHERE r.request_id = ?' . ($forUpdate ? ' FOR UPDATE' : '');
    $request = Database::one($sql, [$requestId]);
    if ($request === null) {
        json_error('Заявка не найдена', 404);
    }
    if (!can_access_request($user, $request)) {
        json_error('Нет доступа к этой заявке', 403);
    }
    return $request;
}

function request_detail(int $requestId, array $user): array
{
    $request = find_request_or_fail($requestId, $user);
    $documents = Database::all(
        'SELECT docs.*, u.full_name AS uploader_name
         FROM request_documents docs JOIN users u ON u.user_id = docs.uploaded_by
         WHERE docs.request_id = ? ORDER BY docs.document_id',
        [$requestId]
    );
    $history = Database::all(
        'SELECT h.*, u.full_name AS actor_name
         FROM status_history h JOIN users u ON u.user_id = h.changed_by
         WHERE h.request_id = ? ORDER BY h.changed_at, h.history_id',
        [$requestId]
    );
    $extract = Database::one('SELECT * FROM cadastral_extracts WHERE request_id = ?', [$requestId]);

    return [
        'request' => $request,
        'documents' => $documents,
        'history' => $history,
        'extract' => $extract,
    ];
}

function send_download(string $filename, string $contentType, string $content, string $disposition = 'attachment'): void
{
    http_response_code(200);
    header('Content-Type: ' . $contentType);
    header('Content-Length: ' . strlen($content));
    header('Content-Disposition: ' . content_disposition($disposition, $filename));
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo $content;
    exit;
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$path = rawurldecode((string) (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?? ''));
$route = str_starts_with($path, '/api.php') ? substr($path, 8) : substr($path, 4);
$route = '/' . trim($route, '/');

try {
    // Authentication routes.
    if ($route === '/auth/me' && $method === 'GET') {
        json_response(['user' => current_user()]);
    }
    if ($route === '/auth/login' && $method === 'POST') {
        $input = read_json_body();
        $login = normalized_string($input['login'] ?? '', 64);
        $password = is_string($input['password'] ?? null) ? $input['password'] : '';
        if ($login === '' || $password === '') {
            json_error('Введите логин и пароль');
        }
        json_response(['user' => auth_login($login, $password)]);
    }
    if ($route === '/auth/register' && $method === 'POST') {
        json_response(['user' => auth_register(read_json_body())], 201);
    }
    if ($route === '/auth/logout' && $method === 'POST') {
        logout_user();
        json_response(['ok' => true]);
    }

    // Shared reference data.
    if ($route === '/reference' && $method === 'GET') {
        $user = require_user();
        json_response([
            'districts' => Database::all('SELECT * FROM cadastral_districts ORDER BY district_id'),
            'operations' => Database::all('SELECT * FROM operation_types ORDER BY operation_type_id'),
            'specialists' => $user['role'] === 'admin'
                ? Database::all("SELECT user_id, full_name FROM users WHERE role = 'specialist' AND is_active = 1 ORDER BY full_name")
                : [],
        ]);
    }

    if ($route === '/reference/operations' && $method === 'POST') {
        require_role(['admin']);
        $input = read_json_body();
        $code = strtoupper(normalized_string($input['code'] ?? '', 32));
        $title = normalized_string($input['title'] ?? '', 200);
        $days = filter_var($input['norm_days'] ?? null, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 365]]);
        $duty = $input['state_duty'] ?? null;
        $description = normalized_string($input['description'] ?? '', 2000);
        if (preg_match('/^[A-Z0-9_-]{2,32}$/', $code) !== 1 || text_length($title) < 3 || $days === false
            || !is_numeric($duty) || (float) $duty < 0 || (float) $duty > 100000000) {
            json_error('Проверьте код, наименование, срок и размер пошлины');
        }
        Database::query(
            'INSERT INTO operation_types (code, title, norm_days, state_duty, description) VALUES (?, ?, ?, ?, ?)',
            [$code, $title, $days, number_format((float) $duty, 2, '.', ''), $description]
        );
        json_response(['ok' => true, 'operation_type_id' => (int) Database::pdo()->lastInsertId()], 201);
    }

    if ($route === '/reference/districts' && $method === 'POST') {
        require_role(['admin']);
        $input = read_json_body();
        $code = normalized_string($input['district_code'] ?? '', 16);
        $name = normalized_string($input['district_name'] ?? '', 160);
        $region = normalized_string($input['region_name'] ?? '', 160);
        if (preg_match('/^\d{2}:\d{2}$/', $code) !== 1 || text_length($name) < 3 || text_length($region) < 3) {
            json_error('Проверьте код, наименование района и субъект РФ');
        }
        Database::query(
            'INSERT INTO cadastral_districts (district_code, district_name, region_name) VALUES (?, ?, ?)',
            [$code, $name, $region]
        );
        json_response(['ok' => true, 'district_id' => (int) Database::pdo()->lastInsertId()], 201);
    }

    // Property objects.
    if ($route === '/objects' && $method === 'GET') {
        $user = require_user();
        $sql = 'SELECT o.*, d.district_code, d.district_name, d.region_name, u.full_name AS owner_name
            FROM property_objects o
            JOIN cadastral_districts d ON d.district_id = o.district_id
            JOIN users u ON u.user_id = o.owner_id';
        $params = [];
        if ($user['role'] === 'applicant') {
            $sql .= ' WHERE o.owner_id = ?';
            $params[] = (int) $user['user_id'];
        }
        $sql .= ' ORDER BY o.object_id DESC';
        json_response(['objects' => Database::all($sql, $params)]);
    }

    if ($route === '/objects' && $method === 'POST') {
        $user = require_role(['applicant']);
        $input = read_json_body();
        $number = normalized_string($input['cadastral_number'] ?? '', 40);
        $districtId = filter_var($input['district_id'] ?? null, FILTER_VALIDATE_INT);
        $type = normalized_string($input['object_type'] ?? '', 40);
        $area = $input['area_sqm'] ?? null;
        $address = normalized_string($input['address'] ?? '', 255);
        $purpose = normalized_string($input['purpose'] ?? '', 200);

        if (!is_valid_cadastral_number($number)) {
            json_error('Кадастровый номер имеет формат 23:43:0105012:145');
        }
        $district = $districtId === false ? null : Database::one('SELECT * FROM cadastral_districts WHERE district_id = ?', [$districtId]);
        if ($district === null || cadastral_district_prefix($number) !== $district['district_code']) {
            json_error('Первые две группы кадастрового номера должны совпадать с кодом района');
        }
        if (!in_array($type, app_config('object_types'), true) || !is_numeric($area) || (float) $area <= 0
            || (float) $area > 1000000000 || text_length($address) < 5) {
            json_error('Проверьте вид объекта, площадь и адрес');
        }

        Database::query(
            'INSERT INTO property_objects
                (cadastral_number, district_id, object_type, address, area_sqm, purpose, cadastral_value, owner_id)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
            [$number, $districtId, $type, $address, number_format((float) $area, 2, '.', ''), $purpose, (int) $user['user_id']]
        );
        json_response(['ok' => true, 'object_id' => (int) Database::pdo()->lastInsertId()], 201);
    }

    // Request registry and creation.
    if ($route === '/requests' && $method === 'GET') {
        $user = require_user();
        json_response(['requests' => request_list($user, $_GET)]);
    }

    if ($route === '/requests' && $method === 'POST') {
        $user = require_role(['applicant']);
        $objectId = filter_var($_POST['object_id'] ?? null, FILTER_VALIDATE_INT);
        $operationId = filter_var($_POST['operation_type_id'] ?? null, FILTER_VALIDATE_INT);
        $description = normalized_string($_POST['description'] ?? '', 5000);
        $category = normalized_string($_POST['doc_category'] ?? 'Иной документ', 64);
        $file = $_FILES['file'] ?? null;
        $hasFile = is_array($file) && (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE;

        $object = $objectId === false ? null : Database::one(
            'SELECT * FROM property_objects WHERE object_id = ? AND owner_id = ?',
            [$objectId, (int) $user['user_id']]
        );
        $operation = $operationId === false ? null : Database::one('SELECT * FROM operation_types WHERE operation_type_id = ?', [$operationId]);
        if ($object === null) {
            json_error('Объект не найден или принадлежит другому заявителю', 403);
        }
        if ($operation === null) {
            json_error('Вид кадастровых работ не найден', 404);
        }
        if (text_length($description) < 10) {
            json_error('Описание обращения должно содержать не менее 10 символов');
        }
        if (!in_array($category, app_config('document_categories'), true)) {
            json_error('Неизвестная категория документа');
        }

        $upload = $hasFile ? validate_uploaded_file($file) : null;
        $movedFilename = '';
        try {
            $requestId = Database::transaction(function (PDO $pdo) use (
                $user, $object, $operation, $description, $category, $upload, &$movedFilename
            ): int {
                $temporaryNumber = 'TMP-' . bin2hex(random_bytes(12));
                $dueDate = add_workdays(gmdate('Y-m-d'), (int) $operation['norm_days']);
                $statement = $pdo->prepare(
                    'INSERT INTO cadastral_requests
                        (request_number, applicant_id, specialist_id, object_id, operation_type_id, status, description, due_date)
                     VALUES (?, ?, NULL, ?, ?, \'Новая\', ?, ?)'
                );
                $statement->execute([
                    $temporaryNumber, (int) $user['user_id'], (int) $object['object_id'],
                    (int) $operation['operation_type_id'], $description, $dueDate,
                ]);
                $requestId = (int) $pdo->lastInsertId();
                $requestNumber = sprintf('КАД-%s-%04d', gmdate('Y'), $requestId);
                $pdo->prepare('UPDATE cadastral_requests SET request_number = ? WHERE request_id = ?')
                    ->execute([$requestNumber, $requestId]);
                $pdo->prepare(
                    'INSERT INTO status_history (request_id, changed_by, old_status, new_status, comment) VALUES (?, ?, \'\', \'Новая\', ?)'
                )->execute([$requestId, (int) $user['user_id'], 'Заявка подана заявителем']);

                if ($upload !== null) {
                    $stored = move_validated_upload($upload);
                    $movedFilename = $stored['stored_filename'];
                    $pdo->prepare(
                        'INSERT INTO request_documents
                            (request_id, uploaded_by, doc_category, original_filename, stored_filename, mime_type, file_size)
                         VALUES (?, ?, ?, ?, ?, ?, ?)'
                    )->execute([
                        $requestId, (int) $user['user_id'], $category, $stored['original_filename'],
                        $stored['stored_filename'], $stored['mime_type'], $stored['file_size'],
                    ]);
                }
                return $requestId;
            });
        } catch (Throwable $exception) {
            if ($movedFilename !== '') {
                delete_uploaded_file($movedFilename);
            }
            throw $exception;
        }
        json_response(['ok' => true, 'request_id' => $requestId], 201);
    }

    if (preg_match('#^/requests/(\d+)$#', $route, $matches) && $method === 'GET') {
        $user = require_user();
        json_response(request_detail((int) $matches[1], $user));
    }

    if (preg_match('#^/requests/(\d+)/decision$#', $route, $matches) && $method === 'POST') {
        $user = require_role(['specialist', 'admin']);
        $requestId = (int) $matches[1];
        $input = read_json_body();
        $status = normalized_string($input['status'] ?? '', 32);
        $comment = normalized_string($input['comment'] ?? '', 5000);
        if (!in_array($status, ['В работе', 'Приостановлена', 'Одобрена', 'Отклонена'], true)) {
            json_error('Недопустимый новый статус');
        }
        if (in_array($status, ['Одобрена', 'Отклонена'], true) && text_length($comment) < 3) {
            json_error('Для одобрения или отклонения необходимо указать заключение');
        }

        $result = Database::transaction(function (PDO $pdo) use ($user, $requestId, $status, $comment): array {
            $request = find_request_or_fail($requestId, $user, true);
            if ($user['role'] === 'specialist' && (int) $request['specialist_id'] !== (int) $user['user_id']) {
                json_error('Заявка назначена другому специалисту', 403);
            }
            if (in_array($request['status'], ['Одобрена', 'Отклонена'], true)) {
                json_error('Завершенную заявку изменить нельзя', 409);
            }
            if ($request['status'] === $status) {
                json_error('Этот статус уже установлен', 409);
            }

            $newComment = $comment !== '' ? $comment : $request['decision_comment'];
            $pdo->prepare('UPDATE cadastral_requests SET status = ?, decision_comment = ? WHERE request_id = ?')
                ->execute([$status, $newComment, $requestId]);
            $pdo->prepare(
                'INSERT INTO status_history (request_id, changed_by, old_status, new_status, comment) VALUES (?, ?, ?, ?, ?)'
            )->execute([$requestId, (int) $user['user_id'], $request['status'], $status, $comment]);

            $extractNumber = null;
            if ($status === 'Одобрена') {
                $existing = Database::one('SELECT * FROM cadastral_extracts WHERE request_id = ?', [$requestId]);
                if ($existing === null) {
                    $detail = request_detail($requestId, $user);
                    $detail['request']['status'] = $status;
                    $detail['request']['decision_comment'] = $newComment;
                    $extractNumber = sprintf('ВЫП-%s-%04d', gmdate('Y'), $requestId);
                    $issuedAt = gmdate('Y-m-d H:i:s');
                    if (empty($detail['request']['specialist_name'])) {
                        $detail['request']['specialist_name'] = 'Не назначен';
                    }
                    $summary = build_extract_text($detail['request'], $extractNumber, $issuedAt);
                    $pdo->prepare(
                        'INSERT INTO cadastral_extracts (request_id, extract_number, issued_by, summary_text, issued_at) VALUES (?, ?, ?, ?, ?)'
                    )->execute([$requestId, $extractNumber, (int) $user['user_id'], $summary, $issuedAt]);
                } else {
                    $extractNumber = $existing['extract_number'];
                }
            }
            return ['status' => $status, 'extract_number' => $extractNumber];
        });
        json_response(array_merge(['ok' => true], $result));
    }

    if (preg_match('#^/requests/(\d+)/assign$#', $route, $matches) && $method === 'POST') {
        $user = require_role(['admin']);
        $requestId = (int) $matches[1];
        $input = read_json_body();
        $specialistId = filter_var($input['specialist_id'] ?? null, FILTER_VALIDATE_INT);
        $comment = normalized_string($input['comment'] ?? '', 2000);
        if ($specialistId === false || $specialistId < 1) {
            json_error('Выберите специалиста');
        }

        Database::transaction(function (PDO $pdo) use ($requestId, $specialistId, $comment, $user): void {
            $request = find_request_or_fail($requestId, $user, true);
            $specialist = Database::one(
                "SELECT * FROM users WHERE user_id = ? AND role = 'specialist' AND is_active = 1",
                [$specialistId]
            );
            if ($specialist === null) {
                json_error('Активный специалист не найден', 404);
            }
            $pdo->prepare('UPDATE cadastral_requests SET specialist_id = ? WHERE request_id = ?')
                ->execute([$specialistId, $requestId]);
            $audit = 'Назначен специалист: ' . $specialist['full_name'];
            if ($comment !== '') {
                $audit .= '. ' . $comment;
            }
            $pdo->prepare(
                'INSERT INTO status_history (request_id, changed_by, old_status, new_status, comment) VALUES (?, ?, ?, ?, ?)'
            )->execute([$requestId, (int) $user['user_id'], $request['status'], $request['status'], $audit]);
        });
        json_response(['ok' => true]);
    }

    if (preg_match('#^/requests/(\d+)/extract$#', $route, $matches) && $method === 'GET') {
        $user = require_user();
        $requestId = (int) $matches[1];
        find_request_or_fail($requestId, $user);
        $extract = Database::one('SELECT * FROM cadastral_extracts WHERE request_id = ?', [$requestId]);
        if ($extract === null) {
            json_error('Выписка еще не сформирована', 404);
        }
        send_download($extract['extract_number'] . '.txt', 'text/plain; charset=utf-8', $extract['summary_text']);
    }

    // Private document preview and download.
    if (preg_match('#^/documents/(\d+)/(view|download)$#', $route, $matches) && $method === 'GET') {
        $user = require_user();
        $document = Database::one(
            'SELECT docs.*, r.applicant_id FROM request_documents docs
             JOIN cadastral_requests r ON r.request_id = docs.request_id WHERE docs.document_id = ?',
            [(int) $matches[1]]
        );
        if ($document === null) {
            json_error('Документ не найден', 404);
        }
        if (!can_access_request($user, $document)) {
            json_error('Нет доступа к этому документу', 403);
        }
        $filePath = uploaded_file_path($document['stored_filename']);
        $content = file_get_contents($filePath);
        if ($content === false) {
            json_error('Не удалось прочитать файл', 500);
        }
        $disposition = $matches[2] === 'view' ? 'inline' : 'attachment';
        if ($disposition === 'inline' && !str_starts_with($document['mime_type'], 'image/')
            && !str_starts_with($document['mime_type'], 'text/') && $document['mime_type'] !== 'application/pdf') {
            $disposition = 'attachment';
        }
        send_download($document['original_filename'], $document['mime_type'], $content, $disposition);
    }

    // Analytics.
    if ($route === '/analytics' && $method === 'GET') {
        require_role(['specialist', 'admin']);
        $counts = Database::one(
            'SELECT COUNT(*) AS total,
                COALESCE(SUM(status = \'Новая\'), 0) AS `new`,
                COALESCE(SUM(status = \'В работе\'), 0) AS in_progress,
                COALESCE(SUM(status = \'Одобрена\'), 0) AS approved,
                COALESCE(SUM(status IN (\'Отклонена\', \'Приостановлена\')), 0) AS other
             FROM cadastral_requests'
        );
        $byOperation = Database::all(
            'SELECT op.title AS label, COUNT(r.request_id) AS cnt
             FROM operation_types op LEFT JOIN cadastral_requests r ON r.operation_type_id = op.operation_type_id
             GROUP BY op.operation_type_id, op.title ORDER BY op.operation_type_id'
        );
        $byDistrict = Database::all(
            'SELECT d.district_name AS label, COUNT(r.request_id) AS cnt
             FROM cadastral_districts d
             LEFT JOIN property_objects o ON o.district_id = d.district_id
             LEFT JOIN cadastral_requests r ON r.object_id = o.object_id
             GROUP BY d.district_id, d.district_name ORDER BY d.district_id'
        );
        json_response(['kpi' => $counts, 'by_operation' => $byOperation, 'by_district' => $byDistrict]);
    }

    // User administration.
    if ($route === '/users' && $method === 'GET') {
        require_role(['admin']);
        json_response(['users' => Database::all(
            'SELECT user_id, login, full_name, phone, email, snils, role, is_active, created_at FROM users ORDER BY user_id'
        )]);
    }
    if ($route === '/users' && $method === 'POST') {
        require_role(['admin']);
        $input = read_json_body();
        $role = normalized_string($input['role'] ?? '', 20);
        json_response(['user' => create_user_record($input, $role)], 201);
    }
    if (preg_match('#^/users/(\d+)/toggle$#', $route, $matches) && $method === 'POST') {
        $user = require_role(['admin']);
        $targetId = (int) $matches[1];
        $target = Database::one('SELECT * FROM users WHERE user_id = ?', [$targetId]);
        if ($target === null) {
            json_error('Пользователь не найден', 404);
        }
        if ($targetId === (int) $user['user_id'] || $target['role'] === 'admin') {
            json_error('Учетная запись администратора защищена от блокировки', 403);
        }
        $newState = (int) $target['is_active'] === 1 ? 0 : 1;
        Database::query('UPDATE users SET is_active = ? WHERE user_id = ?', [$newState, $targetId]);
        json_response(['ok' => true, 'is_active' => $newState]);
    }

    // Administrator-only exports.
    if ($route === '/export/csv' && $method === 'GET') {
        $user = require_role(['admin']);
        $rows = request_list($user);
        $header = ['Номер заявки', 'Статус', 'Код работ', 'Вид работ', 'Кадастровый номер', 'Адрес', 'Район', 'Заявитель', 'Специалист', 'Плановый срок'];
        $lines = [implode(';', array_map('csv_cell', $header))];
        foreach ($rows as $row) {
            $lines[] = implode(';', array_map('csv_cell', [
                $row['request_number'], $row['status'], $row['operation_code'], $row['operation_title'],
                $row['cadastral_number'], $row['address'], $row['district_name'], $row['applicant_name'],
                $row['specialist_name'] ?? '', $row['due_date'],
            ]));
        }
        send_download('cadastral_report.csv', 'text/csv; charset=utf-8', "\xEF\xBB\xBF" . implode("\r\n", $lines) . "\r\n");
    }

    if ($route === '/export/json' && $method === 'GET') {
        $user = require_role(['admin']);
        $rows = request_list($user);
        header('Content-Disposition: ' . content_disposition('attachment', 'cadastral_registry.json'));
        json_response([
            'generated_at' => gmdate('c'),
            'total' => count($rows),
            'requests' => $rows,
        ]);
    }

    json_error('Маршрут не найден', 404);
} catch (PDOException $exception) {
    error_log($exception->getMessage());
    if ($exception->getCode() === '23000') {
        json_error('Такая запись уже существует или нарушена целостность данных', 409);
    }
    json_error('Ошибка базы данных', 500);
} catch (Throwable $exception) {
    error_log($exception->getMessage());
    json_error('Внутренняя ошибка сервера', 500);
}
