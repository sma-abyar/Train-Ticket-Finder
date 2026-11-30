<?php

// env file loader
function loadEnv($filePath)
{
    if (!file_exists($filePath)) {
        throw new Exception("فایل .env یافت نشد: $filePath");
    }

    $lines = file($filePath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);

    foreach ($lines as $line) {
        // Ignore comments or invalid lines
        if (strpos(trim($line), '#') === 0 || strpos($line, '=') === false) {
            continue;
        }

        list($key, $value) = explode('=', $line, 2);
        $key = trim($key);
        $value = trim($value);

        // Handle quoted values
        if (str_starts_with($value, '"') && str_ends_with($value, '"')) {
            $value = substr($value, 1, -1);
        } elseif (str_starts_with($value, "'") && str_ends_with($value, "'")) {
            $value = substr($value, 1, -1);
        }

        // Handle JSON values
        if ((str_starts_with($value, '{') && str_ends_with($value, '}')) || (str_starts_with($value, '[') && str_ends_with($value, ']'))) {
            $decodedValue = json_decode($value, true);
            if (json_last_error() === JSON_ERROR_NONE) {
                $value = $decodedValue;
            } else {
                throw new Exception("خطای JSON در مقدار: $key");
            }
        }

        // Populate $_ENV and $GLOBALS
        if (!array_key_exists($key, $_ENV)) {
            $_ENV[$key] = $value;
            $GLOBALS[$key] = $value;
        }
    }
}

function botPlatform(): string
{
    $platform = strtolower(trim((string)($_ENV['BOT_PLATFORM'] ?? 'telegram')));
    if (!in_array($platform,['telegram','bale'],true)) {
        throw new RuntimeException('BOT_PLATFORM must be telegram or bale.');
    }
    return $platform;
}
