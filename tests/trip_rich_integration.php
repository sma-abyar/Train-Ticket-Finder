<?php
// Reuse the trip with two available services and an owned passenger list.
$current = $summaryMessage();
$settings = $events($runSummary(['menu']),'sendMessage');
verify(count($settings)===1 && str_contains($settings[0]['payload']['text'],'معمولی')
    && $actions($settings[0])===['trich:preview'],'Bot settings show the active format and expose the Rich preview');
$requests = $runSummary(['tap',$current,'trich:preview']);
$samples = $events($requests,'sendRichMessage');
verify(count($samples)===1 && !$events($requests,'sendMessage'),'Rich sample is sent only on request');
$sample = $db->querySingle("SELECT probe_message FROM trip_message_formats WHERE chat_id='987'");
$sampleHtml = json_decode($samples[0]['payload']['rich_message'],true)['html'];
verify(preg_match('/data="(trich:confirm:[a-f0-9]{24})"/',$sampleHtml,$confirmation)===1
    && !isset($samples[0]['payload']['reply_markup']),'Confirmation lives inside the Rich sample');
$runSummary(['tap',$sample+1,$confirmation[1]]);
verify((int)$db->querySingle("SELECT confirmed FROM trip_message_formats WHERE chat_id='987'")===0,'An unrelated message cannot confirm support');
$requests = $runSummary(['poll']);
verify(!$events($requests,'sendRichMessage') && !array_filter($requests,static fn($r)=>isset($r['payload']['rich_message'])),
    'A sample accepted by Telegram does not opt the client in');
$runSummary(['tap',$sample,$confirmation[1]]);
$requests = $runSummary(['poll']);
$edits = $events($requests,'editMessageText');
verify(count($edits)===1 && (int)$edits[0]['payload']['message_id']===$current && isset($edits[0]['payload']['rich_message']),
    'A confirmed sample enables Rich on the current summary');
verify(!array_filter($actions($edits[0]),static fn($action)=>str_starts_with($action,'trich:')),
    'Rich cards also keep format controls in settings');
$settings = $events($runSummary(['menu']),'sendMessage');
verify($actions($settings[0])===['trich:useplain'],'The settings show how to return to plain after confirmation');
$inventory([]);
$runSummary(['poll']);
$inventory([188=>3,189=>2]);
$requests = $runSummary(['poll']);
$sentRich = $events($requests,'sendRichMessage');
$overview = json_decode($sentRich[0]['payload']['rich_message'],true)['html'];
verify(str_contains($overview,'<table>') && substr_count($overview,'<tr>')===3
    && str_contains($overview,'<th>ظرفیت</th>') && str_contains($overview,'<footer>'),
    'The overview compares both trains in a labeled table with a separate check time');
verify(count($sentRich)===1 && !$events($requests,'sendMessage') && $summaryMessage()!==$current,
    'A confirmed chat gets one Rich notification when both trains reopen');
$current = $summaryMessage();
$firstPick = array_values(array_filter($actions($sentRich[0]),static fn($v)=>str_contains($v,':pick:')))[0];
$edits = $events($runSummary(['tap',$current,$firstPick]),'editMessageText');
$firstBook = array_values(array_filter($actions($edits[0]),static fn($v)=>str_contains($v,':book:')))[0];
$next = array_values(array_filter(array_merge(...json_decode($edits[0]['payload']['reply_markup'],true)['inline_keyboard']),
    static fn($button)=>$button['text']==='قطار بعدی'))[0]['callback_data'];
$requests = $runSummary(['tap',$current,$next]);
$edits = $events($requests,'editMessageText');
$payload = $edits[0]['payload'];
$html = json_decode($payload['rich_message'],true)['html'];
verify(!str_contains($html,'<table>') && str_contains($html,'ظرفیت باقی‌مانده <b>۲ صندلی</b>')
    && str_contains($html,'بهای بلیت <b>۱٬۰۰۰ ریال</b>'),'A selected service shows its own capacity and fare');
verify(count($edits)===1 && (int)$payload['message_id']===$current && !$events($requests,'sendMessage')
    && !$events($requests,'sendRichMessage') && str_contains($html,'۱۸۹'),
    'Paging Rich edits the selected train in the same message');
verify(!in_array($firstBook,$actions($edits[0]),true) && str_contains($payload['reply_markup'],'stock-189')
    && array_filter($actions($edits[0]),static fn($v)=>str_contains($v,':book:')),
    'The same edit replaces purchase and passenger-list buttons with the new train controls');
$requests = $runSummary(['tap',$current,$firstBook]);
verify(count($requests)===1 && $events($requests,'answerCallbackQuery'),'Booking from a previous page cannot start a search or reservation');
file_put_contents($temp.'/rich-error','500');
$inventory([188=>3,189=>4]);
$requests = $runSummary(['poll'],'Telegram delivery:');
$edits = $events($requests,'editMessageText');
verify(count($edits)===1 && isset($edits[0]['payload']['rich_message']) && !$events($requests,'sendMessage'),
    'An ambiguous server error does not trigger a second delivery');
file_put_contents($temp.'/rich-error','400');
$requests = $runSummary(['tap',$current,$firstPick],'Telegram delivery:');
$edits = $events($requests,'editMessageText');
verify(count($edits)===2 && isset($edits[0]['payload']['rich_message']) && isset($edits[1]['payload']['text'])
    && $edits[0]['payload']['message_id']===$edits[1]['payload']['message_id'] && in_array($firstBook,$actions($edits[1]),true)
    && !$events($requests,'sendMessage'),'Explicit Rich rejection falls back to a plain edit with the correct buttons');
unlink($temp.'/rich-error');
$requests = $runSummary(['tap',$current,$next]);
verify(isset($events($requests,'editMessageText')[0]['payload']['text']),'Plain fallback also pages trains and their buttons');
$requests = $runSummary(['tap',$sample,'trich:useplain']);
$settings = $events($requests,'editMessageText');
verify(count($settings)===1 && str_contains($settings[0]['payload']['text'],'معمولی')
    && $actions($settings[0])===['trich:preview'],'Choosing plain returns to the updated settings panel');
echo "PASS Rich trip cards: interactive capability confirmation, same-message paging and booking buttons, safe plain fallback\n";
