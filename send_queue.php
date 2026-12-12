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
    $queue->drain(static function(string $chat,string $text,string $method) use ($usersDb): array {
        $pause = deliveryPause($usersDb,$chat);
        if ($pause !== null) {
            return ['sent'=>false,'code'=>$pause === 'blocked' ? 403 : 404,'pause'=>$pause];
        }
        if ($method !== 'sendMessage') {
            $media = json_decode($text,true);
            if (!botIsBale() || !in_array($method,['forwardMessage','copyMessage'],true)
                || ($media['method'] ?? '') !== $method || ($media['from_chat_id'] ?? '') !== (string)$GLOBALS['adminChatId']
                || (int)($media['message_id'] ?? 0) <= 0) {
                return ['sent'=>false,'code'=>400];
            }
            return deliverBaleVideo($chat,$method,(int)$media['message_id']);
        }
        $outcome=null;
        sendMessage($chat,$text,null,false,null,[],$outcome);
        return $outcome;
    },static fn(string $chat): bool => isUserApproved($chat,$usersDb));
}catch(Throwable $error){
    writeCronError('Message queue failed: '.get_class($error).PHP_EOL);exit(1);
}finally{
    flock($lock,LOCK_UN);fclose($lock);
}
