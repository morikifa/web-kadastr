<?php

declare(strict_types=1);

require_once __DIR__ . '/auth.php';

$user = current_user();
if ($user === null) {
    header('Location: /static/login.html', true, 302);
    exit;
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
readfile(__DIR__ . '/static/index.html');
