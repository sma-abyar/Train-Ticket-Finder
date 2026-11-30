<?php

function serveMiniAppPage(): void
{
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
        http_response_code(405);
        return;
    }
    require_once __DIR__ . '/bot_environment.php';
    try {
        if (is_file(__DIR__ . '/.env')) {
            loadEnv(__DIR__ . '/.env');
        }
        $bale = botPlatform() === 'bale';
    } catch (Throwable $error) {
        http_response_code(503);
        return;
    }
    $sdk = $bale ? 'https://tapi.bale.ai' : 'https://telegram.org';
    $frames = $bale ? 'https://*.bale.ai' : 'https://web.telegram.org https://*.telegram.org';
    $baleFrames = $bale ? " frame-src https://*.bale.ai;" : '';
    header('Content-Type: text/html; charset=utf-8');
    header("Content-Security-Policy: default-src 'self'; script-src 'self' $sdk; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; object-src 'none';{$baleFrames} frame-ancestors 'self' $frames");
    $page = file_get_contents(__DIR__ . '/telegram-app.html');
    echo $bale ? str_replace('https://telegram.org/js/telegram-web-app.js', $sdk . '/miniapp.js', $page) : $page;
}

/** Public UI assets only. Do not turn this into an arbitrary file reader. */
function serveMiniAppAsset(): bool
{
    if (!isset($_GET['asset'])) { return false; }
    $assets = [
        'style'=>['telegram-app.css','text/css; charset=utf-8'],
        'app'=>['telegram-app.js','text/javascript; charset=utf-8'],
        'calendar'=>['miniapp-calendar.js','text/javascript; charset=utf-8'],
        'motion'=>['miniapp-motion.js','text/javascript; charset=utf-8'],
        'people'=>['miniapp-people.js','text/javascript; charset=utf-8'],
        'font'=>['fonts/webfonts/Vazirmatn[wght].woff2','font/woff2'],
    ];
    $name = $_GET['asset'];
    if (!is_string($name) || !isset($assets[$name])) {
        http_response_code(404);
        header('Content-Type: text/plain; charset=utf-8');
        echo 'Asset not found';
        return true;
    }
    if (!in_array($_SERVER['REQUEST_METHOD'], ['GET','HEAD'], true)) {
        http_response_code(405);
        header('Allow: GET, HEAD');
        return true;
    }
    [$relative,$type] = $assets[$name];
    $path = __DIR__.'/'.$relative;
    if (!is_file($path) || !is_readable($path)) {
        http_response_code(503);
        header('Content-Type: text/plain; charset=utf-8');
        echo 'Mini App asset unavailable';
        return true;
    }
    $etag = '"'.hash_file('sha256',$path).'"';
    header('Content-Type: '.$type);
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: public, max-age=300, must-revalidate');
    header('ETag: '.$etag);
    if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $etag) {
        http_response_code(304);
        return true;
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') { readfile($path); }
    return true;
}
