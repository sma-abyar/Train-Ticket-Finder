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
[$status,$page,$headers] = $publicGet('/telegram-app.php');
verify($status===200 && str_contains($page,'https://telegram.org/js/telegram-web-app.js')
    && str_contains($headers['content-security-policy'],'frame-ancestors \'self\' https://web.telegram.org'),
    'The Telegram installation loads its SDK and can be framed by Telegram Web');

$baleEnv = "BOT_PLATFORM=bale\nBOT_TOKEN=TEST\nADMIN_CHAT_ID=999\nURL=$base/search\nDB_PATH=$temp/bale-users.db\nHEADERS={}\n"
    ."MINI_APP_URL=https://miniapp.example/telegram-app.php\nBALE_ROUTE_URL=https://bale.example/bale-route.html\nBALE_BANNED_USER_IDS=8104\n";
file_put_contents($temp.'/.env',$baleEnv);
foreach (['telegram-app.php','telegram-alerts.php'] as $entry) {
    [$status,$page,$headers] = $publicGet('/'.$entry);
    verify($status===200 && str_contains($page,'https://tapi.bale.ai/miniapp.js')
        && !str_contains($page,'telegram-web-app.js') && str_contains($page,'id="people-view"')
        && str_contains($headers['content-security-policy'],'frame-ancestors \'self\' https://*.bale.ai'),
        'Both public Mini App entry points serve the shared UI with the Bale SDK and frame policy');
}
$baleEvents = static fn(array $requests,string $method)=>array_values(array_filter($requests,
    static fn(array $entry)=>$entry['path']==='/bale/botTEST/'.$method));
$requests = $webhook($privateMessage(8101,['text'=>'/start']));
$sent = $baleEvents($requests,'sendMessage');
$menu = json_decode($sent[0]['payload']['reply_markup'],true)['keyboard'];
verify(count($requests)===1 && (string)$sent[0]['payload']['chat_id']==='8101'
    && $menu[0][0]===['text'=>'تنظیم سفر']
    && !in_array('تنظیمات ربات',array_column(array_merge(...$menu),'text'),true),
    'Bale welcomes immediately and opens trip setup from the same menu as Telegram');
$sent = $baleEvents($webhook($privateMessage(8101,['text'=>'تنظیم سفر'])),'sendMessage');
$links = $keyboard($sent[0]);
verify($links[0][0]['web_app']['url']==='https://miniapp.example/telegram-app.php?view=create'
    && $links[1][0]['web_app']['url']==='https://miniapp.example/telegram-app.php?view=trips',
    'The Bale trip menu launches the full Mini App through inline buttons');
$sent = $baleEvents($webhook($privateMessage(8101,['text'=>'لیست‌های مسافران'])),'sendMessage');
verify($keyboard($sent[0])[0][0]['web_app']['url']==='https://miniapp.example/telegram-app.php?view=people&section=lists',
    'The Bale passenger menu opens the shared reservation lists view');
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
$edited = $baleEvents($requests,'editMessageText')[0];
$listLauncher = array_values(array_filter(array_merge(...$keyboard($edited)),static fn($button)=>isset($button['web_app'])))[0];
parse_str(parse_url($listLauncher['web_app']['url'],PHP_URL_QUERY),$listLink);
verify($listLink['view']==='people' && $listLink['section']==='lists' && isset($listLink['ticket']),
    'A Bale ticket launches the shared people view with its booking token');
$requests = $webhook($tap('trich:preview'));
verify(count($requests)===1 && $baleEvents($requests,'answerCallbackQuery'),
    'Even a legacy format button cannot send a Rich preview on Bale');
$baleApp = static fn(int $user,string $action,array $payload=[])=>$api(
    ['init_data'=>$authFor($user),'action'=>$action]+$payload,'telegram-app.php');
verify($api(['init_data'=>$authFor(8108,0,'OTHER-TOKEN'),'action'=>'bootstrap'],'telegram-app.php')[0]===401
    && $api(['init_data'=>$authFor(8108,3700),'action'=>'bootstrap'],'telegram-app.php')[0]===401
    && $baleDb->querySingle("SELECT COUNT(*) FROM users WHERE chat_id='8108'")===0,
    'Wrong-token and expired data cannot register an account');
verify($baleApp(8104,'bootstrap')[0]===403,'A correctly signed banned account still cannot use the Bale Mini App');
[$status,$boot] = $baleApp(8105,'bootstrap',['chat_id'=>'8101']);
verify($status===200 && $boot['data']['approved'] && $boot['data']['user_id']==='8105'
    && $boot['data']['trips']===[] && $boot['data']['cities']
    && (int)$baleDb->querySingle("SELECT approved FROM users WHERE chat_id='8105'")===1,
    'A signed direct launch registers the Bale account and ignores client-supplied identity');
[$status,$created] = $baleApp(8105,'create_trip',['request_id'=>str_repeat('b',24),'trip'=>[
    'origin'=>'tehran','destination'=>'mashhad','date'=>'1490-01-02','count'=>2,'type'=>0,'coupe'=>false,
    'allow_partial_capacity'=>false,'search_filters'=>['departure_from'=>'06:00','departure_to'=>'22:00'],
]]);
verify($status===200 && $created['data']['created'],'Bale uses the full trip creation API');
$baleTrip = $created['data']['trip']['id'];
$before = count($readRequests());
[$status,$check] = $baleApp(8105,'initial_check',['trip_id'=>$baleTrip]);
verify($status===200 && $check['data']['state']==='ready'
    && count($baleEvents(array_slice($readRequests(),$before),'sendMessage'))===1,
    'The first Bale Mini App check can notify immediately');
[$status,$alerts] = $api(['init_data'=>$authFor(8105),'action'=>'load','trip_id'=>$baleTrip]);
verify($status===200 && $alerts['data']['options'] && $baleApp(8101,'load',['trip_id'=>$baleTrip])[0]===404,
    'Both the shared and legacy alert endpoints use signed ownership on Bale');
[$status,$saved] = $baleApp(8105,'set_train',['trip_id'=>$baleTrip,'train_key'=>$alerts['data']['options'][0]['key'],'enabled'=>false]);
verify($status===200 && $saved['data']['mode']==='except','Bale persists the same per-train alert controls');

[$status,$address] = $baleApp(8101,'people_save_traveler',['request_id'=>str_repeat('p',24),'traveler'=>[
    'first_name'=>'مسافر','last_name'=>'بله','national_code'=>'0012345678','passenger_type'=>0,'gender'=>1,'wheelchair'=>false,
]]);
verify($status===200,'Bale Mini App can save a passenger');
[$status,$address] = $baleApp(8101,'people_save_list',['request_id'=>str_repeat('l',24),'name'=>'لیست بله',
    'member_ids'=>[$address['data']['mutation']['id']]]);
verify($status===200 && $address['data']['lists'][0]['seat_count']===1,'Bale Mini App can create a booking list');
$list = $address['data']['lists'][0];
[$status] = $baleApp(8101,'people_save_contact',['request_id'=>str_repeat('c',24),
    'version'=>$address['data']['contact']['version'],'person_name'=>'خریدار بله','phone_number'=>'09123456789','email'=>'']);
verify($status===200,'Bale Mini App can store the buyer contact for booking');
$before = count($readRequests());
[$status,$booking] = $baleApp(8101,'people_send_booking',['ticket'=>$listLink['ticket'],'id'=>$list['id'],'version'=>$list['version']]);
$confirmation = $baleEvents(array_slice($readRequests(),$before),'sendMessage');
verify($status===200 && $booking['data']['sent'] && count($confirmation)===1
    && str_starts_with($actions($confirmation[0])[0],'reserve_group_'),
    'Bale sends group reservation confirmation from the same Mini App');
$requests = $webhook($tap($actions($confirmation[0])[0]));
verify(count(array_filter($requests,static fn($entry)=>$entry['path']==='/train/reservation/ticket-1/0'))===1,
    'Confirming the Bale Mini App selection starts booking the selected ticket');
$before = count($readRequests());
runPhp(array_merge($php,[$temp.'/send_queue.php']),$temp);
$sent = $baleEvents(array_slice($readRequests(),$before),'sendMessage');
verify(count($sent)===1 && (string)$sent[0]['payload']['chat_id']==='8102' && $sent[0]['payload']['text']==='Bale worker message',
    'The shared broadcast worker uses Bale eligibility and skips banned recipients');
foreach ([403=>['Forbidden: bot was blocked by the user','blocked'],404=>['Bad Request: no such group or user','not_found']] as $code=>[$description,$reason]) {
    file_put_contents($temp.'/telegram-error.json',json_encode(['chat_id'=>8102,'error_code'=>$code,'description'=>$description]));
    $webhook($privateMessage(8102,['text'=>'/start']));
    unlink($temp.'/telegram-error.json');
    $pause = static fn()=>$baleDb->querySingle("SELECT reason FROM delivery_pauses WHERE chat_id='8102'");
    verify($pause()===$reason,'Bale pauses only on recognized recipient errors');
    $webhook($privateMessage(8103,['text'=>'/resume_delivery 8102']));
    verify($pause()===$reason,'A non-admin cannot restore another recipient');
    $webhook($code===403 ? $privateMessage(999,['text'=>'/resume_delivery 8102']) : $privateMessage(8102,['text'=>'/start']));
    verify($pause()===null,'Admin reset or private contact restores delivery');
}
verify((int)$baleDb->querySingle("SELECT COUNT(*) FROM user_trips WHERE chat_id='8102'")>0,'Delivery pauses preserve trips');
$videoQueue = new SQLite3($temp.'/queue.db');
$campaignCount = static fn()=>(int)$videoQueue->querySingle('SELECT COUNT(*) FROM broadcasts');
foreach (['cancel','copy','forward'] as $index=>$choice) {
    $count = $campaignCount();
    $webhook($privateMessage(999,['text'=>'ارسال پیام همگانی']));
    $source = 500 + $index;
    $requests = $webhook($privateMessage(999,['message_id'=>$source,'video'=>['file_id'=>'mock-video'],'caption'=>'اولین ویدئو ۱۲۳']));
    $preview = $baleEvents($requests,'forwardMessage');
    verify(count($preview)===1 && (int)$preview[0]['payload']['chat_id']===999
        && (int)$preview[0]['payload']['message_id']===$source && $campaignCount()===$count,'Preview goes only to admin');
    $options = $keyboard($baleEvents($requests,'sendMessage')[0]);
    $button = $options[['forward'=>0,'copy'=>1,'cancel'=>2][$choice]][0]['callback_data'];
    $click = ['callback_query'=>['id'=>'mock','from'=>['id'=>999],'message'=>['chat'=>['id'=>999],'message_id'=>800],'data'=>$button]];
    $foreign=$click;
    $foreign['callback_query']['from']['id']=8101;
    $webhook($foreign);
    verify($campaignCount()===$count,'Foreign callback has no effect');
    $webhook($click);
    $webhook($click);
    verify($campaignCount()===$count+($choice==='cancel'?0:1),'A draft can only be confirmed once');
    if ($choice==='cancel') { continue; }
    $before = count($readRequests());
    runPhp(array_merge($php,[$temp.'/send_queue.php']),$temp);
    $sent = $baleEvents(array_slice($readRequests(),$before),$choice.'Message');
    verify(count($sent)>0 && count($sent)===(int)$videoQueue->querySingle('SELECT recipient_count FROM broadcasts ORDER BY id DESC LIMIT 1'),'Every eligible recipient gets one video');
    foreach ($sent as $entry) {
        $payload=$entry['payload'];
        verify((int)$payload['from_chat_id']===999 && (int)$payload['message_id']===$source
            && count($payload)===3,'Preserve original message and caption via reference');
    }
}
$videoQueue->close();
echo "PASS Bale video preview, cancellation, authorization, duplicate taps and both modes\n";
$baleDb->close();
echo "PASS Shared Telegram and Bale Mini App, signed admission, alerts, passengers, booking, webhooks and workers\n";
