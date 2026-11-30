(function () {
  'use strict';
  const baleApp=window.Bale?.WebApp;
  const C=window.TrainCalendar, webApp=baleApp??window.Telegram?.WebApp, $=id=>document.getElementById(id);
  const platformName=baleApp?'بله':'تلگرام';
  const fa=n=>String(n).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
  const en=s=>String(s).replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)>1775?c.charCodeAt(0)-1776:c.charCodeAt(0)-1632));
  const norm=s=>en(s).normalize('NFC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[ـ\u064B-\u065F\s‌‍]/g,'').toLowerCase();
  const months=['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
  const weekdays=['شنبه','یکشنبه','دوشنبه','سه‌شنبه','چهارشنبه','پنجشنبه','جمعه'];
  let boot, bootAt=0, today, todayDate, month, year, step=1, view='create', count=1, cityTarget, busy=false, editTrip=null, createdTrip=null, deletingTrip=null;
  let calendarDate='';
  const quickDates=[];
  let initialCheckRun=0;
  const tripsScreen={view:'trips',section:'trips',scrollTop:0};
  let activeSection='create', createReturn=tripsScreen, alertsReturn=tripsScreen, reviewingRoute=false, draftFields={};
  let hasShownView=false;
  const motion=window.TrainMotion;
  let people=null;
  const modalIds=['delete-dialog','time-dialog','date-dialog','city-dialog'];
  let completionTimer;
  let clockSide='from',clockDraft={from:'00:00',to:'24:00'},clockOpener='open-time-from',savingLabel=null;
  const draftFieldIds=['time-from','time-to','min-price','max-price','companies'];
  let draft={origin:'',destination:'',date:'',count:1,type:0,coupe:false,allow_partial_capacity:false,search_filters:{}}, requestId='', lockedPayload=null;
  let catalog=null, mode='all', selected=new Set(), excluded=new Set(), alertDirty=false, preferencesDirty=false, pendingAlertOperation=null, alertSaveStatus='saved', alertSyncUnknown=false;
  let trainFilter='all';
  const trainControls=new Map();
  const viewport=window.visualViewport;
  if(viewport)trackKeyboard();
  function trackKeyboard(){
    const root=document.documentElement, touch=window.matchMedia('(any-pointer: coarse)');
    const editableTypes=new Set(['text','search','tel','email','number','password','url','textarea']);
    let layoutWidth=window.innerWidth, restingHeight=window.innerHeight, frame=0, reveal=false;
    function syncKeyboard(){
      frame=0;
      const shouldReveal=reveal;
      reveal=false;
      const field=document.activeElement, editing=editableTypes.has(field?.type)&&!field.readOnly&&!field.disabled;
      const layoutHeight=window.innerHeight;
      if(window.innerWidth!==layoutWidth){
        layoutWidth=window.innerWidth;
        restingHeight=layoutHeight;
      }else restingHeight=Math.max(restingHeight,layoutHeight);
      const overlay=Math.max(0,layoutHeight-viewport.height);
      const resized=touch.matches&&(editing||root.dataset.keyboardOpen==='true')&&restingHeight-layoutHeight>120;
      const keyboard=Math.abs(viewport.scale-1)<.02&&(overlay>120||resized);
      if(!keyboard){
        if(!editing&&overlay<120)restingHeight=layoutHeight;
        delete root.dataset.keyboardOpen;
        for(const name of ['--visual-height','--keyboard-offset','--keyboard-space'])root.style.removeProperty(name);
        return;
      }
      root.dataset.keyboardOpen='true';
      root.style.setProperty('--visual-height',viewport.height+'px');
      root.style.setProperty('--keyboard-offset',Math.max(0,overlay-viewport.offsetTop)+'px');
      root.style.setProperty('--keyboard-space',overlay+'px');
      if(shouldReveal&&editing)keepFieldVisible(field);
    }
    function keepFieldVisible(field){
      const region=field.closest('.dialog-scroll');
      if(!region&&field.closest('dialog'))return; // The city search stays above its scrolling results.
      const area=region?.getBoundingClientRect(), bounds=field.getBoundingClientRect();
      const top=Math.max(viewport.offsetTop,area?.top??0)+8;
      const bottom=Math.min(viewport.offsetTop+viewport.height,area?.bottom??Infinity)-8;
      if(bottom-top<bounds.height)return;
      const shift=Math.max(0,bounds.bottom-bottom)||Math.min(0,bounds.top-top);
      if(Math.abs(shift)<1)return;
      if(region)region.scrollTop+=shift;
      else window.scrollBy({top:shift});
    }
    function queue(event){
      // Let manual scrolling move the page freely while an input remains focused.
      reveal=reveal||event.type!=='scroll';
      if(!frame)frame=window.requestAnimationFrame(syncKeyboard);
    }
    viewport.addEventListener('resize',queue);
    viewport.addEventListener('scroll',queue);
    window.addEventListener('resize',queue);
    for(const event of ['focusin','focusout','input'])document.addEventListener(event,queue);
  }
  const modeLabel=trip=>trip.mode==='except'&&Number.isInteger(trip.excluded_count)?fa(trip.excluded_count)+' قطار خاموش'
    :trip.mode==='selected'&&Number.isInteger(trip.selected_count)?fa(trip.selected_count)+' قطار انتخابی'
    :({all:'همه روشن',except:'چند قطار خاموش',selected:'قطارهای انتخابی',none:'هشدار خاموش'}[trip.mode]||'همه روشن');
  let theme=webApp?.colorScheme||(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
  try{theme=localStorage.getItem('hamsafar-theme')||theme;}catch(_){}if(!['light','dark'].includes(theme))theme='light';
  function applyTheme(){document.documentElement.dataset.theme=theme;webApp?.setHeaderColor?.(theme==='dark'?'#202329':'#ffffff');webApp?.setBackgroundColor?.(theme==='dark'?'#202329':'#ffffff');}
  applyTheme();$('theme-toggle').onclick=()=>{theme=theme==='dark'?'light':'dark';applyTheme();try{localStorage.setItem('hamsafar-theme',theme);}catch(_){}};
  function notice(text,error=false){if(error)showCompletion();$('notice').textContent=text;$('notice').className='notice'+(error?' error':'');$('notice').hidden=!text;}
  function showCompletion(text=''){
    clearTimeout(completionTimer);
    const message=$('completion-notice');
    message.textContent=text;
    if(!text){delete message.dataset.visible;return;}
    message.dataset.visible='true';
    completionTimer=setTimeout(()=>{
      delete message.dataset.visible;
      completionTimer=setTimeout(showCompletion,180);
    },4000);
  }
  function formError(text){$('form-error').textContent=text;$('form-error').hidden=!text;if(text)$('form-error').scrollIntoView({block:'nearest'});}
  function setBusy(value,scope='main'){
    busy=value;$('main').inert=value&&scope==='main';$('main').setAttribute('aria-busy',String(value));
    if(value&&scope==='main'&&view==='create'){if(savingLabel===null)savingLabel=$('continue').textContent;$('continue').textContent='در حال ذخیره…';$('continue').setAttribute('aria-busy','true');}
    if(!value&&savingLabel!==null){$('continue').textContent=savingLabel;savingLabel=null;$('continue').setAttribute('aria-busy','false');}
    document.querySelectorAll('#continue,#save-alerts,#refresh-trains').forEach(b=>b.disabled=value);document.querySelectorAll('.train-control input,[name=alert-mode]').forEach(input=>input.disabled=value);document.querySelectorAll('[data-nav]').forEach(b=>b.disabled=value);
  }
  async function api(action,extra={}){
    if(!webApp?.initData)throw new Error('برای ورود امن، مینی‌اپ را از دکمهٔ داخل ربات باز کن.');
    const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),40000);
    try{
      const response=await fetch(new URL('telegram-app.php?api=1',location.href),{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',signal:controller.signal,body:JSON.stringify({action,init_data:webApp.initData,...extra})});
      const result=await response.json();
      if(!response.ok||!result.ok){const error=new Error(result.error||'ارتباط برقرار نشد؛ دوباره تلاش کن.');error.status=response.status;throw error;}
      return result.data;
    }catch(error){if(error.name==='AbortError')throw new Error('پاسخ سرور طول کشید؛ دوباره تلاش کن. اطلاعاتت محفوظ است.');throw error;}finally{clearTimeout(timer);}
  }
  function cityName(code){return boot.cities.find(c=>c.code===code)?.text||'انتخاب شهر';}
  function dateText(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return fa(value);const [y,m,d]=value.split('-').map(Number);return `${fa(d)} ${months[m-1]} ${fa(y)}`;}
  function fullDate(value){
    const [y,m,d]=value.split('-').map(Number);
    const day=C.month(y,m)[d-1];
    return day?weekdays[day.weekday]+'، '+dateText(value):dateText(value);
  }
  function routeText(trip=draft){if(trip.route)return trip.route_title;return `${cityName(trip.origin)} به ${cityName(trip.destination)}`;}
  function storageKey(){return 'hamsafar-draft-v1-'+(baleApp?'bale-':'')+boot.user_id;}
  function persist(){if(editTrip)return;try{sessionStorage.setItem(storageKey(),JSON.stringify({draft,requestId,lockedPayload,fields:draftFields}));}catch(_){} }
  function restore(){try{const state=JSON.parse(sessionStorage.getItem(storageKey()));if(state?.draft&&typeof state.draft==='object'){
    const t=state.draft;if(boot.cities.some(c=>c.code===t.origin))draft.origin=t.origin;if(boot.cities.some(c=>c.code===t.destination))draft.destination=t.destination;
    if(typeof t.date==='string'&&t.date>=today&&/^\d{4}-\d{2}-\d{2}$/.test(t.date))draft.date=t.date;
    if(Number.isInteger(t.count)&&t.count>=1&&t.count<=12)draft.count=t.count;if([0,1,2].includes(t.type))draft.type=t.type;
    draft.coupe=t.coupe===true;draft.allow_partial_capacity=t.allow_partial_capacity===true;if(t.search_filters&&typeof t.search_filters==='object')draft.search_filters=t.search_filters;
    if(typeof state.requestId==='string')requestId=state.requestId;if(typeof state.lockedPayload==='string')lockedPayload=state.lockedPayload;
    for(const id of draftFieldIds){if(typeof state.fields?.[id]==='string'&&state.fields[id].length<=300)draftFields[id]=state.fields[id];}
  }}catch(_){} }
  function rememberDraftFields(){
    if(editTrip)return;
    draftFields=Object.fromEntries(draftFieldIds.map(id=>[id,$(id).value]));
    Object.assign(draft,{count,type:Number(document.querySelector('[name=quota]:checked').value),coupe:$('coupe').checked,allow_partial_capacity:$('partial').checked});
    try{draft.search_filters=readFilters();}catch(_){}persist();
  }
  function fillDraftFields(){fillFields(draft);for(const [id,value] of Object.entries(draftFields))$(id).value=value;renderTimeFields();}
  function currentScreen(){return {view,section:activeSection,scrollTop:window.scrollY||0};}
  function returnLabel(screen){
    if(screen.view==='success')return 'بازگشت به نتیجهٔ ثبت';
    if(screen.view==='people')return 'بازگشت به مسافران';
    if(screen.view==='alerts')return 'بازگشت به هشدار قطارها';
    return screen.section==='alerts'?'بازگشت به انتخاب سفر':'بازگشت به سفرها';
  }
  function inAlertPicker(){return view==='trips'&&activeSection==='alerts';}
  function returnTo(screen){
    if(!showView(screen.view,screen.section,screen.scrollTop))return;
    if(view==='people')people?.resume();
    if(view==='alerts'&&catalog&&!$('alert-controls').hidden)renderTrains();
  }
  function syncBack(){
    let label=null;
    if(view==='people')label=people?.getBackLabel();
    else if(view==='create')label=reviewingRoute?'بازگشت به مرور سفر':!editTrip&&step>1?'مرحلهٔ قبل':returnLabel(createReturn);
    else if(view==='success'||inAlertPicker())label=returnLabel(tripsScreen);
    $('page-navigation').hidden=!boot||!label;
    $('page-back-label').textContent=label||'';
    $('alerts-back').textContent=$('notification-report').hidden?returnLabel(alertsReturn):'بازگشت به قطارها';
    const hasDialog=modalIds.some(id=>$(id).open)||(view==='people'&&$('people-delete-dialog').open);
    if(boot&&(label||view==='alerts'||hasDialog))webApp?.BackButton?.show?.();else webApp?.BackButton?.hide?.();
  }
  function closeDialog(id){
    if(busy)return;
    $(id).close();
    if(id==='delete-dialog')deletingTrip=null;
    else $(id==='city-dialog'?cityTarget:id==='date-dialog'?'open-calendar':clockOpener).focus({preventScroll:true});
    syncBack();
  }
  function closeDiagnostics(){
    $('notification-report').hidden=true;$('diagnostics-hint').hidden=true;$('close-diagnostics').hidden=true;
    $('notification-diagnostics').focus({preventScroll:true});syncBack();
  }
  function goBack(){
    if(!boot||busy)return;
    const dialog=modalIds.find(id=>$(id).open);
    if(dialog){closeDialog(dialog);return;}
    if(view==='alerts'&&!$('notification-report').hidden){closeDiagnostics();return;}
    if(view==='people'){people?.back();return;}
    if(view==='create'&&reviewingRoute){
      syncToday();
      if(draft.date)setStep(3);
      else{reviewingRoute=false;setStep(1);formError('روز حرکت را دوباره انتخاب کن؛ تاریخ قبلی گذشته است.');}
      return;
    }
    if(view==='create'&&!editTrip&&step>1){if(step===2)rememberDraftFields();setStep(step-1);return;}
    if(view==='alerts'){returnTo(alertsReturn);return;}
    if(view==='create'){returnTo(createReturn);return;}
    if(view==='success'||inAlertPicker())returnTo(tripsScreen);
  }
  function markClose(){if(webApp?.enableClosingConfirmation){alertDirty||preferencesDirty||people?.isDirty()?webApp.enableClosingConfirmation():webApp.disableClosingConfirmation?.();}}
  function mayLeave(){return !alertDirty||window.confirm('ثبت تغییر آخر تأیید نشده است. خارج می‌شوی؟');}
  function showView(next,section=next,scrollTop=0){
    if(busy)return false;if(view==='alerts'&&next!=='alerts'&&!mayLeave())return false;
    if(view==='people'&&next!=='people'&&people&&!people.canLeave())return false;
    if(view==='create'&&editTrip&&preferencesDirty&&!window.confirm('ترجیحات سفر ذخیره نشده است. بدون ذخیره خارج می‌شوی؟'))return false;
    if(view==='create'&&next!=='create'&&!editTrip&&step===2)rememberDraftFields();
    if(view==='create'&&next!=='create')editTrip=null;
    const previousView=view,previousSection=activeSection;
    preferencesDirty=false;
    alertDirty=false;pendingAlertOperation=null;alertSaveStatus='saved';markClose();view=next;document.documentElement.dataset.view=next;notice('');showCompletion();
    ['create','trips','alerts','success','people'].forEach(v=>$(v+'-view').hidden=v!==next);
    activeSection=section==='success'?'create':section;
    if(inAlertPicker())showAlertPickerNotice();
    document.querySelectorAll('[data-nav]').forEach(b=>{b.classList.toggle('active',b.dataset.nav===activeSection);b.setAttribute('aria-current',b.dataset.nav===activeSection?'page':'false');});
    motion?.sync();syncBack();
    if(!hasShownView||previousView!==next||previousSection!==activeSection){
      if(hasShownView&&previousView!==next)motion?.enter($(next+'-view'));
      window.scrollTo({top:scrollTop});
      const title=$(next+'-title')||document.querySelector('#success-view h1');title?.focus({preventScroll:true});
    }
    hasShownView=true;return true;
  }
  function setStep(value){const previous=step;step=value;if(step!==1)reviewingRoute=false;[1,2,3].forEach(n=>{$('step-'+n).hidden=n!==step;const item=document.querySelector(`[data-step="${n}"]`);item.classList.toggle('active',n<=step);if(n===step)item.setAttribute('aria-current','step');else item.removeAttribute('aria-current');});
    motion?.sync();if(hasShownView&&previous!==step)motion?.enter($('step-'+step));
    syncBack();$('continue').textContent=editTrip?'ذخیرهٔ ترجیحات':step===2||reviewingRoute?'مرور سفر':step===1?'ادامه':'ثبت سفر';
    $('create-title').textContent=editTrip?'تنظیمات سفر':step===1?'سفر جدید':step===2?'ترجیحات سفر':'مرور و ثبت';
    $('create-intro').textContent=editTrip?'تنظیمات برای همین مسیر و تاریخ اعمال می‌شوند.':step===1?'مسیر و تاریخ سفر را مشخص کن.':step===2?'شرایط بلیط مناسب سفرت را مشخص کن.':'جزئیات را بررسی و سفر را ثبت کن.';
    $('route-strip').textContent=`${editTrip?routeText(editTrip):routeText()} · ${dateText(editTrip?.date||draft.date)}`;
    formError('');if(step===3)renderReview();
    if(view==='create'&&previous!==step){window.scrollTo({top:0});$('create-title').focus({preventScroll:true});}
  }
  function paintCalendarSelection(){
    const valid=!!calendarDate&&calendarDate>=today;
    for(const button of $('calendar-days').children){
      if(button.dataset.date)button.setAttribute('aria-pressed',String(valid&&button.dataset.date===calendarDate));
    }
    $('date-caption').textContent=valid?fullDate(calendarDate):'روز حرکت را انتخاب کن';
    $('date-caption').dataset.selected=String(valid);
    $('apply-date').disabled=!valid;
  }
  function renderCalendar(){
    const list=$('calendar-days'), days=C.month(year,month), cells=[];
    $('month-title').textContent=`${months[month-1]} ${fa(year)}`;
    for(let i=0;i<days[0].weekday;i++)cells.push(document.createElement('span'));
    for(const day of days){
      const button=document.createElement('button');
      button.type='button';button.textContent=fa(day.day);button.dataset.date=day.key;button.disabled=day.key<today;
      button.setAttribute('aria-label',weekdays[day.weekday]+'، '+dateText(day.key)+(day.key===today?'، امروز':''));
      if(day.key===today)button.setAttribute('aria-current','date');
      button.onclick=()=>{calendarDate=day.key;paintCalendarSelection();};
      cells.push(button);
    }
    while(cells.length<42)cells.push(document.createElement('span'));
    list.replaceChildren(...cells);
    $('previous-month').setAttribute('aria-disabled',String(year===Number(today.slice(0,4))&&month===Number(today.slice(5,7))));
    $('next-month').setAttribute('aria-disabled',String(year>=Number(today.slice(0,4))+2));
    paintCalendarSelection();
  }
  function renderChosenDate(){
    $('selected-date').textContent=draft.date?fullDate(draft.date):'انتخاب از تقویم شمسی';
    $('open-calendar').dataset.selected=String(!!draft.date);
    for(const button of quickDates)button.setAttribute('aria-pressed',String(button.dataset.quick===draft.date));
  }
  function selectDate(value){
    draft.date=value;
    persist();
    renderChosenDate();
  }
  function quickDate(offset){return C.key(C.parts(new Date(todayDate.getTime()+offset*C.dayMs)));}
  function renderQuick(){
    [0,1,7].forEach((offset,i)=>{
      if(!quickDates[i]){
        const button=document.createElement('button');
        button.type='button';button.textContent=['امروز','فردا','هفتهٔ بعد'][i];
        button.onclick=()=>{syncToday();selectDate(quickDate(offset));};
        quickDates.push(button);$('quick-dates').append(button);
      }
      const button=quickDates[i];
      button.dataset.quick=quickDate(offset);
      button.setAttribute('aria-label',button.textContent+'، '+fullDate(button.dataset.quick));
    });
    renderChosenDate();
  }
  function syncToday(){
    if(!boot||!Number.isInteger(boot.server_time))return;
    const now=new Date(boot.server_time*1000+Math.max(0,Date.now()-bootAt));
    const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
    const date=new Date(`${p.year}-${p.month}-${p.day}T12:00:00Z`),key=C.key(C.parts(date));if(key===today)return;
    today=key;todayDate=date;if(draft.date&&draft.date<today){selectDate('');notice('روز عوض شده است؛ تاریخ حرکت را دوباره انتخاب کن.');}
    if(`${year}-${String(month).padStart(2,'0')}`<today.slice(0,7))[year,month]=today.split('-').map(Number);
    renderQuick();renderCalendar();
  }
  function changeMonth(delta){
    if($(delta<0?'previous-month':'next-month').getAttribute('aria-disabled')==='true')return;
    month+=delta;if(month===13){month=1;year++;}if(month===0){month=12;year--;}renderCalendar();
    $('calendar-scroll').scrollTop=0;
  }
  function renderCities(){
    const search=$('city-search').value,query=norm(search),other=draft[cityTarget==='origin'?'destination':'origin'];
    const list=$('city-list'),active=draft[cityTarget];
    const cities=boot.cities.filter(city=>norm(city.text).includes(query));
    cities.sort((a,b)=>Number(norm(b.text).startsWith(query))-Number(norm(a.text).startsWith(query))
      ||(!query?Number(b.code===active)-Number(a.code===active):0));
    const rows=cities.map(city=>{
      const row=document.createElement('button');
      row.type='button';row.textContent=city.text;row.disabled=city.code===other;
      row.setAttribute('aria-pressed',String(city.code===active));
      if(row.disabled){
        const description=document.createElement('small');
        description.textContent=cityTarget==='origin'?'مقصد فعلی':'مبدأ فعلی';
        row.append(description);
      }
      row.onclick=()=>{draft[cityTarget]=city.code;persist();renderStations();closeDialog('city-dialog');};
      return row;
    });
    list.replaceChildren(...rows);
    list.scrollTop=0;
    $('city-empty').hidden=!!rows.length;
    $('clear-city-search').hidden=!search;
  }
  function openCity(target){
    cityTarget=target;
    $('city-title').textContent=target==='origin'?'انتخاب مبدأ':'انتخاب مقصد';
    $('city-search').value='';
    renderCities();
    $('city-dialog').showModal();
    syncBack();
  }
  function renderStations(){
    for(const target of ['origin','destination']){
      $(target+'-name').textContent=draft[target]?cityName(draft[target]):target==='origin'?'انتخاب شهر مبدأ':'انتخاب شهر مقصد';
      $(target).dataset.selected=String(!!draft[target]);
    }
  }
  function renderCount(){$('count').textContent=fa(count);$('minus').disabled=count<=1||!!editTrip;$('plus').disabled=count>=12||!!editTrip;}
  function fillFields(trip){count=trip.count;renderCount();$('partial').checked=trip.allow_partial_capacity;$('coupe').checked=trip.coupe;
    document.querySelectorAll('[name=quota]').forEach(i=>{i.checked=Number(i.value)===trip.type;i.disabled=!!editTrip;});$('coupe').disabled=!!editTrip;
    const f=trip.search_filters||{};document.querySelectorAll('[name=train-type]').forEach(i=>i.checked=(f.train_types||[]).includes(i.value));
    $('time-from').value=f.departure_from||'';$('time-to').value=f.departure_to||'';$('min-price').value=f.min_price===undefined?'':fa(f.min_price);$('max-price').value=f.max_price===undefined?'':fa(f.max_price);$('companies').value=(f.companies||[]).join('، ');
    renderTimeFields();
    $('advanced').open=Object.keys(f).length>0;
  }
  function readFilters(){const f={},types=[...document.querySelectorAll('[name=train-type]:checked')].map(i=>i.value);if(types.length)f.train_types=types;
    const from=en($('time-from').value),to=en($('time-to').value);if(from||to){if(!from||!to)throw new Error('ابتدا و انتهای بازهٔ ساعت را مشخص کن.');if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(from)||!/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(to))throw new Error('بازهٔ ساعت معتبر انتخاب کن.');f.departure_from=from;f.departure_to=to;}
    for(const [id,key] of [['min-price','min_price'],['max-price','max_price']]){const text=en($(id).value).trim();if(text){const grouped=text.replace(/[,٬]/g,'');if(!/^\d{1,12}$/.test(grouped)||grouped!==text&&!/^\d{1,3}(?:[,٬]\d{3})+$/.test(text))throw new Error('قیمت را به تومان و فقط با عدد وارد کن.');f[key]=Number(grouped);}}
    if(f.min_price!==undefined&&f.max_price!==undefined&&f.min_price>f.max_price)throw new Error('حداقل قیمت نباید از حداکثر بیشتر باشد.');
    const companies=$('companies').value.split(/[،,\n]/).map(s=>s.trim()).filter(Boolean);if(companies.length>12)throw new Error('حداکثر ۱۲ شرکت انتخاب کن.');if(companies.length)f.companies=companies;return f;
  }
  function renderTimeFields(){
    for(const side of ['from','to']){const value=$('time-'+side).value,button=$('open-time-'+side);button.dataset.empty=String(!value);$('time-'+side+'-display').textContent=value?fa(value):'بدون محدودیت';}
  }
  function clockSummary(){
    $('time-draft-from').textContent=fa(clockDraft.from);$('time-draft-to').textContent=fa(clockDraft.to);
    const minutes=value=>Number(value.slice(0,2))*60+Number(value.slice(3)),from=minutes(clockDraft.from),to=minutes(clockDraft.to);
    $('time-range-note').textContent=from===to||to-from===1440?'همهٔ ساعت‌های روز؛ بازهٔ ۲۴ساعته':from>to?'بازهٔ شبانه؛ دو سوی نیمه‌شب در تاریخ همین سفر.':'حرکت از '+fa(clockDraft.from)+' تا قبل از '+fa(clockDraft.to);
    ['00','15','30','45'].forEach(value=>$('minute-'+value).setAttribute('aria-pressed',String(clockDraft[clockSide].slice(3)===value)));
  }
  function paintClock(){
    const [hour,minute]=clockDraft[clockSide].split(':');$('clock-hour').value=fa(hour);$('clock-minute').value=fa(minute);
    $('time-side-from').setAttribute('aria-pressed',String(clockSide==='from'));$('time-side-to').setAttribute('aria-pressed',String(clockSide==='to'));
    $('time-editing-label').textContent=clockSide==='from'?'تنظیم ساعت شروع':'تنظیم ساعت پایان';$('clock-error').hidden=true;clockSummary();motion?.sync();
  }
  function readClock(showError=true){
    const hour=en($('clock-hour').value).trim(),minute=en($('clock-minute').value).trim(),max=clockSide==='to'?24:23;
    const badHour=!/^\d{1,2}$/.test(hour)||Number(hour)>max,badMinute=!/^\d{1,2}$/.test(minute)||Number(minute)>59||(Number(hour)===24&&Number(minute)!==0);
    if(badHour||badMinute){if(showError){$('clock-error').textContent=badHour?'ساعت را بین ۰ و '+fa(max)+' وارد کن.':Number(hour)===24?'ساعت ۲۴ فقط با دقیقهٔ ۰۰، برای پایان روز است.':'دقیقه را بین ۰ و ۵۹ وارد کن.';$('clock-error').hidden=false;$(badHour?'clock-hour':'clock-minute').focus();}return false;}
    clockDraft[clockSide]=hour.padStart(2,'0')+':'+minute.padStart(2,'0');$('clock-error').hidden=true;clockSummary();return true;
  }
  function openClock(side){
    if(busy)return;clockSide=side;clockOpener='open-time-'+side;
    const from=en($('time-from').value),to=en($('time-to').value);
    clockDraft={from:/^([01]\d|2[0-3]):[0-5]\d$/.test(from)?from:'00:00',to:/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(to)?to:'24:00'};
    paintClock();$('time-dialog').showModal();$('time-scroll').scrollTop=0;syncBack();motion?.sync();$('time-side-'+side).focus({preventScroll:true});
  }
  function switchClock(side){if(readClock()){clockSide=side;paintClock();}}
  function adjustClock(unit,amount){
    if(!readClock())return;let [hour,minute]=clockDraft[clockSide].split(':').map(Number);
    if(unit==='hour'){const size=clockSide==='to'?25:24;hour=(hour+amount+size)%size;if(hour===24)minute=0;}
    else{const total=(hour*60+minute+amount+1440)%1440;hour=Math.floor(total/60);minute=total%60;}
    clockDraft[clockSide]=String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0');paintClock();
  }
  function applyClock(clear=false){
    if(!clear&&!readClock())return;
    const unrestricted=clear||clockDraft.from===clockDraft.to||(clockDraft.from==='00:00'&&clockDraft.to==='24:00');
    const from=unrestricted?'':clockDraft.from,to=unrestricted?'':clockDraft.to,changed=$('time-from').value!==from||$('time-to').value!==to;
    $('time-from').value=from;$('time-to').value=to;renderTimeFields();
    if(changed){if(editTrip){preferencesDirty=true;markClose();}else rememberDraftFields();}closeDialog('time-dialog');
  }
  function readPreferences(){return {count,type:Number(document.querySelector('[name=quota]:checked').value),coupe:$('coupe').checked,allow_partial_capacity:$('partial').checked,search_filters:readFilters()};}
  function renderReview(){const filters=draft.search_filters,rows=[['تاریخ حرکت',fullDate(draft.date)],['صندلی مورد نیاز',fa(draft.count)+' نفر'],['سهمیه',['عادی','ویژه برادران','ویژه خواهران'][draft.type]],['کوپهٔ دربست',draft.coupe?'بله':'خیر'],['ظرفیت کمتر',draft.allow_partial_capacity?'اطلاع داده شود':'فقط ظرفیت کافی'],['هشدار قطارها','همهٔ قطارها']];
    if(filters.departure_from)rows.push(['ساعت حرکت',fa(filters.departure_from)+' تا '+fa(filters.departure_to)]);if(filters.min_price!==undefined||filters.max_price!==undefined)rows.push(['قیمت · تومان',`${filters.min_price===undefined?'۰':fa(filters.min_price)} تا ${filters.max_price===undefined?'نامحدود':fa(filters.max_price)}`]);if(filters.train_types?.length)rows.push(['نوع قطار',filters.train_types.map(t=>({compartment_4:'۴ نفره',compartment_6:'۶ نفره',seated:'سالنی'}[t])).join('، ')]);if(filters.companies?.length)rows.push(['شرکت',filters.companies.join('، ')]);
    $('review-route').textContent=routeText();$('review-details').replaceChildren();rows.forEach(([a,b])=>{const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=a;dd.textContent=b;$('review-details').append(dt,dd);});}
  function openCreate(trip=null){
    const previous=view==='create'?createReturn:currentScreen();
    if(!showView('create'))return;
    createReturn=previous;editTrip=trip;reviewingRoute=false;
    if(trip)fillFields(trip);
    else{fillDraftFields();renderStations();renderChosenDate();}
    setStep(trip?2:1);
  }
  function freshCreate(){if(view!=='create'||editTrip)openCreate();}
  async function openPeople(section='travelers'){if(!people){notice('فایل‌های مینی‌اپ کامل بارگذاری نشدند؛ صفحه را دوباره باز کن.',true);return;}if(view==='people'&&!people.canLeave())return;if(showView('people'))await people.open(section);}
  function renderTrips(){const list=$('trip-list');list.replaceChildren();$('approval').hidden=boot.approved;
    if(!boot.trips.length){const p=document.createElement('p');p.className='empty';p.textContent='هنوز سفری ثبت نکرده‌ای. مسیر بعدی را انتخاب کن تا بلیطش را پیدا کنیم.';list.append(p);return;}
    boot.trips.forEach(trip=>{const card=document.createElement('article');card.className='trip-card';const top=document.createElement('div');top.className='trip-top';const title=document.createElement('h2');title.textContent=routeText(trip);const pill=document.createElement('span');pill.className='pill'+(trip.mode==='none'?' off':'');pill.textContent=modeLabel(trip);top.append(title,pill);
      const meta=document.createElement('div');meta.className='trip-meta';const date=document.createElement('span'),seats=document.createElement('span');date.textContent=dateText(trip.date);seats.textContent=fa(trip.count)+' صندلی';meta.append(date,seats);
      const alerts=document.createElement('button');alerts.type='button';alerts.className='text-button';alerts.textContent='هشدار قطارها';alerts.onclick=()=>openAlerts(trip.id);
      const prefs=document.createElement('button');prefs.type='button';prefs.className='text-button trip-preferences';prefs.textContent='ترجیحات و فیلترها';prefs.onclick=()=>openCreate(trip);
      const remove=document.createElement('button');remove.type='button';remove.className='text-button delete-trip';remove.textContent='حذف';remove.setAttribute('aria-label','حذف سفر '+routeText(trip)+' '+dateText(trip.date));remove.onclick=()=>{if(busy)return;deletingTrip=trip;$('delete-trip-summary').textContent=routeText(trip)+' · '+dateText(trip.date);$('delete-dialog').showModal();syncBack();$('cancel-delete').focus();};
      const actions=document.createElement('div');actions.className='trip-actions';actions.append(prefs,remove);card.append(top,meta,alerts,actions);list.append(card);});}
  async function deleteTrip(){
    if(busy||!deletingTrip)return;const trip=deletingTrip;setBusy(true);$('confirm-delete').disabled=true;$('cancel-delete').disabled=true;
    try{await api('delete_trip',{trip_id:trip.id,revision:trip.revision});boot.trips=boot.trips.filter(t=>t.id!==trip.id);renderTrips();showCompletion('سفر حذف شد و هشدارهایش متوقف شدند.');}
    catch(error){if(error.status===404||error.status===409){try{const fresh=await api('bootstrap');boot.trips=fresh.trips;renderTrips();}catch(_){}}notice(error.message,true);}
    finally{$('delete-dialog').close();deletingTrip=null;setBusy(false);syncBack();$('confirm-delete').disabled=false;$('cancel-delete').disabled=false;$('trips-title').focus({preventScroll:true});}
  }
  $('confirm-delete').onclick=deleteTrip;$('cancel-delete').onclick=()=>closeDialog('delete-dialog');$('delete-dialog').addEventListener('cancel',event=>{if(busy)event.preventDefault();else deletingTrip=null;});
  modalIds.forEach(id=>$(id).addEventListener('close',syncBack));
  $('people-delete-dialog').addEventListener('close',syncBack);
  async function submit(event){event.preventDefault();if(busy)return;syncToday();formError('');try{
    if(!editTrip&&step>1&&(!draft.date||draft.date<today)){setStep(1);throw new Error('روز حرکت را دوباره انتخاب کن؛ تاریخ قبلی گذشته است.');}
    if(step===1){if(!draft.origin){$('origin').focus({preventScroll:true});throw new Error('ابتدا شهر مبدأ را انتخاب کن.');}if(!draft.destination||draft.origin===draft.destination){$('destination').focus({preventScroll:true});throw new Error('یک مقصد متفاوت انتخاب کن.');}if(!draft.date||draft.date<today){$('open-calendar').focus({preventScroll:true});throw new Error('روز حرکت را از امروز به بعد انتخاب کن.');}setStep(reviewingRoute?3:2);return;}
    if(step===2&&!editTrip){Object.assign(draft,readPreferences());persist();setStep(3);return;}
    if(editTrip){const prefs=readPreferences();setBusy(true);const saved=await api('update_preferences',{trip_id:editTrip.id,revision:editTrip.revision,allow_partial_capacity:prefs.allow_partial_capacity,search_filters:prefs.search_filters});boot.trips=boot.trips.map(t=>t.id===saved.id?saved:t);preferencesDirty=false;setBusy(false);renderTrips();returnTo(createReturn);showCompletion('ترجیحات سفر ذخیره شد.');return;}
    const payload=JSON.stringify(draft);if(!requestId||lockedPayload!==payload){requestId=[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');lockedPayload=payload;persist();}
    setBusy(true);const result=await api('create_trip',{request_id:requestId,trip:draft});createdTrip=result.trip;
    boot.trips=[result.trip,...boot.trips.filter(t=>t.id!==result.trip.id)];try{sessionStorage.removeItem(storageKey());}catch(_){}
    requestId='';lockedPayload=null;draftFields={};draft={origin:'',destination:'',date:'',count:1,type:0,coupe:false,allow_partial_capacity:false,search_filters:{}};
    renderTrips();setBusy(false);showView('success');$('success-summary').textContent=routeText(createdTrip)+' · '+dateText(createdTrip.date);$('success-approval').hidden=boot.approved;
    document.querySelector('#success-view h1').textContent=result.created?'سفر ثبت شد':'این سفر از قبل ثبت شده است';
    $('success-mode').textContent=createdTrip.mode==='none'?'هشدار این سفر خاموش است.':createdTrip.mode==='all'?'هشدار همهٔ قطارهای این سفر فعال است.':'انتخاب‌های قبلی هشدار این سفر حفظ شدند.';
    void startInitialCheck(createdTrip.id);webApp?.HapticFeedback?.notificationOccurred?.('success');
  }catch(error){formError(error.message);if(error.status===409&&editTrip){notice('تنظیمات هم‌زمان تغییر کرده؛ اطلاعاتت را نگه داشتیم. برای نسخهٔ تازه از سفرهای من دوباره باز کن.',true);}}finally{setBusy(false);}}
  async function startInitialCheck(tripId){
    const run=++initialCheckRun, current=()=>run===initialCheckRun&&createdTrip?.id===tripId;
    $('success-check').textContent='سفر ذخیره شد؛ در حال بررسی بلیط‌های همین مسیر و روز…';
    $('success-check').dataset.state='loading';
    $('success-check-time').hidden=true;$('success-retry').hidden=true;
    try{
      for(let attempt=0;attempt<12;attempt++){
        const result=await api('initial_check',{trip_id:tripId});
        if(!current())return;
        $('success-check').textContent=result.message;
        $('success-check').dataset.state=result.state==='checking'?'loading':result.state;
        if(result.checked_at){$('success-check-time').textContent='آخرین بررسی موجودی: '+new Date(Number(result.checked_at)*1000).toLocaleString('fa-IR');$('success-check-time').hidden=false;}
        if(result.state!=='checking')return;
        if(view!=='success')return;
        if(attempt===11){$('success-check').dataset.state='pending';$('success-check').textContent='سفر ذخیره شده و بررسی ادامه دارد؛ نتیجهٔ تازه به ربات ارسال می‌شود.';$('success-retry').hidden=false;return;}
        await new Promise(resolve=>setTimeout(resolve,3000));
      }
    }catch(error){
      if(!current())return;
      $('success-check').textContent='سفر ذخیره شده است؛ نتیجهٔ بررسی اولیه دریافت نشد. پایش خودکار ادامه دارد.';
      $('success-check').dataset.state='unavailable';
      $('success-retry').hidden=error.status===401||error.status===404;
    }
  }
  function trainIsOn(key) {
    return mode === 'all' || (mode === 'except' && !excluded.has(key)) || (mode === 'selected' && selected.has(key));
  }
  function updateAlertCount() {
    alertDirty = pendingAlertOperation !== null && (alertSaveStatus === 'saving' || alertSyncUnknown);
    markClose();
    $('except-row').hidden = !excluded.size && mode !== 'except';
    document.querySelectorAll('[name=alert-mode]').forEach(input => { input.checked = input.value === mode; });
    const onCount = catalog ? catalog.options.filter(item => trainIsOn(item.key)).length : 0;
    $('alert-count').textContent = alertSaveStatus === 'saving' ? 'در حال ثبت تغییر…'
      : alertSaveStatus === 'error' ? (alertSyncUnknown ? 'آخرین وضعیت تأییدشده نمایش داده می‌شود.' : 'تغییر ثبت نشد؛ وضعیت فعلی نمایش داده می‌شود.')
      : mode === 'all' ? 'هشدار همهٔ قطارها روشن است.' : fa(onCount) + ' قطار روشن';
    $('alert-feedback').dataset.status = alertSaveStatus;
    $('policy-summary').textContent = mode === 'all' || mode === 'except' ? 'قطارهای جدید روشن' : 'قطارهای جدید خاموش';
    $('save-alerts').hidden = alertSaveStatus !== 'error' || !pendingAlertOperation;
  }
  function paintTrainControl(key,input,state){
    input.checked=trainIsOn(key);
    const pending=pendingAlertOperation?.kind==='train'&&pendingAlertOperation.key===key;
    state.textContent=pending&&alertSaveStatus==='saving'?'در حال ثبت'
      :pending&&alertSyncUnknown?'تأیید نشد':input.checked?'روشن':'خاموش';
  }
  function renderTrains() {
    const list = $('train-list');
    list.replaceChildren();
    trainControls.clear();
    const query = norm($('train-search').value);
    const trip = boot.trips.find(item => item.id === catalog.trip_id);
    const inStock=item=>item.capacity>0&&!item.missing;
    const counts={all:catalog.options.length,on:catalog.options.filter(item=>trainIsOn(item.key)).length,stock:catalog.options.filter(inStock).length};
    for(const [key,label] of [['all','همه'],['on','هشدار روشن'],['stock','دارای ظرفیت']]){
      $('filter-'+key).textContent=label+' '+fa(counts[key]);
      $('filter-'+key).setAttribute('aria-pressed',String(trainFilter===key));
    }
    const items = catalog.options.filter(item => norm([item.number,item.time,item.company,item.wagon].join(' ')).includes(query)
      &&(trainFilter==='all'||trainFilter==='on'&&trainIsOn(item.key)||trainFilter==='stock'&&inStock(item)));
    $('train-empty').hidden = items.length > 0;
    items.forEach(item => {
      const row = document.createElement('article'); row.className = 'train-card';
      const control = document.createElement('label'); control.className = 'train-control';
      const input = document.createElement('input'); input.type = 'checkbox';
      input.disabled = busy;
      input.setAttribute('role','switch');
      input.setAttribute('data-train-key',item.key);
      input.setAttribute('aria-label','هشدار قطار ' + item.number + ' ساعت ' + item.time);
      input.onchange = () => {
        if (busy) { input.checked = trainIsOn(item.key); return; }
        return persistAlertChange({kind:'train',key:item.key,enabled:input.checked});
      };
      const track = document.createElement('span'); track.className = 'switch-track'; track.setAttribute('aria-hidden','true');
      const state = document.createElement('span'); state.className = 'switch-label'; state.setAttribute('aria-hidden','true');
      trainControls.set(item.key,{input,state});
      paintTrainControl(item.key,input,state);
      const controlTitle=document.createElement('span');controlTitle.className='switch-title';controlTitle.textContent='هشدار این قطار';
      control.append(input,track,state,controlTitle);
      const body = document.createElement('div'); body.className = 'train-body';
      const top = document.createElement('div'); top.className = 'train-top';
      const time = document.createElement('strong'); time.textContent = fa(item.time || '—');
      const stock = document.createElement('span'); stock.className = 'status' + (item.capacity > 0 && !item.missing && item.eligible !== false ? ' available' : '');
      stock.textContent = item.missing ? 'در فهرست نیست' : item.capacity > 0 ? fa(item.capacity) + ' صندلی' : 'ناموجود';
      top.append(time,stock);
      const name = document.createElement('div'); name.className = 'train-name'; name.textContent = item.wagon || 'قطار ' + fa(item.number);
      const meta = document.createElement('div'); meta.className = 'train-meta';
      const company = item.company && !norm(item.wagon || '').includes(norm(item.company)) ? item.company : '';
      meta.textContent = [company,'قطار ' + fa(item.number)].filter(Boolean).join('، ');
      body.append(top,name,meta);
      const price=document.createElement('div');price.className='train-price';
      const amount=document.createElement('strong'),unit=document.createElement('span');
      const hasPrice=item.price!==null&&item.price!==undefined&&Number.isFinite(Number(item.price));
      amount.textContent=hasPrice?Number(item.price).toLocaleString('fa-IR'):'—';unit.textContent=hasPrice?'تومان / نفر':'قیمت اعلام نشده';price.append(amount,unit);body.append(price);
      if (item.label && item.eligible === false && !['sold_out','not_followed'].includes(item.reason)) {
        const reason = document.createElement('p'); reason.className = 'notification-reason';
        reason.textContent = item.reason === 'capacity' && trip ? 'حداقل ' + fa(trip.count) + ' صندلی لازم است.' : fa(item.label); body.append(reason);
      }
      if (item.send_error_code) {
        const error = document.createElement('p'); error.className = 'notification-reason delivery-error';
        error.textContent = item.send_error_code === 429 ? 'ارسال در انتظار رفع محدودیت '+platformName+' است.'
          : item.send_error_code === 403 ? platformName+' اجازهٔ ارسال نمی‌دهد؛ ربات را باز کن و /start بزن.' : 'آخرین ارسال ناموفق بود؛ دوباره بررسی می‌شود.';
        body.append(error);
      }
      row.append(control,body); list.append(row);
    });
    updateAlertCount();motion?.sync();
  }
  function setCatalog(next) {
    catalog = next; mode = next.mode; selected = new Set(next.selected); excluded = new Set(next.excluded || []);
    const trip = boot.trips.find(item => item.id === next.trip_id);
    const route = document.createElement('span'); route.className = 'route-name'; route.textContent = trip?.route_title || next.route_title;
    const detail = document.createElement('span'); detail.className = 'route-detail';
    detail.textContent=trip?[fa(trip.count)+' صندلی',['عادی','ویژه برادران','ویژه خواهران'][trip.type],trip.coupe?'کوپهٔ دربست':'',trip.allow_partial_capacity?'ظرفیت کمتر هم مجاز':'فقط ظرفیت کافی'].filter(Boolean).join('، '):'انتخاب هشدار برای این مسیر';
    const date=document.createElement('span');date.className='journey-date';date.setAttribute('aria-label',dateText(next.date));
    const parts=next.date.split('-').map(Number),day=document.createElement('strong'),monthName=document.createElement('span');day.textContent=fa(parts[2]);monthName.textContent=months[parts[1]-1]+' '+fa(parts[0]);date.append(day,monthName);
    $('alert-trip').replaceChildren(route,detail,date);
    const diagnostics = [next.updated_at ? 'دریافت موجودی: ' + new Date(next.updated_at * 1000).toLocaleString('fa-IR') + (next.stale ? '؛ ظرفیت ممکن است تغییر کرده باشد.' : '') : 'موجودی هنوز دریافت نشده است.'];
    diagnostics.push(next.last_poll ? 'بررسی ارسال: ' + new Date(Number(next.last_poll.checked_at) * 1000).toLocaleString('fa-IR') : 'هنوز بررسی ارسال برای این سفر ثبت نشده است.');
    if (next.worker?.error) diagnostics.push('آخرین بررسی خودکار با خطا پایان یافته است.');
    if (next.last_poll && Number(next.last_poll.inventory_ok) === 0) diagnostics.push('دریافت از فروشنده ناموفق بود؛ موجودی نمایش‌داده‌شده از حافظه است.');
    const lastSent = next.detailed_alerts === false ? Number(next.summary_delivery?.last_success_at) : Math.max(0,...next.options.map(item => Number(item.last_sent_at) || 0));
    if (lastSent) diagnostics.push('آخرین پذیرش پیام توسط '+platformName+': '+new Date(lastSent * 1000).toLocaleString('fa-IR'));
    diagnostics.push(next.detailed_alerts === false ? 'فرصت خرید تازه اعلان دارد. تغییر ظرفیت و پایان موجودی در پیام خلاصهٔ سفر نمایش داده می‌شود.' : 'موجودشدن قطار، تغییر ظرفیت مطابق شرایط سفر و پایان موجودی اعلام‌شده پیام دارد. ظرفیت ثابت دوباره اعلام نمی‌شود.');
    diagnostics.push('به‌روزرسانی فهرست فقط موجودی را دریافت می‌کند؛ ارسال پیام در بررسی خودکار انجام می‌شود.');
    $('catalog-time').textContent = diagnostics.join('\n');
    $('alert-controls').hidden = false;
    renderTrains();
  }
  function applyAlertOperation(operation) {
    if (operation.kind === 'mode') {
      const enabled = catalog.options.filter(item => trainIsOn(item.key)).map(item => item.key);
      mode = operation.mode;
      if (mode === 'all') { excluded.clear(); selected.clear(); }
      else if (mode === 'selected') { selected = new Set(enabled); excluded.clear(); if (!selected.size) mode = 'none'; }
      else if (mode === 'none') { selected.clear(); excluded.clear(); }
      return;
    }
    if (mode === 'all' || mode === 'except') {
      operation.enabled ? excluded.delete(operation.key) : excluded.add(operation.key);
      mode = excluded.size ? 'except' : 'all';
    } else {
      if (mode === 'none') selected.clear();
      operation.enabled ? selected.add(operation.key) : selected.delete(operation.key);
      mode = selected.size ? 'selected' : 'none';
    }
  }
  function operationApplied(data,operation,target) {
    if (operation.kind === 'mode') {
      if (data.mode !== target.mode) return false;
      if (target.mode === 'selected') return JSON.stringify([...data.selected].sort()) === JSON.stringify([...target.selected].sort());
      if (target.mode === 'except') return JSON.stringify([...(data.excluded || [])].sort()) === JSON.stringify([...target.excluded].sort());
      return true;
    }
    const enabled = data.mode === 'all' || (data.mode === 'except' && !(data.excluded || []).includes(operation.key)) || (data.mode === 'selected' && data.selected.includes(operation.key));
    return enabled === operation.enabled;
  }
  async function persistAlertChange(operation) {
    if (busy || !catalog) return;
    pendingAlertOperation = operation; alertSaveStatus = 'saving'; alertSyncUnknown = false;
    applyAlertOperation(operation);
    trainControls.forEach(({input,state},key)=>paintTrainControl(key,input,state));
    updateAlertCount();setBusy(true,'alerts');notice('');
    const target = {mode,selected:[...selected],excluded:[...excluded]};
    try {
      const extra = operation.kind === 'train'
        ? {trip_id:catalog.trip_id,train_key:operation.key,enabled:operation.enabled}
        : {trip_id:catalog.trip_id,revision:catalog.revision,mode,keys:[...selected],excluded_keys:[...excluded]};
      const next = await api(operation.kind === 'train' ? 'set_train' : 'save',extra);
      pendingAlertOperation = null; alertSaveStatus = 'saved'; setCatalog(next);
      const trip = boot.trips.find(item => item.id === next.trip_id);
      if (trip) { trip.mode = next.mode; trip.revision = next.revision; trip.selected_count = next.selected.length; trip.excluded_count = (next.excluded || []).length; }
      renderTrips(); webApp?.HapticFeedback?.selectionChanged?.();
    } catch (error) {
      alertSaveStatus = 'error';
      if (error.status === 401 || error.status === 404) {
        pendingAlertOperation = null; alertSyncUnknown = false; setCatalog(catalog); $('alert-controls').hidden = true;
        if (error.status === 404) { boot.trips = boot.trips.filter(item => item.id !== catalog.trip_id); renderTrips(); }
        notice(error.status === 401 ? 'نشست '+platformName+' منقضی شده است. مینی‌اپ را ببند و از دکمهٔ ربات دوباره باز کن.' : 'این سفر دیگر فعال نیست. از فهرست سفرها مسیر دیگری را انتخاب کن.',true);
        return;
      }
      try {
        const actual = await api('load',{trip_id:catalog.trip_id});
        if (operationApplied(actual,operation,target)) { pendingAlertOperation = null; alertSaveStatus = 'saved'; }
        else if (operation.kind === 'train' && !actual.options.some(item => item.key === operation.key)) pendingAlertOperation = null;
        setCatalog(actual);
        const trip = boot.trips.find(item => item.id === actual.trip_id);
        if (trip) { trip.mode = actual.mode; trip.revision = actual.revision; trip.selected_count = actual.selected.length; trip.excluded_count = (actual.excluded || []).length; renderTrips(); }
      } catch (_) {
        alertSyncUnknown = true; setCatalog(catalog);
      }
      if (alertSaveStatus === 'error') notice(alertSyncUnknown ? 'ارتباط برقرار نشد. وضعیت قبلی نمایش داده می‌شود؛ ثبت تغییر را دوباره بررسی کن.' : error.message,true);
    } finally {
      setBusy(false); updateAlertCount();
      if (operation.kind === 'train') (document.querySelector('[data-train-key="' + operation.key + '"]')||$('filter-'+trainFilter)).focus({preventScroll:true});
    }
  }
  function showAlertPickerNotice(){
    notice(boot.trips.length?'سفر موردنظر را برای تنظیم هشدار انتخاب کن.':'اول یک سفر ثبت کن؛ بعد قطارهایش را انتخاب کن.');
  }
  async function openAlerts(id) {
    if (busy || (alertDirty && !mayLeave())) return;
    alertDirty = false; pendingAlertOperation = null; alertSaveStatus = 'saved'; alertSyncUnknown = false;trainFilter='all';$('train-search').value='';
    const previous=view==='alerts'?alertsReturn:['trips','success'].includes(view)?currentScreen():tripsScreen;
    if (!showView('alerts')) return;
    alertsReturn=previous;
    $('notification-report').hidden=true;$('diagnostics-hint').hidden=true;$('close-diagnostics').hidden=true;$('notification-report').value='';
    syncBack();
    $('alert-controls').hidden = true;const trip=boot.trips.find(t=>t.id===id);$('alert-trip').textContent=trip?routeText(trip)+' · '+dateText(trip.date):'سفر انتخاب‌شده';$('trains-loading').hidden=false;setBusy(true,'loading');
    try { setCatalog(await api('load',{trip_id:id})); }
    catch (error) { notice(error.message + ' سفر را دوباره از فهرست باز کن.',true); }
    finally { $('trains-loading').hidden=true;setBusy(false); }
  }
  function saveAlerts() { if (pendingAlertOperation) return persistAlertChange(pendingAlertOperation); }
  async function showNotificationDiagnostics() {
    if(busy||!catalog)return;
    const button=$('notification-diagnostics'),id=catalog.trip_id;button.disabled=true;
    try {
      const report=await api('diagnostics',{trip_id:id});
      if(view!=='alerts'||catalog.trip_id!==id)return;
      const labels={account_pending:'حساب هنوز تأیید نشده است.',trip_expired:'تاریخ سفر گذشته است.',alerts_disabled:'هشدار این سفر خاموش است.',
        worker_never_ran:'هنوز اجرای کرون ثبت نشده است؛ فرمان و زمان‌بندی کرون را در پنل هاست بررسی کن.',worker_failed:'اجرای کرون خطا داشته است؛ مرحله و نسخهٔ PHP در گزارش آمده است.',
        cron_php_unsupported:'نسخهٔ PHP کرون باید حداقل ۸ باشد.',cron_sqlite_missing:'افزونهٔ SQLite در PHP کرون فعال نیست.',cron_curl_missing:'افزونهٔ cURL در PHP کرون فعال نیست.',
        worker_stalled:'اجرای کرون شروع شده ولی بیش از ۵ دقیقه پایانش ثبت نشده است.',worker_running:'کرون در حال اجراست.',worker_not_recent:'بیش از ۵ دقیقه از آخرین پایان کرون گذشته است.',
        inventory_failed:'آخرین دریافت موجودی توسط کرون ناموفق بوده است.',telegram_send_failed:'آخرین ارسال به '+platformName+' ناموفق بوده؛ کد خطا در گزارش آمده است.',
        trip_processing_failed:'بررسی این سفر با خطا پایان یافته؛ نوع خطا در گزارش آمده است و سفرهای دیگر ادامه دارند.',
        unchanged_selected_trains:'وضعیت قطارهای انتخابی ثابت بوده؛ هشدار تکراری ارسال نشده است.'};
      const messages=(report.issues||[]).map(issue=>labels[issue]||issue);
      $('notification-report').value=(messages.length?messages.join('\n'):'در گزارش ذخیره‌شده، مانع مشخصی ثبت نشده است.')+'\n\n'+JSON.stringify(report,null,2);
      $('notification-report').hidden=false;$('diagnostics-hint').hidden=false;$('close-diagnostics').hidden=false;$('notification-report').focus();syncBack();
    } catch(error) { notice(error.message,true); }
    finally { button.disabled=false; }
  }
  async function refreshCatalog() {
    if (busy || !catalog || (alertDirty && !mayLeave())) return;
    setBusy(true,'alerts');$('refresh-status').hidden=false;$('refresh-trains').setAttribute('aria-busy','true');
    try { pendingAlertOperation = null; alertSaveStatus = 'saved'; alertSyncUnknown = false; setCatalog(await api('refresh',{trip_id:catalog.trip_id})); showCompletion('فهرست قطارها به‌روز شد.'); }
    catch (error) { notice(error.message,true); }
    finally { $('refresh-status').hidden=true;$('refresh-trains').setAttribute('aria-busy','false');setBusy(false); }
  }
  $('trip-form').addEventListener('submit',submit);$('page-back').onclick=$('alerts-back').onclick=goBack;
  $('edit-route').onclick=()=>{if(!busy){reviewingRoute=true;setStep(1);}};
  webApp?.BackButton?.onClick?.(goBack);
  $('origin').onclick=()=>openCity('origin');$('destination').onclick=()=>openCity('destination');
  $('swap').onclick=()=>{[draft.origin,draft.destination]=[draft.destination,draft.origin];persist();renderStations();};
  $('city-search').oninput=renderCities;
  $('city-search').addEventListener('keydown',event=>{
    if(event.isComposing||!['ArrowDown','Enter'].includes(event.key))return;
    const choices=[...$('city-list').children].filter(button=>!button.disabled);
    if(event.key==='ArrowDown'&&choices.length){event.preventDefault();choices[0].focus();}
    if(event.key==='Enter'&&norm(event.target.value)&&choices.length===1){event.preventDefault();choices[0].click();}
  });
  $('clear-city-search').addEventListener('pointerdown',event=>event.preventDefault());
  $('clear-city-search').onclick=()=>{$('city-search').value='';$('city-search').focus({preventScroll:true});renderCities();};
  $('close-city').onclick=()=>closeDialog('city-dialog');
  $('city-dialog').addEventListener('click',event=>{
    if(event.target!==$('city-dialog'))return;
    const bounds=event.target.getBoundingClientRect();
    if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)closeDialog('city-dialog');
  });
  $('open-calendar').onclick=()=>{
    syncToday();
    calendarDate=draft.date;
    [year,month]=(calendarDate||today).split('-').map(Number);
    renderCalendar();
    $('date-dialog').showModal();$('calendar-scroll').scrollTop=0;syncBack();
  };
  $('close-calendar').onclick=$('calendar-back').onclick=()=>closeDialog('date-dialog');
  $('apply-date').onclick=()=>{
    syncToday();
    if(!calendarDate||calendarDate<today)return;
    selectDate(calendarDate);closeDialog('date-dialog');
  };
  $('open-time-from').onclick=()=>openClock('from');$('open-time-to').onclick=()=>openClock('to');
  $('close-time').onclick=()=>closeDialog('time-dialog');$('cancel-time').onclick=()=>closeDialog('time-dialog');$('apply-time').onclick=()=>applyClock();$('clear-time').onclick=()=>applyClock(true);
  $('time-side-from').onclick=()=>switchClock('from');$('time-side-to').onclick=()=>switchClock('to');
  $('hour-plus').onclick=()=>adjustClock('hour',1);$('hour-minus').onclick=()=>adjustClock('hour',-1);$('minute-plus').onclick=()=>adjustClock('minute',5);$('minute-minus').onclick=()=>adjustClock('minute',-5);
  ['00','15','30','45'].forEach(value=>$('minute-'+value).onclick=()=>{if(!readClock())return;const hour=clockDraft[clockSide].slice(0,2);clockDraft[clockSide]=(hour==='24'&&value!=='00'?'00':hour)+':'+value;paintClock();});
  ['clock-hour','clock-minute'].forEach(id=>{
    const input=$(id),isHour=id==='clock-hour';
    input.addEventListener('focus',()=>input.select());
    input.addEventListener('input',()=>readClock(false));
    input.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      if(event.key==='ArrowUp'||event.key==='ArrowDown'){
        event.preventDefault();adjustClock(isHour?'hour':'minute',(event.key==='ArrowUp'?1:-1)*(isHour?1:5));
      }else if(event.key==='Enter'){
        event.preventDefault();
        if(!isHour)applyClock();
        else if(readClock())$('clock-minute').focus({preventScroll:true});
      }
    });
  });
  $('previous-month').onclick=()=>changeMonth(-1);$('next-month').onclick=()=>changeMonth(1);$('minus').onclick=()=>{if(count>1){count--;renderCount();if(!editTrip){draft.count=count;persist();}}};$('plus').onclick=()=>{if(count<12){count++;renderCount();if(!editTrip){draft.count=count;persist();}}};
  $('step-2').addEventListener('input',()=>{if(editTrip){preferencesDirty=true;markClose();return;}rememberDraftFields();});
  $('new-trip').onclick=freshCreate;$('success-trips').onclick=()=>returnTo(tripsScreen);$('success-alerts').onclick=()=>openAlerts(createdTrip.id);$('close-diagnostics').onclick=closeDiagnostics;$('save-alerts').onclick=saveAlerts;$('refresh-trains').onclick=refreshCatalog;$('train-search').oninput=()=>catalog&&renderTrains();
  $('success-retry').onclick=()=>createdTrip&&startInitialCheck(createdTrip.id);
  ['all','on','stock'].forEach(key=>$('filter-'+key).onclick=()=>{if(!catalog||busy)return;trainFilter=key;renderTrains();});
  $('notification-diagnostics').onclick=showNotificationDiagnostics;
  document.querySelectorAll('[name=alert-mode]').forEach(input=>input.onchange=()=>{if(busy)return;return persistAlertChange({kind:'mode',mode:input.value});});
  document.querySelectorAll('[data-nav]').forEach(b=>b.onclick=()=>{if(!boot||busy)return;const next=b.dataset.nav;if(next==='create')freshCreate();else if(next==='people')return openPeople();else if(next==='alerts')showView('trips','alerts');else showView(next);});
  document.querySelector('.brand-mark').onclick=e=>{e.preventDefault();if(boot)freshCreate();};
  window.addEventListener('beforeunload',e=>{if(alertDirty||preferencesDirty||people?.isDirty()){e.preventDefault();e.returnValue='';}});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&boot)syncToday();});
  $('retry-start').onclick=init;
  const launch=new URLSearchParams(location.search);
  people=window.TrainPeople?.create({
    api,notice:showCompletion,bookingToken:launch.get('view')==='people'?launch.get('ticket'):null,
    close:()=>webApp?.close?.(),setWorking:value=>setBusy(value,'people'),
    onChange:()=>{syncBack();markClose();}
  })||null;
  async function init(){webApp?.ready?.();webApp?.expand?.();$('retry-start').hidden=true;$('loading').hidden=false;$('main').hidden=true;$('bottom-navigation').hidden=true;notice('');try{
    if(!webApp?.initData)throw new Error('این صفحه را از دکمهٔ «ثبت سفر» یا «سفرهای من» داخل ربات باز کن تا ورودت تأیید شود.');
    boot=await api('bootstrap');bootAt=Date.now();todayDate=new Date(boot.today+'T12:00:00Z');today=C.key(C.parts(todayDate));restore();[year,month]=(draft.date||today).split('-').map(Number);renderStations();renderQuick();renderCalendar();fillDraftFields();renderTrips();setStep(1);$('main').hidden=false;$('bottom-navigation').hidden=false;$('loading').hidden=true;
    const id=Number(launch.get('trip_id'));if(launch.get('view')==='people')await openPeople(launch.get('section')||'travelers');else if(id>0&&Number.isSafeInteger(id))await openAlerts(id);else if(launch.get('view')==='alerts')returnTo({view:'trips',section:'alerts',scrollTop:0});else if(launch.get('view')==='trips')returnTo(tripsScreen);else showView('create');
  }catch(error){$('loading').hidden=true;$('retry-start').hidden=!webApp?.initData;notice(error.message,true);}}
  init();
})();
