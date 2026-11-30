<?php
// Runs inside integration.php against the same disposable bot and Telegram recorder.
$db = new SQLite3($temp.'/users.db');
$db->exec('DROP TRIGGER test_detailed_alerts');
$db->close();
file_put_contents($temp.'/summary-driver.php', <<<'PHP'
<?php
define('TRAIN_TICKET_BOT_LIBRARY_ONLY',true);
require __DIR__.'/bot.php';
$_ENV['MINI_APP_URL']='https://example.test/telegram-app.php';
$db=initDatabase();
if ($argv[1] === 'seed') {
    $db->exec("INSERT INTO users(chat_id,approved) VALUES ('987',1)");
    $db->exec("INSERT INTO private_info(chat_id,person_name,phone_number,email) VALUES('987','Test Buyer','9123456789','test@example.test')");
    $id=saveUserTrip('987',['route'=>'tehran-mashhad','date'=>'1490-01-01','return_date'=>'','count'=>2,'type'=>0,'coupe'=>0,'filter'=>0]);
    $db->exec("INSERT INTO travelers(chat_id,first_name,last_name,national_code,passenger_type,gender,wheelchair)
        VALUES('987','a','b','0000000000',0,1,0)");
    $person=$db->lastInsertRowID();
    $db->exec("INSERT INTO traveler_lists(chat_id,name) VALUES('987','family')");
    $list=$db->lastInsertRowID();
    $db->exec("INSERT INTO traveler_list_members(list_id,traveler_id) VALUES($list,$person)");
    file_put_contents(__DIR__.'/summary-id',(string)$id);
} elseif ($argv[1] === 'menu') {
    if (!in_array(['text'=>'تنظیمات ربات'],array_merge(...getMainMenuKeyboard('987')['keyboard']),true)) {
        throw new RuntimeException('Settings are missing from the bot menu.');
    }
    showTripMessageSettings('987');
} elseif ($argv[1] === 'poll') {
    processSingleUserTrip('987',(int)file_get_contents(__DIR__.'/summary-id'));
} else {
    $chat=$argv[4] ?? '987';
    handleCallbackQuery(['id'=>'q','from'=>['id'=>$chat],'message'=>['message_id'=>(int)$argv[2],'chat'=>['id'=>$chat]],'data'=>$argv[3]]);
}
PHP);
$runSummary = static function (array $args, string $error='') use ($temp,$php,$readRequests) {
    $before = count($readRequests());
    runPhp(array_merge($php,[$temp.'/summary-driver.php'], $args),$temp,$error);
    return array_slice($readRequests(),$before);
};
$runSummary(['seed']);
$id = (int)file_get_contents($temp.'/summary-id');
$db = new SQLite3($temp.'/users.db');
$summaryMessage = static fn()=>(int)$db->querySingle('SELECT message_id FROM trip_summaries WHERE trip_id='.$id);
$events = static fn($requests,$method)=>array_values(array_filter($requests,static fn($r)=>$r['path']==='/botTEST/'.$method));
$keyboard = static fn($request)=>json_decode($request['payload']['reply_markup'],true)['inline_keyboard'];
$actions = static fn($request)=>array_column(array_merge(...$keyboard($request)),'callback_data');
$inventory = static function(array $seats) use($temp) {
    $tickets=[];
    foreach($seats as $number=>$capacity) {
        $tickets[]=['id'=>$number===188 ? 'ticket-1' : 'stock-'.$number,'train_number'=>$number,'time'=>'17:30','counting_en'=>$capacity,
            'wagon_name'=>'Train','from_title'=>'A','to_title'=>'B','cost_title'=>'1000'];
    }
    file_put_contents($temp.'/override-search.json',json_encode(['data'=>['status'=>'success','data'=>['departure'=>$tickets]]]));
};
$inventory([188=>3,189=>5]);
$requests = $runSummary(['poll']);
$sent = $events($requests,'sendMessage');
verify(count($sent)===1 && count($events($requests,'editMessageText'))===0,'Two openings produce one summary including settings');
$picks = array_values(array_filter($actions($sent[0]),static fn($v)=>str_contains($v,':pick:')));
verify(count($picks)===2 && $summaryMessage()>0,'Both trains are selectable from the stored Telegram message');
verify(!array_filter($actions($sent[0]),static fn($action)=>str_starts_with($action,'trich:') || $action==="ts:$id:detail"),
    'The overview keeps format and delivery mode out of the trip keyboard');
$firstId = $summaryMessage();
$requests = $runSummary(['tap',$firstId,$picks[1]]);
$edits = $events($requests,'editMessageText');
verify(count($edits)===1 && !$events($requests,'sendMessage'),'Choosing a train edits the same message');
$book = array_values(array_filter($actions($edits[0]),static fn($v)=>str_contains($v,':book:')))[0];
verify(str_contains($edits[0]['payload']['reply_markup'],'family'),'Owned passenger lists appear for the selected train');
$rows = $keyboard($edits[0]);
verify(count($rows)===3 && $rows[0][0]['callback_data']===$book && isset($rows[0][1]['url'])
    && array_column($rows[1],'text')===['قطار قبلی','همهٔ قطارها']
    && array_column($rows[2],'text')===['لیست‌های مسافر','تنظیم هشدار'],
    'One compatible list, navigation and alert management fit in three rows');
$buttons = array_merge(...$rows);
$groupButton = array_values(array_filter($buttons,static fn($button)=>isset($button['web_app'])))[0];
parse_str(parse_url($groupButton['web_app']['url'],PHP_URL_QUERY),$groupQuery);
$groupTicket = $db->prepare('SELECT ticket_id FROM ticket_reservation_callbacks WHERE token=:token AND chat_id=\'987\' AND list_id=0');
$groupTicket->bindValue(':token',$groupQuery['ticket'],SQLITE3_TEXT);
verify($groupQuery['section']==='lists' && $groupTicket->execute()->fetchArray(SQLITE3_ASSOC)['ticket_id']==='stock-189',
    'The summary opens group booking for the selected ticket in the passenger Mini App');
$alerts = $events($runSummary(['tap',$firstId,$rows[2][1]['callback_data']]),'sendMessage');
verify(count($alerts)===1 && in_array("ts:$id:detail",$actions($alerts[0]),true)
    && count(array_filter($actions($alerts[0]),static fn($action)=>str_starts_with($action,"train_mute_{$id}_")))===1,
    'The settings entry exposes both trip-wide delivery mode and the current train mute control');

$person = $db->querySingle("SELECT id FROM travelers WHERE chat_id='987'");
$newLists = [];
for ($i = 0; $i < 7; $i++) {
    $db->exec("INSERT INTO traveler_lists(chat_id,name) VALUES('987','extra-$i')");
    $newLists[] = $list = $db->lastInsertRowID();
    $db->exec("INSERT INTO traveler_list_members(list_id,traveler_id) VALUES($list,$person)");
}
$edits = $events($runSummary(['poll']),'editMessageText');
$compact = $keyboard($edits[0]);
verify(count($compact)===3 && $compact[0][0]['text']==='رزرو با لیست' && count($compact[2])===1,
    'Multiple eligible lists collapse into one entry with no duplicate list button');
$db->exec("UPDATE traveler_lists SET name='renamed' WHERE id=".$newLists[0]);
$edits = $events($runSummary(['tap',$firstId,$compact[0][0]['callback_data']]),'editMessageText');
$listActions = $actions($edits[0]);
$listNext = array_values(array_filter($listActions,static fn($action)=>str_contains($action,':listpage:')))[0];
verify(count(array_filter($listActions,static fn($action)=>str_contains($action,':book:')))===6,
    'The list picker opens on the same message and keeps longer lists paginated');
$nextLists = $events($runSummary(['tap',$firstId,$listNext]),'editMessageText');
verify(count(array_filter($actions($nextLists[0]),static fn($action)=>str_contains($action,':book:')))===2
    && (str_contains($edits[0]['payload']['reply_markup'],'renamed') || str_contains($nextLists[0]['payload']['reply_markup'],'renamed')),
    'The list picker reads the current lists and can reach the remaining entries');
$db->exec("DELETE FROM traveler_list_members WHERE list_id IN (".implode(',',$newLists).")");
$db->exec("DELETE FROM traveler_lists WHERE id IN (".implode(',',$newLists).")");
$runSummary(['tap',$firstId,$picks[1]]);
$inventory([188=>4,189=>3,190=>4]);
$requests = $runSummary(['poll']);
$edits = $events($requests,'editMessageText');
verify(!$events($requests,'sendMessage') && count($edits)===1 && in_array($book,$actions($edits[0]),true),'Routine changes and additional all-mode options preserve the picker without a new message');
$requests = $runSummary(['poll']);
verify(!$events($requests,'sendMessage') && !$events($requests,'editMessageText'),'Steady cards do not send or edit');
$inventory([188=>4,189=>1]);
$requests = $runSummary(['tap',$firstId,$book]);
verify(count(array_filter($requests,static fn($r)=>$r['path']==='/search'))===1 && !array_filter($requests,static fn($r)=>str_contains($r['path'],'/reservation/')),
    'Booking rechecks capacity before initiating a reservation');
verify(count($events($requests,'sendMessage'))===1 && str_contains($events($requests,'sendMessage')[0]['payload']['text'],'ظرفیت کافی نیست'),'The user sees a capacity-specific booking failure');
$requests=$runSummary(['tap',$firstId,"ts:$id:back"]);
$edits=$events($requests,'editMessageText');
verify(count($edits)===1 && array_filter($actions($edits[0]),static fn($v)=>str_contains($v,':book:')),'Single remaining train exposes list booking directly');
verify(count($keyboard($edits[0]))===2 && !in_array("ts:$id:back",$actions($edits[0]),true),
    'An only train has no train navigation row');
$singleBook = array_values(array_filter($actions($edits[0]),static fn($v)=>str_contains($v,':book:')))[0];
$requests=$runSummary(['tap',$firstId,$singleBook]);
verify(count(array_filter($requests,static fn($r)=>$r['path']==='/train/reservation/ticket-1/0'))===1
    && str_contains(json_encode($events($requests,'sendMessage')),'mock-reservation'),'One list tap completes the mocked reservation for the chosen train');
$requests=$runSummary(['tap',$firstId,$singleBook]);
verify(!array_filter($requests,static fn($r)=>str_contains($r['path'],'/reservation/')),'A replayed callback never starts another booking');
$inventory([]);
$requests=$runSummary(['poll']);
verify(!$events($requests,'sendMessage') && count($events($requests,'editMessageText'))===1,'Losing the final option edits the card');
file_put_contents($temp.'/override-search.json','{"data":{"status":"failed"}}');
$requests=$runSummary(['poll'],'Upstream train search unavailable');
verify(str_contains($events($requests,'editMessageText')[0]['payload']['text'],'تأیید نشد'),'Outage is distinguished from empty stock');
$inventory([188=>4]);
file_put_contents($temp.'/telegram-error.json',json_encode(['chat_id'=>'987','error_code'=>500,'description'=>'try again']));
$runSummary(['poll'],'Telegram delivery:');
unlink($temp.'/telegram-error.json');
$requests=$runSummary(['poll']);
verify(count($events($requests,'sendMessage'))===1 && count($events($requests,'editMessageText'))===1 && $summaryMessage()!==$firstId,
    'Reopening survives delivery failure, becomes the current card and retires the old keyboard');
$requests=$runSummary(['tap',$firstId,$book]);
verify(!$events($requests,'sendMessage') && count($requests)===1 && $events($requests,'answerCallbackQuery'),'Stale purchase controls cannot initiate a reservation');
$requests=$runSummary(['tap',$summaryMessage(),"ts:$id:back",'910']);
verify(count($requests)===1 && $events($requests,'answerCallbackQuery'),'Other accounts cannot control this card');
$known=[];
$catalogRows=$db->query('SELECT known_trains FROM train_search_catalog');
while ($entry=$catalogRows->fetchArray(SQLITE3_ASSOC)) {
    foreach(json_decode($entry['known_trains'],true) as $train) {
        if($train['time']==='17:30' && in_array((int)$train['number'],[188,189],true)) { $known[$train['key']]=$train; }
    }
}
$catalogRows->finalize();
$stmt=$db->prepare("UPDATE user_trips SET follow_mode='selected',followed_trains=:trains,follow_revision=follow_revision+1 WHERE id=$id");
$stmt->bindValue(':trains',json_encode(array_values($known)),SQLITE3_TEXT);$stmt->execute();
$inventory([188=>4,189=>2]);
$requests=$runSummary(['poll']);
verify(count($events($requests,'sendMessage'))===1,'A specifically followed train opening deserves a notification even while another remains eligible');
$deleted=$summaryMessage();
file_put_contents($temp.'/deleted-summary',(string)$deleted);
$inventory([188=>3,189=>2]);
$requests=$runSummary(['poll'],'Telegram delivery:');
verify(count($events($requests,'sendMessage'))===1 && $summaryMessage()!==$deleted,'A deleted status card is replaced once on the next visible change');
unlink($temp.'/deleted-summary');
require __DIR__.'/trip_rich_integration.php';
$runSummary(['tap',$summaryMessage(),"ts:$id:detail"]);
verify((int)$db->querySingle("SELECT detailed_alerts FROM user_trips WHERE id=$id")===1,'Detailed alerts remain available per trip');
$db->close();
echo "PASS Trip summary: grouped openings, inline list selection, quiet edits, fresh booking validation, outage, retry, stale and foreign controls\n";
