<?php

declare(strict_types=1);

require_once __DIR__ . '/config.php';

function json_response(mixed $data, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    exit;
}

function json_error(string $message, int $status = 400, mixed $details = null): void
{
    $body = ['error' => $message];
    if ($details !== null) {
        $body['details'] = $details;
    }
    json_response($body, $status);
}

function read_json_body(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    if (strlen($raw) > 1024 * 1024) {
        json_error('Слишком большой JSON-запрос', 413);
    }

    try {
        $data = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException $exception) {
        json_error('Некорректный JSON в теле запроса');
    }

    if (!is_array($data)) {
        json_error('Тело запроса должно содержать JSON-объект');
    }
    return $data;
}

function text_substr(string $value, int $maxLength): string
{
    if (function_exists('mb_substr')) {
        return mb_substr($value, 0, $maxLength, 'UTF-8');
    }
    $characters = preg_split('//u', $value, -1, PREG_SPLIT_NO_EMPTY);
    return is_array($characters) ? implode('', array_slice($characters, 0, $maxLength)) : substr($value, 0, $maxLength);
}

function normalized_string(mixed $value, int $maxLength = 5000): string
{
    if (!is_scalar($value)) {
        return '';
    }
    return text_substr(trim((string) $value), $maxLength);
}

function text_length(string $value): int
{
    if (function_exists('mb_strlen')) {
        return mb_strlen($value, 'UTF-8');
    }
    $count = preg_match_all('/./us', $value, $matches);
    return $count === false ? strlen($value) : $count;
}

function is_valid_cadastral_number(string $number): bool
{
    return preg_match('/^(\d{2}:\d{2}):\d{7}:\d{1,6}$/', $number) === 1;
}

function cadastral_district_prefix(string $number): string
{
    $parts = explode(':', $number);
    return $parts[0] . ':' . $parts[1];
}

/** Add working days, excluding Saturday and Sunday. */
function add_workdays(string $start, int $days): string
{
    if ($days < 1) {
        throw new InvalidArgumentException('Количество рабочих дней должно быть положительным');
    }

    $date = new DateTimeImmutable($start, new DateTimeZone('UTC'));
    $added = 0;
    while ($added < $days) {
        $date = $date->modify('+1 day');
        if ((int) $date->format('N') < 6) {
            $added++;
        }
    }
    return $date->format('Y-m-d');
}

function safe_original_filename(string $filename): string
{
    $filename = basename(str_replace('\\', '/', $filename));
    $clean = preg_replace('/[\x00-\x1F\x7F]/u', '', $filename);
    if ($clean === null) {
        $clean = preg_replace('/[\x00-\x1F\x7F]/', '', $filename);
    }
    $clean = trim((string) $clean);
    if ($clean === '' || $clean === '.' || $clean === '..') {
        $clean = 'document';
    }
    return text_substr($clean, 255);
}

/** Validate an uploaded file and return metadata plus its temporary path. */
function validate_uploaded_file(array $file): array
{
    $error = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
    if ($error === UPLOAD_ERR_NO_FILE) {
        json_error('Файл не был загружен');
    }
    if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
        json_error('Размер файла превышает 10 МБ', 413);
    }
    if ($error !== UPLOAD_ERR_OK || !isset($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
        json_error('Не удалось загрузить файл');
    }

    $size = filesize($file['tmp_name']);
    if ($size === false || $size < 1) {
        json_error('Пустые файлы не поддерживаются');
    }
    if ($size > app_config('max_file_size')) {
        json_error('Размер файла превышает 10 МБ', 413);
    }

    $original = safe_original_filename((string) ($file['name'] ?? 'document'));
    $extension = strtolower(pathinfo($original, PATHINFO_EXTENSION));
    if (!in_array($extension, app_config('allowed_extensions'), true)) {
        json_error('Разрешены только TXT, PDF, DOC, DOCX, PNG, JPG, JPEG и WEBP', 415);
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = (string) $finfo->file($file['tmp_name']);
    $allowedMimes = [
        'txt' => ['text/plain'],
        'pdf' => ['application/pdf'],
        'doc' => ['application/msword', 'application/x-ole-storage'],
        'docx' => [
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/zip',
        ],
        'png' => ['image/png'],
        'jpg' => ['image/jpeg'],
        'jpeg' => ['image/jpeg'],
        'webp' => ['image/webp'],
    ];
    if (!in_array($mime, $allowedMimes[$extension], true)) {
        json_error('Содержимое файла не соответствует его расширению', 415);
    }

    return [
        'original_filename' => $original,
        'stored_filename' => '',
        'mime_type' => $mime === 'application/zip' && $extension === 'docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : $mime,
        'file_size' => $size,
        'extension' => $extension,
        'tmp_name' => $file['tmp_name'],
    ];
}

/** Move a validated upload into the private storage directory. */
function move_validated_upload(array $upload): array
{
    $directory = app_config('upload_dir');
    if (!is_dir($directory) && !mkdir($directory, 0750, true) && !is_dir($directory)) {
        throw new RuntimeException('Не удалось создать каталог загрузок');
    }

    $stored = bin2hex(random_bytes(16)) . '.' . $upload['extension'];
    $destination = $directory . DIRECTORY_SEPARATOR . $stored;
    if (!move_uploaded_file($upload['tmp_name'], $destination)) {
        throw new RuntimeException('Не удалось сохранить загруженный файл');
    }
    chmod($destination, 0640);

    return [
        'original_filename' => $upload['original_filename'],
        'stored_filename' => $stored,
        'mime_type' => $upload['mime_type'],
        'file_size' => $upload['file_size'],
    ];
}

function uploaded_file_path(string $storedFilename): string
{
    $isGeneratedName = preg_match('/^[a-f0-9]{32}\.(txt|pdf|doc|docx|png|jpg|jpeg|webp)$/', $storedFilename) === 1;
    $isSeedName = in_array($storedFilename, ['mezh_plan_23_43_145.txt', 'shema_uchastka_145.png', 'scan_pravo_208.png'], true);
    if ($storedFilename !== basename($storedFilename) || (!$isGeneratedName && !$isSeedName)) {
        json_error('Некорректное служебное имя файла', 400);
    }

    $directory = realpath(app_config('upload_dir'));
    $path = realpath(app_config('upload_dir') . DIRECTORY_SEPARATOR . $storedFilename);
    if ($directory === false || $path === false || !str_starts_with($path, $directory . DIRECTORY_SEPARATOR) || !is_file($path)) {
        json_error('Файл не найден', 404);
    }
    return $path;
}

function delete_uploaded_file(string $storedFilename): void
{
    if ($storedFilename === '' || $storedFilename !== basename($storedFilename)) {
        return;
    }
    $path = app_config('upload_dir') . DIRECTORY_SEPARATOR . $storedFilename;
    if (is_file($path)) {
        unlink($path);
    }
}

function build_extract_text(array $request, string $extractNumber, string $issuedAt): string
{
    return "КАДАСТРОВАЯ ВЫПИСКА № {$extractNumber}\n"
        . "УЧЕБНЫЙ ОБРАЗЕЦ — НЕ ЯВЛЯЕТСЯ ОФИЦИАЛЬНЫМ ДОКУМЕНТОМ\n"
        . "Дата выпуска: {$issuedAt}\n"
        . "Заявка: {$request['request_number']}\n"
        . "Вид работ: {$request['operation_title']} ({$request['operation_code']})\n"
        . "Объект: {$request['object_type']}, КН {$request['cadastral_number']}\n"
        . "Адрес: {$request['address']}\n"
        . "Площадь: {$request['area_sqm']} кв. м\n"
        . "Заявитель: {$request['applicant_name']}\n"
        . "Специалист: {$request['specialist_name']}\n"
        . "Заключение: {$request['decision_comment']}\n";
}

/** Quote a CSV cell and neutralize spreadsheet formula injection. */
function csv_cell(mixed $value): string
{
    $text = (string) ($value ?? '');
    if (preg_match('/^\s*[=+\-@]/u', $text) === 1) {
        $text = "'" . $text;
    }
    return '"' . str_replace('"', '""', $text) . '"';
}

function content_disposition(string $type, string $filename): string
{
    $fallback = preg_replace('/[^A-Za-z0-9._-]/', '_', $filename);
    if ($fallback === null || $fallback === '') {
        $fallback = 'document.txt';
    }
    return $type . '; filename="' . $fallback . '"; filename*=UTF-8\'\'' . rawurlencode($filename);
}
