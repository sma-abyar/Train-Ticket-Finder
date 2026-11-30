<?php

function tripAlertModeButton(array $trip): array
{
    return $trip['detailed_alerts']
        ? ['text'=>'فقط اعلان فرصت خرید','callback_data'=>'ts:'.$trip['id'].':summary']
        : ['text'=>'اعلان همهٔ تغییرات','callback_data'=>'ts:'.$trip['id'].':detail'];
}

function usePlainTripMessages($chat): void
{
    if (botIsBale()) {
        sendMessage($chat,'پیام‌های سفر در بله با قالب معمولی نمایش داده می‌شوند.',null,true,null);
        return;
    }
    followSql(initDatabase(), 'DELETE FROM trip_message_formats WHERE chat_id=:chat', [':chat'=>(string)$chat]);
    sendMessage($chat,'قالب معمولی فعال شد. خلاصهٔ سفرها در بررسی بعدی با همین قالب نمایش داده می‌شود.',null,true,null);
}

function tripMessagesAreRich(SQLite3 $db, $chat): bool
{
    if (botIsBale()) { return false; }
    $format = followSql($db,'SELECT confirmed FROM trip_message_formats WHERE chat_id=:chat',
        [':chat'=>(string)$chat])->fetchArray(SQLITE3_ASSOC);
    return !empty($format['confirmed']);
}

function showTripMessageSettings($chat, ?int $message = null): void
{
    if (botIsBale()) {
        usePlainTripMessages($chat);
        return;
    }
    if (!isUserApproved($chat)) {
        sendMessage($chat,'تنظیمات پس از تأیید حساب در دسترس است.',null,true,null);
        return;
    }
    $rich = tripMessagesAreRich(initDatabase(),$chat);
    $current = $rich ? 'ریچ' : 'معمولی';
    $button = $rich ? ['text'=>'انتخاب قالب معمولی','callback_data'=>'trich:useplain']
        : ['text'=>'پیش‌نمایش قالب ریچ','callback_data'=>'trich:preview'];
    sendMessage($chat,"تنظیمات ربات — نمایش پیام‌های سفر\n\nقالب فعلی: $current\nاین تنظیم برای خلاصهٔ همهٔ سفرها در این گفتگو اعمال می‌شود.",
        ['inline_keyboard'=>[[$button]]],true,null,[],$outcome,$message);
}

function handleTripFormatCallback(array $query): void
{
    $chat = (string)$query['message']['chat']['id'];
    $queryId = $query['id'];
    if (botIsBale()) {
        answerCallbackQuery($queryId,'پیام‌های سفر در بله با قالب معمولی نمایش داده می‌شوند.');
        return;
    }
    if ((string)($query['from']['id'] ?? '') !== $chat || !isUserApproved($chat)) {
        answerCallbackQuery($queryId,'این تنظیم برای گفت‌وگوی شخصی شماست.',true);
        return;
    }
    $db = initDatabase();
    $params = [':chat'=>$chat];
    $message = (int)$query['message']['message_id'];
    if (in_array($query['data'],['trich:settings','trich:try','trich:plain'],true)) {
        answerCallbackQuery($queryId,'');
        showTripMessageSettings($chat);
        return;
    }
    if ($query['data'] === 'trich:useplain') {
        followSql($db,'DELETE FROM trip_message_formats WHERE chat_id=:chat',$params);
        answerCallbackQuery($queryId,'قالب معمولی در بررسی بعدی اعمال می‌شود.');
        showTripMessageSettings($chat,$message);
        return;
    }
    if ($query['data'] === 'trich:preview') {
        $code = bin2hex(random_bytes(12));
        $params[':code'] = $code;
        $params[':expires'] = time()+600;
        followSql($db,'INSERT INTO trip_message_formats(chat_id,probe,expires_at) VALUES(:chat,:code,:expires)
            ON CONFLICT(chat_id) DO UPDATE SET probe=excluded.probe,expires_at=excluded.expires_at,probe_message=NULL',$params);
        answerCallbackQuery($queryId,'اگر نمونه نمایش داده شد، دکمهٔ داخل آن را بزن.');
        $html = '<h3>نمونهٔ پیام ریچ</h3><p>اگر این دکمه را می‌بینی، می‌توانی ریچ را برای خلاصه‌های سفر فعال کنی.</p>'
            .'<tg-button-row><tg-button type="callback_data" data="trich:confirm:'.$code.'">فعال کردن ریچ</tg-button></tg-button-row>';
        if (sendMessage($chat,'',null,true,null,[],$outcome,null,$html) && !empty($outcome['message_id'])) {
            followSql($db,'UPDATE trip_message_formats SET probe_message=:message
                WHERE chat_id=:chat AND probe=:code',[':message'=>$outcome['message_id'],':chat'=>$chat,':code'=>$code]);
        } else {
            sendMessage($chat,'ارسال نمونهٔ ریچ انجام نشد. قالب فعلی حفظ شد.',null,true,null);
        }
        return;
    }
    if (!preg_match('/^trich:confirm:([a-f0-9]{24})$/D',$query['data'],$match)) {
        answerCallbackQuery($queryId,'دکمه معتبر نیست.');
        return;
    }
    followSql($db,'UPDATE trip_message_formats SET confirmed=1,probe=NULL,probe_message=NULL,expires_at=NULL
        WHERE chat_id=:chat AND probe=:code AND probe_message=:message AND expires_at>=:now',
        [':chat'=>$chat,':code'=>$match[1],':message'=>$message,':now'=>time()]);
    if (!$db->changes()) {
        answerCallbackQuery($queryId,'این نمونه منقضی شده است. از تنظیمات ربات دوباره پیش‌نمایش بگیر.',true);
        return;
    }
    answerCallbackQuery($queryId,'ریچ برای این گفتگو فعال شد.');
    sendMessage($chat,'ریچ برای خلاصهٔ سفرها فعال شد.',
        ['inline_keyboard'=>[[['text'=>'تنظیمات ربات','callback_data'=>'trich:settings']]]],true,null,[],$outcome,$message);
}

function formatTripSummary(array $trip, array $card, array $newOffers = [], ?int $checkedAt = null): array
{
    $escape = static fn($value)=>htmlspecialchars(toPersianNumbers((string)$value), ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
    $route = translateRoute($trip['route']);
    $meta = 'تاریخ حرکت '.$trip['date'].'   •   درخواست '.$trip['count'].' صندلی';
    $sections = [$route."\n".$meta];
    $html = '<h3>'.$escape($route).'</h3><p>'.$escape($meta).'</p>';
    if ($newOffers) {
        $notice = 'فرصت تازهٔ خرید برای '.implode('، ',array_map('summaryLabel',array_slice($newOffers,0,3)));
        if (count($newOffers)>3) { $notice .= ' و '.(count($newOffers)-3).' قطار دیگر'; }
        $sections[] = $notice;
        $html .= '<p><b>'.$escape($notice).'</b></p>';
    }
    if ($card['status'] !== '') {
        $sections[] = $card['status'];
        $html .= '<p>'.$escape($card['status']).'</p>';
    } elseif ($card['shown']) {
        $blocks = [];
        $rows = '';
        foreach ($card['shown'] as $offer) {
            $service = 'قطار '.$offer['number'].($offer['name'] !== '' ? '، '.$offer['name'] : '');
            $seats = $offer['seats'].' صندلی';
            if ($offer['seats'] < $trip['count']) { $seats .= ' (کمتر از درخواست)'; }
            $amount = trim((string)$offer['price']);
            if (preg_match('/^\d+$/D',trainEnglishDigits($amount))) {
                $amount = preg_replace('/\B(?=(\d{3})+(?!\d))/', '٬', trainEnglishDigits($amount));
            }
            $fare = $amount === '' ? 'اعلام نشده' : $amount.' ریال';
            $blocks[] = 'حرکت '.$offer['time'].'  |  '.$service."\n".$seats.'   •   بهای بلیت '.$fare;
            if ($card['detail']) {
                $html .= '<h4>'.$escape($service).'</h4><p>ساعت حرکت <b>'.$escape($offer['time']).'</b></p>'
                    .'<p>ظرفیت باقی‌مانده <b>'.$escape($seats).'</b></p><p>بهای بلیت <b>'.$escape($fare).'</b></p>';
            } else {
                $rows .= '<tr><td><b>'.$escape($offer['time']).'</b><br>'.$escape($service).'</td>'
                    .'<td>'.$escape($seats).'</td><td>'.$escape($fare).'</td></tr>';
            }
        }
        if (!$card['detail']) {
            $sections[] = $card['caption'];
            $html .= '<h4>'.$escape($card['caption']).'</h4><table><tr><th>حرکت و قطار</th><th>ظرفیت</th><th>بهای بلیت</th></tr>'.$rows.'</table>';
        }
        $sections[] = implode("\n\n",$blocks);
    }
    if ($card['lost']) {
        $label = 'دیگر قابل رزرو نیست';
        $sections[] = $label."\n".implode("\n",$card['lost']);
        $html .= '<details><summary>'.$label.'</summary>';
        foreach ($card['lost'] as $reason) { $html .= '<p>'.$escape($reason).'</p>'; }
        $html .= '</details>';
    }
    if ($checkedAt) {
        $date = (new DateTimeImmutable('@'.$checkedAt))->setTimezone(new DateTimeZone('Asia/Tehran'));
        $footer = 'آخرین بررسی موفق '.$date->format('Y/m/d').'، ساعت '.$date->format('H:i').' تهران';
        $sections[] = $footer;
        $html .= '<footer>'.$escape($footer).'</footer>';
    }
    return [implode("\n\n",$sections),$html];
}

function tripSummaryState(SQLite3 $db, int $id): array
{
    $db->exec("CREATE TABLE IF NOT EXISTS trip_summaries (
        trip_id INTEGER PRIMARY KEY, message_id INTEGER DEFAULT 0,
        offers TEXT DEFAULT '{}', lost TEXT DEFAULT '{}', pending TEXT DEFAULT '[]', checked_at INTEGER DEFAULT 0,
        available INTEGER DEFAULT 0, focus TEXT DEFAULT '', page INTEGER DEFAULT 0, signature TEXT DEFAULT '')");
    $db->exec('CREATE TRIGGER IF NOT EXISTS delete_trip_summary AFTER DELETE ON user_trips
        BEGIN DELETE FROM trip_summaries WHERE trip_id=OLD.id; END');
    $db->exec('CREATE TABLE IF NOT EXISTS retired_trip_messages (
        trip_id INTEGER NOT NULL, message_id INTEGER NOT NULL, PRIMARY KEY(trip_id,message_id))');
    $db->exec('CREATE TRIGGER IF NOT EXISTS retire_trip_message AFTER UPDATE OF message_id ON trip_summaries
        WHEN OLD.message_id>0 AND OLD.message_id!=NEW.message_id BEGIN
        INSERT OR IGNORE INTO retired_trip_messages VALUES(OLD.trip_id,OLD.message_id); END');
    $db->exec('CREATE TRIGGER IF NOT EXISTS delete_retired_messages AFTER DELETE ON trip_summaries BEGIN
        DELETE FROM retired_trip_messages WHERE trip_id=OLD.trip_id; END');
    followSql($db, 'INSERT OR IGNORE INTO trip_summaries(trip_id) SELECT id FROM user_trips WHERE id=:id', [':id'=>$id]);
    $row = followSql($db, 'SELECT * FROM trip_summaries WHERE trip_id=:id', [':id'=>$id])->fetchArray(SQLITE3_ASSOC);
    if (!$row) { throw new RuntimeException('سفر حذف شده است.', 404); }
    foreach (['offers','lost','pending'] as $field) { $row[$field] = json_decode($row[$field], true, 512, JSON_THROW_ON_ERROR); }
    return $row;
}

function summaryOffers(array $trip, array $tickets): array
{
    $offers = [];
    foreach ($tickets as $ticket) {
        if (empty($ticket['id']) || !ticketIsFollowed($ticket,$trip) || !ticketMatchesCapacity($ticket,$trip)
            || !ticketMatchesLocalFilters($ticket,$trip)) { continue; }
        $service = trainFollowKey($ticket);
        $key = substr($service, 0, 20);
        $seats = ticketAvailableSeats($ticket);
        if (isset($offers[$key]) && $offers[$key]['seats'] >= $seats) { continue; }
        $offers[$key] = ['id'=>(string)$ticket['id'], 'mute_key'=>substr($service,0,24), 'seats'=>$seats, 'number'=>$ticket['train_number'] ?? $ticket['train_number_en'] ?? '',
            'time'=>$ticket['time'] ?? '', 'name'=>$ticket['wagon_name'] ?? '', 'price'=>$ticket['cost_title'] ?? ''];
    }
    uasort($offers,static fn($a,$b)=>[$a['time'],$a['number'],$a['id']] <=> [$b['time'],$b['number'],$b['id']]);
    return $offers;
}

function summaryLabel(array $offer): string
{
    return 'قطار '.$offer['number'].' · '.$offer['time'];
}

function summaryPage(array $items, int $requested, string $callbackPrefix, array &$rows): array
{
    $last = max(0, (int)ceil(count($items)/6)-1);
    $page = min(max(0,$requested),$last);
    $buttons = [];
    if ($page > 0) { $buttons[] = ['text'=>'قبلی','callback_data'=>$callbackPrefix.($page-1)]; }
    if ($page < $last) { $buttons[] = ['text'=>'بعدی','callback_data'=>$callbackPrefix.($page+1)]; }
    if ($buttons) { $rows[] = $buttons; }
    return array_slice($items,$page*6,6,true);
}

function summaryVisibleTrain(array $state): string
{
    return $state['focus'] ?: (count($state['offers']) === 1 ? (string)array_key_first($state['offers']) : '');
}

function summaryBookingRows(array $trip, string $key, array $offer, int $listPage): array
{
    $prefix = 'ts:'.$trip['id'].':';
    $lists = array_values(array_filter(listTravelerLists($trip['chat_id']),static fn($list)=>$list['member_count'] > 0
        && ($list['seat_count'] ?? $list['member_count']) <= $offer['seats']));
    $book = static fn(array $list)=>['text'=>'رزرو با «'.$list['name'].'»',
        'callback_data'=>$prefix.'book:'.$key.':'.$list['id']];
    $picker = ['text'=>'رزرو با لیست','callback_data'=>$prefix.'lists:'.$key];
    $manage = ['text'=>'لیست‌های مسافر','callback_data'=>$prefix.'lists:'.$key];
    $people = trainMiniAppUrl('people');
    if ($people && (count($lists) <= 1 || $listPage > 0)) {
        $token = substr(ticketListPickerCallback(initDatabase(),$trip,$offer),strlen('ticket_lists_'));
        $manage = ['text'=>'لیست‌های مسافر','web_app'=>['url'=>$people.'&section=lists&ticket='.$token]];
    }
    if ($listPage > 0) {
        $nav = [];
        $rows = [];
        foreach (summaryPage($lists,$listPage-1,$prefix.'listpage:'.$key.':',$nav) as $list) {
            $rows[] = [$book($list)];
        }
        array_push($rows,...$nav);
        $rows[] = [$people ? $manage : ['text'=>'ساخت لیست مسافر','callback_data'=>'add_traveler_list']];
        $rows[] = [['text'=>'بازگشت به رزرو','callback_data'=>$prefix.'pick:'.$key]];
        return [$rows,[]];
    }
    $buy = ['text'=>'خرید از فروشنده','url'=>'https://ghasedak24.com/train/reservation/'.rawurlencode($offer['id'])
        .'/0/'.min($trip['count'],$offer['seats']).'-0-0/'.$trip['coupe']];
    $purchase = match(count($lists)) {
        0 => [$buy],
        1 => [$book($lists[0]),$buy],
        default => [$picker,$buy],
    };
    return [[$purchase],count($lists) <= 1 ? [$manage] : []];
}

function summaryView(array $trip, array $state): array
{
    $prefix = 'ts:'.$trip['id'].':';
    $offers = $state['offers'];
    $rows = [];
    $nav = [];
    $card = ['status'=>'','shown'=>[],'lost'=>[],'caption'=>'','detail'=>false];
    $focus = $state['focus'];
    $key = summaryVisibleTrain($state);
    $listPage = $focus ? (int)$state['page'] : 0;
    $management = [];
    if (!$state['available']) {
        $card['status'] = 'موجودی تازه تأیید نشد. بررسی خودکار ادامه دارد.';
    } elseif ($focus && !isset($offers[$focus])) {
        $card['status'] = isset($state['lost'][$focus]) ? implode(' · ',$state['lost'][$focus]) : 'قطار انتخاب‌شده فعلاً با شرایط سفر قابل رزرو نیست.';
    } elseif (!$offers) {
        $card['status'] = 'فعلاً گزینه‌ای مطابق شرایط سفرت قابل رزرو نیست.';
    } else {
        $shown = $key ? [$key=>$offers[$key]] : summaryPage($offers,$state['page'],$prefix.'page:',$nav);
        $card['shown'] = $shown;
        $card['detail'] = (bool)$key;
        $card['caption'] = count($offers).' قطار قابل رزرو';
        if (!$key && count($shown)<count($offers)) {
            $card['caption'] .= '   •   صفحهٔ '.(1+intdiv(array_search(array_key_first($shown),array_keys($offers),true),6));
        }
        if (!$key) {
            foreach ($shown as $code=>$offer) { $rows[] = [['text'=>'رزرو '.summaryLabel($offer),'callback_data'=>$prefix.'pick:'.$code]]; }
        }
        if ($key) {
            [$rows,$management] = summaryBookingRows($trip,$key,$offers[$key],$listPage);
            if ($listPage > 0) {
                return [$card,['inline_keyboard'=>$rows]];
            }
        }
    }
    if ($focus && (!$state['available'] || count($offers) > 1 || !isset($offers[$focus]))) {
        $keys = array_keys($offers);
        $index = array_search($focus,$keys,true);
        $switch = [];
        if ($state['available'] && $index !== false && $index > 0) {
            $switch[] = ['text'=>'قطار قبلی','callback_data'=>$prefix.'pick:'.$keys[$index-1]];
        }
        $switch[] = ['text'=>'همهٔ قطارها','callback_data'=>$prefix.'back'];
        if ($state['available'] && $index !== false && isset($keys[$index+1])) {
            $switch[] = ['text'=>'قطار بعدی','callback_data'=>$prefix.'pick:'.$keys[$index+1]];
        }
        $rows[] = $switch;
    }
    if ($state['available'] && !$focus && $state['lost']) {
        foreach (array_slice($state['lost'],0,3) as $lost) { $card['lost'][] = implode(' · ',$lost); }
    }
    array_push($rows,...$nav);
    $management[] = ['text'=>'تنظیم هشدار','callback_data'=>$prefix.'alert'.($key && isset($offers[$key]) ? ':'.$key : '')];
    $rows[] = $management;
    return [$card,['inline_keyboard'=>$rows]];
}

function retireSummaryKeyboard(SQLite3 $db, array $trip): void
{
    $row = followSql($db,'SELECT message_id FROM retired_trip_messages WHERE trip_id=:id ORDER BY message_id LIMIT 1',
        [':id'=>(int)$trip['id']])->fetchArray(SQLITE3_ASSOC);
    if (!$row) { return; }
    $message = (int)$row['message_id'];
    $ok = sendMessage($trip['chat_id'],'وضعیت تازهٔ این سفر در پیام جدیدتر است.',
        ['inline_keyboard'=>[]],true,null,[],$outcome,$message);
    if ($ok || !empty($outcome['missing_message'])) {
        followSql($db,'DELETE FROM retired_trip_messages WHERE trip_id=:id AND message_id=:message',
            [':id'=>(int)$trip['id'],':message'=>$message]);
    }
}

function deliverSummary(SQLite3 $db, array $trip, array $state, bool $interactive=false): bool
{
    $id = (int)$trip['id'];
    $chat = $trip['chat_id'];
    if (!ticketTripSendAllowed($db,$trip)) { return false; }
    [$card,$keyboard] = summaryView($trip,$state);
    $rich = tripMessagesAreRich($db,$chat);
    [$viewText] = formatTripSummary($trip,$card);
    $hash = hash('sha256',json_encode([$viewText,$keyboard,$rich],JSON_THROW_ON_ERROR));
    $notify = !$interactive && $state['available'] && $state['pending'];
    if (!$notify && $state['signature'] === $hash) {
        retireSummaryKeyboard($db,$trip);
        return true;
    }
    $newOffers = $notify ? array_intersect_key($state['offers'],array_flip($state['pending'])) : [];
    [$text,$richHtml] = formatTripSummary($trip,$card,$newOffers,$state['checked_at']);
    $old = (int)$state['message_id'];
    $edit = $old && !$notify ? $old : null;
    $context = ['kind'=>'trip_summary','trip_id'=>$id];
    $html = $rich ? $richHtml : null;
    $ok = sendMessage($chat,$text,$keyboard,true,null,$context,$outcome,$edit,$html);
    // Only retry another format when Telegram explicitly rejected the request.
    if ($rich && !$ok && in_array($outcome['code'],[400,404],true) && empty($outcome['missing_message'])) {
        followSql($db,'UPDATE trip_message_formats SET confirmed=0 WHERE chat_id=:chat',[':chat'=>(string)$chat]);
        $html = null;
        $ok = sendMessage($chat,$text,$keyboard,true,null,$context,$outcome,$edit);
        $hash = hash('sha256',json_encode([$viewText,$keyboard,false],JSON_THROW_ON_ERROR));
    }
    if (!$ok && $edit && !empty($outcome['missing_message'])) {
        $edit = null;
        $ok = sendMessage($chat,$text,$keyboard,true,null,$context,$outcome,null,$html);
    }
    $message = $edit ?? ($outcome['message_id'] ?? 0);
    if (!$ok || !$message) { return false; }
    followSql($db,"UPDATE trip_summaries SET message_id=:message,signature=:hash,focus=:focus,page=:page,
        pending=CASE WHEN :notify=1 THEN '[]' ELSE pending END WHERE trip_id=:id",
        [':message'=>$message,':hash'=>$hash,':id'=>$id,':focus'=>$state['focus'],':page'=>$state['page'],':notify'=>(int)$notify]);
    retireSummaryKeyboard($db,$trip);
    return true;
}

function handleTripSummaryCallback($chat, int $message, string $data, string $query): void
{
    if (!preg_match('/^ts:(\d+):(detail|summary|back|page|pick|book|lists|listpage|alert)(?::([a-f0-9]+))?(?::(\d+))?$/D',$data,$m)) {
        answerCallbackQuery($query,'دکمه معتبر نیست.'); return;
    }
    $db = initDatabase();
    $id = (int)$m[1];
    $token = null;
    $answered = false;
    try {
        $trip = ownedFollowTrip($db,$id,(string)$chat);
        if (!ticketTripSendAllowed($db,$trip)) { throw new RuntimeException('پایش این سفر فعال نیست.'); }
        $token = claimTicketTripRun($db,$id);
        if (!$token) { throw new RuntimeException('بررسی سفر در جریان است؛ چند لحظه دیگر دوباره بزن.'); }
        $state = tripSummaryState($db,$id);
        $action = $m[2];
        if ($action === 'summary' || $action === 'detail') {
            $detailed = (int)($action === 'detail');
            followSql($db,'UPDATE user_trips SET detailed_alerts=:mode, follow_revision=follow_revision+1
                WHERE id=:id AND chat_id=:chat AND detailed_alerts!=:mode',
                [':mode'=>$detailed,':id'=>$id,':chat'=>(string)$chat]);
            if ($db->changes()) {
                followSql($db,'DELETE FROM train_follow_delivery WHERE trip_id=:id',[':id'=>$id]);
                followSql($db,"UPDATE trip_summaries SET signature='', offers='{}',lost='{}',pending='[]',focus='',page=0 WHERE trip_id=:id",[':id'=>$id]);
            }
            answerCallbackQuery($query,$detailed ? 'اعلان همهٔ تغییرات روشن شد.' : 'خلاصهٔ سفر روشن شد.');
            if ($detailed && $state['message_id']) {
                sendMessage($chat,'برای این سفر اعلان همهٔ تغییرات فعال است.',
                    ['inline_keyboard'=>[[['text'=>'بازگشت به خلاصهٔ سفر','callback_data'=>"ts:$id:summary"]]]],true,null,[],$outcome,$state['message_id']);
            }
            return;
        }
        if ($trip['detailed_alerts'] || (int)$state['message_id'] !== $message) {
            throw new RuntimeException('از جدیدترین پیام این سفر استفاده کن.');
        }
        $key = $m[3] ?? '';
        $visible = summaryVisibleTrain($state);
        if ($action === 'alert') {
            if ($key !== '' && ($visible !== $key || !isset($state['offers'][$key]))) {
                throw new RuntimeException('تنظیمات را از دکمهٔ قطار فعلی باز کن.');
            }
            answerCallbackQuery($query,'');
            $answered = true;
            showTrainFollowPicker($chat,$id,$state['offers'][$key] ?? null);
            return;
        }
        if ($action === 'book') {
            if (!$state['available'] || $visible !== $key || !isset($state['offers'][$key],$m[4])) {
                throw new RuntimeException('برای رزرو از دکمه‌های قطار فعلی استفاده کن.');
            }
            answerCallbackQuery($query,'در حال بررسی ظرفیت برای لیست شما');
            $answered = true;
            $tickets = trainSearchTickets(requestTicketSearch(TicketSearchBatch::payload($trip)));
            if ($tickets === null) { throw new RuntimeException('موجودی تازه تأیید نشد. لطفاً دوباره تلاش کن.'); }
            $fresh = summaryOffers($trip,$tickets)[$key] ?? null;
            $lists = array_column(listTravelerLists($chat),null,'id');
            $list = $lists[(int)$m[4]] ?? null;
            if (!$list || !$list['member_count']) { throw new RuntimeException('این لیست مسافر ندارد یا حذف شده است.'); }
            if (!$fresh || ($list['seat_count'] ?? $list['member_count']) > $fresh['seats']) {
                publishTripSummary($db,$trip,$tickets);
                $remaining = 0;
                foreach ($tickets as $ticket) {
                    if (str_starts_with(trainFollowKey($ticket),$key) && ticketMatchesLocalFilters($ticket,$trip)) {
                        $remaining = max($remaining,ticketAvailableSeats($ticket));
                    }
                }
                throw new RuntimeException("طبق شرایط این سفر ظرفیت کافی نیست. تعداد صندلی در آخرین بررسی: $remaining");
            }
            if (!ticketTripSendAllowed($db,$trip)) { throw new RuntimeException('تنظیمات سفر تغییر کرده است.'); }
            // Telegram may retry a webhook after the booking request has already started.
            $db->exec('CREATE TABLE IF NOT EXISTS summary_booking_clicks (query_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)');
            followSql($db,'DELETE FROM summary_booking_clicks WHERE created_at<:expiry',[':expiry'=>time()-7*86400]);
            followSql($db,'INSERT OR IGNORE INTO summary_booking_clicks VALUES(:query,:now)',[':query'=>$query,':now'=>time()]);
            if (!$db->changes()) { return; }
            handleListReservation(ticketReservationCallback($db,(string)$chat,(int)$list['id'],$fresh['id'],(int)$trip['coupe']),$chat);
            return;
        }
        if ($action === 'pick' && (!$state['available'] || !isset($state['offers'][$key]))) { throw new RuntimeException('قطار دیگر قابل انتخاب نیست.'); }
        if ($action === 'page' && (!ctype_digit($key) || $state['focus'])) { throw new RuntimeException('صفحه معتبر نیست.'); }
        if (in_array($action,['lists','listpage'],true)
            && (!$state['available'] || $visible !== $key || !isset($state['offers'][$key])
                || ($action === 'listpage' && (!$state['focus'] || !(int)$state['page'] || !isset($m[4]))))) {
            throw new RuntimeException('لیست‌ها را از دکمهٔ قطار فعلی باز کن.');
        }
        $focus = match($action) { 'back'=>'', 'pick','lists','listpage'=>$key, default=>$state['focus'] };
        // Overview pages are zero-based. A focused train uses zero for its card and positive pages for its list picker.
        $page = match($action) { 'page'=>(int)$key, 'lists'=>1, 'listpage'=>1+(int)$m[4], default=>0 };
        answerCallbackQuery($query,'');
        $answered = true;
        if (!deliverSummary($db,$trip,array_replace($state,['focus'=>$focus,'page'=>$page]),true)) {
            throw new RuntimeException('ویرایش پیام انجام نشد. دوباره تلاش کن.');
        }
    } catch (Throwable $error) {
        $reason = $error instanceof RuntimeException && preg_match('/[\x{0600}-\x{06ff}]/u',$error->getMessage())
            ? $error->getMessage() : 'انجام درخواست ممکن نشد. دوباره تلاش کن.';
        if ($answered) { sendMessage($chat,$reason,null,true,null); }
        else { answerCallbackQuery($query,$reason,true); }
    } finally {
        if ($token) { completeTicketTripRun($db,$id,$token); }
    }
}

function publishTripSummary(SQLite3 $db, array $trip, ?array $tickets, ?int $checkedAt=null): void
{
    $id = (int)$trip['id'];
    $state = tripSummaryState($db,$id);
    $offers = $state['offers'];
    $pending = $state['pending'];
    if ($tickets !== null) {
        $offers = summaryOffers($trip,$tickets);
        $removed = array_diff_key($state['offers'],$offers);
        $state['lost'] = array_diff_key($state['lost'],$offers);
        foreach ($removed as $key=>$offer) { $state['lost'][$key] = [summaryLabel($offer),'']; }
        if ($state['lost']) {
            $present = [];
            foreach ($tickets as $ticket) {
                $key = substr(trainFollowKey($ticket),0,20);
                $present[$key] = max($present[$key] ?? 0,ticketAvailableSeats($ticket));
            }
            foreach ($state['lost'] as $key=>$entry) {
                $reason = !isset($present[$key]) ? 'در فهرست فروشنده دیده نشد'
                    : ($present[$key] < $trip['count'] ? $present[$key].' صندلی باقی مانده' : 'دیگر مطابق فیلترهای سفر نیست');
                $state['lost'][$key] = [$entry[0],$reason];
            }
        }
        $pending = array_values(array_intersect($pending,array_keys($offers)));
        $previousMax = max(array_merge([0],array_column($state['offers'],'seats')));
        foreach ($offers as $key=>$offer) {
            $old = $state['offers'][$key] ?? null;
            if ((!$old && (!$state['offers'] || tripFollowMode($trip)==='selected'))
                || (($old['seats'] ?? $previousMax) < $trip['count'] && $offer['seats'] >= $trip['count'])) {
                $pending[] = $key;
            }
        }
        // Replacing all previously usable choices is also a fresh opportunity.
        if ($offers && !array_intersect_key($offers,$state['offers'])) { $pending[] = array_key_first($offers); }
        $state['checked_at'] = $checkedAt ?? time();
    }
    $state['offers'] = $offers;
    $state['available'] = $tickets !== null;
    $state['pending'] = array_values(array_unique($pending));
    followSql($db,'UPDATE trip_summaries SET offers=:offers,lost=:lost,pending=:pending,available=:ok,checked_at=:at WHERE trip_id=:id',
        [':offers'=>json_encode($offers,JSON_THROW_ON_ERROR),':pending'=>json_encode($state['pending'],JSON_THROW_ON_ERROR),
        ':lost'=>json_encode($state['lost'],JSON_THROW_ON_ERROR),':ok'=>(int)$state['available'],':at'=>$state['checked_at'],':id'=>$id]);
    $ok = deliverSummary($db,$trip,$state);
    $count = $state['available'] ? count($offers) : 0;
    recordTicketPoll($db,$trip,$state['available'],$count,$ok && $state['available'] ? count($state['pending']) : 0,
        $ok ? 0 : 1,$ok ? max(0,$count-count($state['pending'])) : 0);
}
