<?php
// The same webhook and cron must work against either platform and its own database.
$webhook = static function (array $update) use ($api,$readRequests): array {
    $before = count($readRequests());
    [$status] = $api($update,'bot.php');
    verify($status===200,'The bot webhook accepts the update');
    return array_slice($readRequests(),$before);
};
$privateMessage = static fn(int $user,array $body)=>['message'=>[
    'chat'=>['id'=>$user,'type'=>'private'], 'from'=>['id'=>$user,'first_name'=>'Test'],
] + $body];
$requests = $webhook($privateMessage(8100,['text'=>'/start']));
$sent = $events($requests,'sendMessage');
verify(count($sent)===2 && (string)$sent[0]['payload']['chat_id']==='999'
    && str_contains($sent[0]['payload']['reply_markup'],'approve_user_8100'),
    'Telegram still requests admin approval for a new user by default');

$baleEnv = "BOT_PLATFORM=bale\nBOT_TOKEN=TEST\nADMIN_CHAT_ID=999\nURL=$base/search\nDB_PATH=$temp/bale-users.db\nHEADERS={}\n"
    ."MINI_APP_URL=https://miniapp.example/telegram-app.php\nBALE_ROUTE_URL=https://bale.example/bale-route.html\nBALE_BANNED_USER_IDS=8104\n";
file_put_contents($temp.'/.env',$baleEnv);
$baleEvents = static fn(array $requests,string $method)=>array_values(array_filter($requests,
    static fn(array $entry)=>$entry['path']==='/bale/botTEST/'.$method));
$requests = $webhook($privateMessage(8101,['text'=>'/start']));
$sent = $baleEvents($requests,'sendMessage');
$menu = json_decode($sent[0]['payload']['reply_markup'],true)['keyboard'];
verify(count($requests)===1 && (string)$sent[0]['payload']['chat_id']==='8101'
    && $menu[0][0]['web_app']['url']==='https://bale.example/bale-route.html'
    && !in_array('تنظیمات ربات',array_column(array_merge(...$menu),'text'),true),
    'Bale welcomes immediately, uses its route picker and drops the Rich settings entry');
$requests = $webhook($privateMessage(8103,['web_app_data'=>['data'=>'{"route":"tehran-mashhad","date":"1490-01-01"}']]));
verify(count($requests)===2 && count($baleEvents($requests,'sendMessage'))===2,
    'Bale accepts route picker data even on first contact');
verify(!$webhook($privateMessage(8104,['text'=>'/start'])),'Configured Bale bans are enforced before registration');

file_put_contents($temp.'/bale-seed.php', <<<'PHP'
<?php
define('TRAIN_TICKET_BOT_LIBRARY_ONLY',true);
require __DIR__.'/bot.php';
$sql = initDatabase();
$sql->exec("INSERT INTO users (chat_id,approved) VALUES ('8102',0),('8104',1)");
$data = ['route'=>'tehran-mashhad','date'=>'1490-01-01','return_date'=>'','count'=>2,'type'=>0,'coupe'=>0,'filter'=>0];
foreach (['8101','8102','8104'] as $chat) {
    saveUserTrip($chat,$data);
    $sql->exec("INSERT INTO trip_message_formats (chat_id,confirmed) VALUES ('$chat',1)");
}
(new BroadcastQueue(initQueueDatabase()))->enqueue('Bale worker message',['8102','8104'],'bale-test');
PHP);
runPhp(array_merge($php,[$temp.'/bale-seed.php']),$temp);
$baleDb = new SQLite3($temp.'/bale-users.db');
verify((int)$baleDb->querySingle("SELECT approved FROM users WHERE chat_id='8101'")===1
    && $baleDb->querySingle("SELECT current_state FROM user_states WHERE chat_id='8103'")==='SET_TRIP_COUNT',
    'The first Bale webhook stores the user and route progress');
$inventory([188=>4,189=>3]);
$before = count($readRequests());
runPhp(array_merge($php,[$temp.'/runFetchTickets.php']),$temp);
$requests = array_slice($readRequests(),$before);
$sent = $baleEvents($requests,'sendMessage');
verify(count($sent)===2 && array_map('strval',array_column(array_column($sent,'payload'),'chat_id'))===['8101','8102']
    && !$baleEvents($requests,'sendRichMessage')
    && !array_filter($sent,static fn($entry)=>isset($entry['payload']['rich_message'])),
    'The shared worker sends only plain Bale summaries and covers registered accounts with legacy approval flags');

$message = (int)$baleDb->querySingle("SELECT s.message_id FROM trip_summaries s JOIN user_trips t ON t.id=s.trip_id WHERE t.chat_id='8101'");
$tap = static fn(string $data)=>['callback_query'=>[
    'id'=>'bale-query','from'=>['id'=>8101],'message'=>['message_id'=>$message,'chat'=>['id'=>8101]],'data'=>$data,
]];
$pick = array_values(array_filter($actions($sent[0]),static fn($action)=>str_contains($action,':pick:')))[0];
$requests = $webhook($tap($pick));
verify(count($baleEvents($requests,'answerCallbackQuery'))===1 && count($baleEvents($requests,'editMessageText'))===1
    && !$baleEvents($requests,'sendRichMessage'),
    'Bale callbacks and edits stay on the same platform');
$requests = $webhook($tap('trich:preview'));
verify(count($requests)===1 && $baleEvents($requests,'answerCallbackQuery'),
    'Even a legacy format button cannot send a Rich preview on Bale');
[$status] = $api(['init_data'=>$authFor(8101),'action'=>'bootstrap'],'telegram-app.php');
verify($status===404,'Telegram Mini App endpoints are isolated from the Bale deployment');
$before = count($readRequests());
runPhp(array_merge($php,[$temp.'/send_queue.php']),$temp);
$sent = $baleEvents(array_slice($readRequests(),$before),'sendMessage');
verify(count($sent)===1 && (string)$sent[0]['payload']['chat_id']==='8102' && $sent[0]['payload']['text']==='Bale worker message',
    'The shared broadcast worker uses Bale eligibility and skips banned recipients');
$baleDb->close();
echo "PASS Shared Telegram and Bale webhook, picker, callbacks and workers with platform-specific admission and formats\n";
