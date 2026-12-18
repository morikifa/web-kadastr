<?php

declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/logic.php';

function start_app_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }

    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    ini_set('session.gc_maxlifetime', (string) app_config('session_lifetime'));
    session_name('kadastr_session');
    session_set_cookie_params([
        'lifetime' => app_config('session_lifetime'),
        'path' => '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

function hash_password(string $password): string
{
    $iterations = app_config('pbkdf2_iterations');
    $salt = bin2hex(random_bytes(16));
    $hash = hash_pbkdf2('sha256', $password, $salt, $iterations);
    return sprintf('pbkdf2_sha256$%d$%s$%s', $iterations, $salt, $hash);
}

function verify_password(string $password, string $encoded): bool
{
    $parts = explode('$', $encoded);
    if (count($parts) !== 4 || $parts[0] !== 'pbkdf2_sha256' || !ctype_digit($parts[1])) {
        return false;
    }
    $iterations = (int) $parts[1];
    if ($iterations < 1 || $iterations > 10000000 || !ctype_xdigit($parts[2]) || !ctype_xdigit($parts[3])) {
        return false;
    }
    $actual = hash_pbkdf2('sha256', $password, $parts[2], $iterations);
    return hash_equals(strtolower($parts[3]), strtolower($actual));
}

function public_user(array $user): array
{
    unset($user['password_hash']);
    $user['user_id'] = (int) $user['user_id'];
    $user['is_active'] = (int) $user['is_active'];
    return $user;
}

function establish_user_session(int $userId): void
{
    start_app_session();
    session_regenerate_id(true);
    $_SESSION['user_id'] = $userId;
    $_SESSION['expires_at'] = time() + app_config('session_lifetime');
}

function current_user(): ?array
{
    start_app_session();
    if (empty($_SESSION['user_id'])) {
        return null;
    }
    if (empty($_SESSION['expires_at']) || (int) $_SESSION['expires_at'] < time()) {
        logout_user();
        return null;
    }

    $user = Database::one('SELECT * FROM users WHERE user_id = ?', [(int) $_SESSION['user_id']]);
    if ($user === null || (int) $user['is_active'] !== 1) {
        logout_user();
        return null;
    }
    return public_user($user);
}

function require_user(): array
{
    $user = current_user();
    if ($user === null) {
        json_error('Требуется авторизация', 401);
    }
    return $user;
}

function require_role(array $roles): array
{
    $user = require_user();
    if (!in_array($user['role'], $roles, true)) {
        json_error('Недостаточно прав для выполнения операции', 403);
    }
    return $user;
}

function logout_user(): void
{
    start_app_session();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $params['path'],
            'domain' => $params['domain'],
            'secure' => $params['secure'],
            'httponly' => $params['httponly'],
            'samesite' => $params['samesite'] ?? 'Lax',
        ]);
    }
    session_destroy();
}

function validate_user_input(array $input, bool $registration): array
{
    $user = [
        'full_name' => normalized_string($input['full_name'] ?? '', 200),
        'login' => normalized_string($input['login'] ?? '', 64),
        'password' => is_string($input['password'] ?? null) ? $input['password'] : '',
        'phone' => normalized_string($input['phone'] ?? '', 32),
        'email' => normalized_string($input['email'] ?? '', 120),
    ];

    if (text_length($user['full_name']) < 5) {
        json_error('Укажите ФИО полностью');
    }
    if (preg_match('/^[A-Za-z0-9_.-]{3,64}$/', $user['login']) !== 1) {
        json_error('Логин должен содержать 3–64 латинских символа, цифры, точку, дефис или подчеркивание');
    }
    if (strlen($user['password']) < 6 || strlen($user['password']) > 128) {
        json_error('Пароль должен содержать от 6 до 128 символов');
    }
    if ($registration && text_length($user['phone']) < 6) {
        json_error('Укажите контактный телефон');
    }
    if ($registration && filter_var($user['email'], FILTER_VALIDATE_EMAIL) === false) {
        json_error('Укажите корректный адрес электронной почты');
    }
    if ($user['email'] !== '' && filter_var($user['email'], FILTER_VALIDATE_EMAIL) === false) {
        json_error('Укажите корректный адрес электронной почты');
    }

    return $user;
}

function create_user_record(array $input, string $role, bool $registration = false): array
{
    if (!in_array($role, ['applicant', 'specialist'], true)) {
        json_error('Через сайт можно создавать только заявителей и специалистов', 403);
    }
    $data = validate_user_input($input, $registration);

    try {
        Database::query(
            'INSERT INTO users (login, password_hash, full_name, phone, email, role, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)',
            [$data['login'], hash_password($data['password']), $data['full_name'], $data['phone'], $data['email'], $role]
        );
    } catch (PDOException $exception) {
        if ($exception->getCode() === '23000') {
            json_error('Пользователь с таким логином уже существует', 409);
        }
        throw $exception;
    }

    $user = Database::one('SELECT * FROM users WHERE user_id = ?', [(int) Database::pdo()->lastInsertId()]);
    return public_user($user);
}

function auth_login(string $login, string $password): array
{
    $user = Database::one('SELECT * FROM users WHERE login = ?', [normalized_string($login, 64)]);
    if ($user === null || !verify_password($password, $user['password_hash'])) {
        json_error('Неверный логин или пароль', 401);
    }
    if ((int) $user['is_active'] !== 1) {
        json_error('Учетная запись заблокирована', 403);
    }
    establish_user_session((int) $user['user_id']);
    return public_user($user);
}

function auth_register(array $input): array
{
    $user = create_user_record($input, 'applicant', true);
    establish_user_session($user['user_id']);
    return $user;
}
