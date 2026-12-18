<?php

declare(strict_types=1);

/** Router for: php -S 0.0.0.0:8000 router.php */
$path = rawurldecode((string) (parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?? '/'));

if ($path === '/' || $path === '/index.php' || $path === '/index.html' || $path === '/static/index.html') {
    require __DIR__ . '/index.php';
    return true;
}

if ($path === '/login') {
    header('Location: /static/login.html', true, 302);
    return true;
}

if ($path === '/api' || str_starts_with($path, '/api/') || $path === '/api.php') {
    require __DIR__ . '/api.php';
    return true;
}

// Private files are available only through authorized API routes.
if (str_starts_with($path, '/uploads/') || str_starts_with($path, '/database/')
    || str_starts_with($path, '/sandbox/data/')) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Not found';
    return true;
}

$candidate = realpath(__DIR__ . $path);
$root = realpath(__DIR__);
if ($candidate !== false && $root !== false && str_starts_with($candidate, $root . DIRECTORY_SEPARATOR) && is_file($candidate)) {
    return false;
}

http_response_code(404);
header('Content-Type: text/plain; charset=utf-8');
echo 'Not found';
return true;
