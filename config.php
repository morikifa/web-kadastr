<?php

declare(strict_types=1);

/**
 * Central application configuration.
 * Database credentials can be supplied through environment variables.
 */
function app_config(?string $key = null): mixed
{
    static $config = null;

    if ($config === null) {
        $env = static function (string $name, string $default = ''): string {
            $value = getenv($name);
            return $value === false || $value === '' ? $default : $value;
        };

        $config = [
            'db' => [
                'host' => $env('DB_HOST', '127.0.0.1'),
                'port' => $env('DB_PORT', '3306'),
                'name' => $env('DB_NAME', 'cadastral_system'),
                'user' => $env('DB_USER', 'root'),
                'password' => $env('DB_PASS', ''),
                'charset' => 'utf8mb4',
            ],
            'upload_dir' => __DIR__ . DIRECTORY_SEPARATOR . 'uploads',
            'max_file_size' => 10 * 1024 * 1024,
            'session_lifetime' => 12 * 60 * 60,
            'pbkdf2_iterations' => 120000,
            'allowed_extensions' => ['txt', 'pdf', 'doc', 'docx', 'png', 'jpg', 'jpeg', 'webp'],
            'document_categories' => [
                'Межевой план',
                'Технический план',
                'Схема участка',
                'Правоустанавливающий документ',
                'Иной документ',
            ],
            'object_types' => ['Земельный участок', 'Здание', 'Помещение', 'Сооружение'],
            'request_statuses' => ['Новая', 'В работе', 'Приостановлена', 'Одобрена', 'Отклонена'],
        ];
    }

    if ($key === null) {
        return $config;
    }

    return $config[$key] ?? null;
}
