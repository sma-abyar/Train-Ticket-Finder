<?php
require_once __DIR__.'/cron_runtime.php';
requireLocalPhpCronRuntime();
chdir(__DIR__);
$lock=fopen(__DIR__.'/message-queue.lock','c');
if(!$lock || !flock($lock,LOCK_EX|LOCK_NB)){exit;}
try {
    define('TRAIN_TICKET_BOT_LIBRARY_ONLY',true);
    require __DIR__.'/bot.php';
    $queue=new BroadcastQueue(initQueueDatabase());
    $usersDb=initDatabase();
    $queue->drain(static function(string $chat,string $text): array {
        $outcome=null;
        sendMessage($chat,$text,null,false,null,[],$outcome);
        return $outcome;
    },static fn(string $chat): bool => isUserApproved($chat,$usersDb));
}catch(Throwable $error){
    writeCronError('Message queue failed: '.get_class($error).PHP_EOL);exit(1);
}finally{
    flock($lock,LOCK_UN);fclose($lock);
}
