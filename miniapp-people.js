(function(root){
  'use strict';
  function create(context){
    const doc=context.document||root.document,$=id=>doc.getElementById(id),fa=value=>String(value).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
    const en=value=>String(value).replace(/[۰-۹٠-٩]/g,c=>String(c.charCodeAt(0)>1775?c.charCodeAt(0)-1776:c.charCodeAt(0)-1632));
    const norm=value=>en(value).normalize('NFC').replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[ـ\u064B-\u065F]/g,'').replace(/[\s‌]+/g,' ').trim().toLowerCase();
    const ages=['بزرگسال','کودک','نوزاد'],genders={1:'آقا',2:'خانم'};
    let data=null,tab='travelers',panel='root',busy=false,dirty=false,editing=null,parent=null,deleting=null,pending=null,retrySection='travelers';
    let travelers=new Map();
    let listIds=new Set();
    const bookingToken=/^[a-f0-9]{32}$/.test(context.bookingToken)?context.bookingToken:null;
    const element=(tag,text,className)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;};
    const fullName=person=>person.first_name+' '+person.last_name;
    const maskedCode=person=>fa('••••••'+String(person.national_code).slice(-4));
    const counts=(members,seats)=>fa(members)+' مسافر، '+fa(seats)+' صندلی';
    const radio=(name,value)=>doc.querySelectorAll('[name='+name+']').forEach(input=>input.checked=String(value)===input.value);
    const chosen=name=>[...doc.querySelectorAll('[name='+name+']')].find(input=>input.checked)?.value;
    const isDirty=()=>dirty||!!parent?.dirty;
    function signal(){context.onChange?.();}
    function markDirty(){if(!dirty){dirty=true;signal();}}
    function setData(snapshot){data=snapshot;travelers=new Map(data.travelers.map(person=>[person.id,person]));}
    function error(message='',field=null){
      $('people-error').textContent=message;$('people-error').hidden=!message;$('people-retry').hidden=true;
      if(field){field.focus({preventScroll:true});field.scrollIntoView({block:'nearest'});}
      else if(message)$('people-error').scrollIntoView({block:'nearest'});
    }
    function lock(value){busy=value;context.setWorking?.(value);$('people-view').setAttribute('aria-busy',String(value));doc.querySelectorAll('[data-people-control]').forEach(control=>control.disabled=value);}
    function canLeave(){if(busy)return false;if(isDirty()&&!root.confirm('تغییرات مسافران ذخیره نشده است. بدون ذخیره خارج می‌شوی؟'))return false;dirty=false;parent=null;signal();return true;}
    function show(next){const changed=panel!==next;panel=next;['root','person','list','contact'].forEach(name=>$(name==='contact'?'people-contact-panel':'people-'+name).hidden=name!==next);$('people-heading-actions').hidden=next!=='root';$('people-title').textContent=next==='person'?(editing?'ویرایش مسافر':'مسافر جدید'):next==='list'?(editing?'ویرایش لیست':'لیست جدید'):next==='contact'?'اطلاعات تماس رزرو':'مسافران';error();signal();root.TrainMotion?.sync(false);if(changed){root.scrollTo?.({top:0});$('people-title').focus({preventScroll:true});}}
    function back(){
      if(busy)return true;
      if($('people-delete-dialog').open){$('people-delete-dialog').close();deleting=null;signal();return true;}
      if(panel==='root')return false;
      if(dirty&&!root.confirm('این تغییرات ذخیره نشده‌اند. بدون ذخیره برگردیم؟'))return true;
      if(panel==='person'&&parent){const saved=parent;parent=null;editing=saved.editing;listIds=saved.ids;dirty=saved.dirty;show('list');$('list-name').value=saved.name;$('member-search').value=saved.search;renderMembers();$('list-add-person').focus({preventScroll:true});return true;}
      dirty=false;editing=null;parent=null;show('root');renderRoot();return true;
    }
    function resume(){
      if(panel==='root')return;
      editing=null;pending=null;show('root');renderRoot();
    }
    const getBackLabel=()=>panel==='root'?null:panel==='person'&&parent?'بازگشت به لیست':'بازگشت به مسافران';
    function renderRoot(){
      if(!data)return;
      $('people-tabs-travelers').setAttribute('aria-pressed',String(tab==='travelers'));$('people-tabs-lists').setAttribute('aria-pressed',String(tab==='lists'));
      $('people-add').textContent=tab==='travelers'?'+ افزودن مسافر':'+ ساخت لیست';$('people-search').placeholder=tab==='travelers'?'نام یا کد ملی مسافر':'نام لیست یا اعضای آن';
      $('people-count').textContent=tab==='travelers'?fa(data.travelers.length)+' مسافر ذخیره‌شده':fa(data.lists.length)+' لیست مسافر';
      $('people-contact-status').textContent=data.contact.person_name&&data.contact.phone_number?'اطلاعات تماس ثبت شده است':'برای رزرو سریع‌تر تکمیل کن';
      const showingLists=tab==='lists';
      $('people-booking').hidden=!bookingToken||!showingLists;
      const search=norm($('people-search').value);
      const rows=(showingLists?data.lists:data.travelers).filter(row=>{
        if(!search)return true;
        const names=showingLists?[row.name,...row.member_ids.map(id=>fullName(travelers.get(id)))]:[fullName(row),row.national_code];
        return names.some(name=>norm(name).includes(search));
      });
      const container=$('people-records');container.replaceChildren();
      container.className=showingLists?'people-records people-records-lists':'people-records';
      rows.forEach(row=>{
        const card=element('article',undefined,'people-card'),body=element('div',undefined,'people-card-body');
        const name=showingLists?row.name:fullName(row);
        body.append(element('h2',name));
        if(showingLists){
          const total=row.member_ids.length;
          const preview=row.member_ids.slice(0,3).map(id=>fullName(travelers.get(id))).join('، ');
          body.append(element('p',counts(total,row.seat_count),'people-counts'));
          body.append(element('p',total?preview+(total>3?' و '+fa(total-3)+' نفر دیگر':''):'برای رزرو، مسافر اضافه کن.','people-meta'));
        }else{
          const details=[ages[row.passenger_type]||'گروه سنی نامشخص',genders[row.gender]||'جنسیت نامشخص',row.wheelchair?'نیاز به ویلچر':''];
          const code=element('bdi',maskedCode(row));
          code.dir='ltr';
          const identity=element('p','کد ملی ','people-code');
          identity.append(code);
          body.append(element('p',details.filter(Boolean).join('، '),'people-meta'),identity);
        }
        const controls=element('div',undefined,'people-card-actions'),edit=element('button','ویرایش','text-button'),remove=element('button','حذف','text-button people-danger');
        for(const button of [edit,remove]){button.type='button';button.setAttribute('data-people-control','');}
        edit.setAttribute('aria-label','ویرایش '+name);remove.setAttribute('aria-label','حذف '+name);
        edit.onclick=()=>showingLists?openList(row):openPerson(row);remove.onclick=()=>askDelete(showingLists?'list':'traveler',row);
        controls.append(edit,remove);card.append(body,controls);
        if(bookingToken&&showingLists&&row.member_ids.length){
          const book=element('button','ادامهٔ رزرو در ربات','secondary people-book-list');
          book.type='button';
          book.setAttribute('aria-label','ادامهٔ رزرو با لیست '+name+' در ربات');
          book.setAttribute('data-people-control','');
          book.onclick=()=>sendBooking(row,book);
          card.append(book);
        }
        container.append(card);
      });
      $('people-empty').hidden=rows.length>0;$('people-empty').textContent=search?'موردی با این جست‌وجو پیدا نشد.':showingLists?'برای رزرو بلیت هم‌سفرها با هم، اولین لیستت را بساز.':'هنوز مسافری ذخیره نکرده‌ای. از «افزودن مسافر» شروع کن.';
    }
    function openPerson(person=null,fromList=false){
      if(busy)return;
      if(fromList)parent={editing,name:$('list-name').value,search:$('member-search').value,ids:new Set(listIds),dirty};else parent=null;
      editing=person;dirty=false;pending=null;
      $('person-first-name').value=person?.first_name||'';$('person-last-name').value=person?.last_name||'';$('person-national-code').value=person?fa(person.national_code):'';
      radio('person-age',person?.passenger_type??0);radio('person-gender',person?.gender??'');$('person-wheelchair').checked=person?.wheelchair??false;show('person');
    }
    function openList(list=null){
      if(busy)return;editing=list;parent=null;dirty=false;pending=null;listIds=new Set(list?.member_ids||[]);show('list');$('list-name').value=list?.name||'';$('member-search').value='';renderMembers();
    }
    function renderMembers(){
      const search=norm($('member-search').value),container=$('people-members');container.replaceChildren();
      data.travelers.filter(person=>norm(person.first_name+' '+person.last_name+' '+person.national_code).includes(search)).forEach(person=>{
        const label=element('label',undefined,'people-member'),text=element('span'),name=element('strong',fullName(person));
        const meta=element('small',ages[person.passenger_type]||'گروه سنی نامشخص');
        const code=element('bdi',maskedCode(person));code.dir='ltr';meta.append(code);
        text.append(name,meta);const input=element('input');input.type='checkbox';input.setAttribute('data-people-control','');input.checked=listIds.has(person.id);
        input.onchange=()=>{if(busy)return;input.checked?listIds.add(person.id):listIds.delete(person.id);markDirty();renderMemberCount();};label.append(text,input);container.append(label);
      });
      $('members-empty').hidden=container.children.length>0;$('members-empty').textContent=data.travelers.length?'مسافری با این جست‌وجو پیدا نشد.':'اول مسافر اضافه کن؛ بعد همین‌جا عضو لیست می‌شود.';renderMemberCount();
    }
    function renderMemberCount(){
      const members=[...listIds].map(id=>travelers.get(id)).filter(Boolean);
      const seats=members.filter(person=>person.passenger_type!==2).length;
      $('member-count').textContent=counts(members.length,seats);
      $('member-infant-note').hidden=members.length===seats;
    }
    function openContact(){if(busy||!data)return;editing=null;parent=null;dirty=false;pending=null;show('contact');for(const field of ['person_name','phone_number','email'])$('contact-'+field).value=data.contact[field]||'';}
    async function load(section='travelers'){
      if(busy)return;lock(true);error();$('people-loading').hidden=false;if(!data)$('people-root').hidden=true;let loaded=false;
      try{setData(await context.api('people_load'));dirty=false;parent=null;editing=null;show('root');tab=section==='lists'||section==='new_list'?'lists':'travelers';$('people-search').value='';renderRoot();loaded=true;}
      catch(failure){error(failure.message);retrySection=section;$('people-retry').hidden=false;}
      finally{$('people-loading').hidden=true;lock(false);signal();}
      if(loaded){if(section==='new_traveler')openPerson();else if(section==='new_list')openList();else if(section==='contact')openContact();}
    }
    function request(action,payload){const serialized=JSON.stringify([action,payload]);if(!pending||pending.serialized!==serialized){pending={action,payload,serialized,id:[...root.crypto.getRandomValues(new Uint8Array(16))].map(value=>value.toString(16).padStart(2,'0')).join('')};}return pending;}
    async function mutate(action,payload,onSuccess){
      if(busy)return;const operation=request(action,payload);lock(true);error();$('people-retry').hidden=true;
      try{const response=await context.api(action,{...payload,request_id:operation.id});setData(response);pending=null;dirty=false;const message=onSuccess(response.mutation);context.notice?.(message||(response.mutation.deleted?'حذف شد.':response.mutation.kind==='traveler'?'مسافر ذخیره شد.':response.mutation.kind==='list'?'لیست ذخیره شد.':'اطلاعات تماس ذخیره شد.'));}
      catch(failure){error(failure.status?failure.message:'پاسخ ذخیره دریافت نشد. دوباره بزن؛ درخواست تکراری ثبت نمی‌شود.');retrySection=tab;$('people-retry').hidden=failure.status!==409;}
      finally{lock(false);signal();}
    }
    async function savePerson(event){
      event.preventDefault();if(busy)return;
      const person={first_name:$('person-first-name').value.trim(),last_name:$('person-last-name').value.trim(),national_code:en($('person-national-code').value).replace(/\s/g,''),passenger_type:Number(chosen('person-age')),gender:Number(chosen('person-gender')),wheelchair:$('person-wheelchair').checked};
      if(!person.first_name||!person.last_name){error('نام و نام خانوادگی مسافر را وارد کن.',$(person.first_name?'person-last-name':'person-first-name'));return;}
      if(!/^\d{10}$/.test(person.national_code)){error('کد ملی را با ۱۰ رقم وارد کن.',$('person-national-code'));return;}
      if(![1,2].includes(person.gender)){error('جنسیت مسافر را انتخاب کن.',doc.querySelectorAll('[name=person-gender]')[0]);return;}
      await mutate('people_save_traveler',{id:editing?.id??null,version:editing?.version??null,traveler:person},result=>{
        if(parent){const saved=parent;parent=null;editing=saved.editing;listIds=new Set([...saved.ids].filter(id=>travelers.has(id)));listIds.add(result.id);dirty=true;show('list');$('list-name').value=saved.name;$('member-search').value='';renderMembers();return 'مسافر ذخیره و انتخاب شد؛ برای ثبت عضویت، لیست را هم ذخیره کن.';}
        else{tab='travelers';editing=null;$('people-search').value='';show('root');renderRoot();}
      });
    }
    async function saveList(event){event.preventDefault();if(busy)return;if(!$('list-name').value.trim()){error('برای لیست یک نام انتخاب کن.',$('list-name'));return;}
      if(!listIds.size){error('برای رزرو گروهی، دست‌کم یک مسافر به لیست اضافه کن.',$('list-add-person'));return;}
      await mutate('people_save_list',{id:editing?.id??null,version:editing?.version??null,name:$('list-name').value.trim(),member_ids:[...listIds].sort((a,b)=>a-b)},()=>{tab='lists';editing=null;$('people-search').value='';show('root');renderRoot();});}
    async function sendBooking(list,button){
      if(busy)return;
      lock(true);error();button.textContent='در حال ارسال به ربات…';
      try{
        await context.api('people_send_booking',{ticket:bookingToken,id:list.id,version:list.version});
        context.notice?.('پیام تأیید رزرو به گفت‌وگوی ربات فرستاده شد.');
        context.close?.();
      }catch(failure){
        error(failure.message);
        retrySection='lists';
        $('people-retry').hidden=failure.status!==409;
      }finally{
        button.textContent='ادامهٔ رزرو در ربات';
        lock(false);button.focus({preventScroll:true});
      }
    }
    async function saveContact(event){event.preventDefault();await mutate('people_save_contact',{version:data.contact.version,person_name:$('contact-person_name').value.trim(),phone_number:en($('contact-phone_number').value).replace(/[\s()-]/g,''),email:$('contact-email').value.trim()},()=>{show('root');renderRoot();});}
    function askDelete(kind,row){if(busy)return;deleting={kind,row};$('people-delete-title').textContent=kind==='traveler'?'این مسافر حذف شود؟':'این لیست حذف شود؟';$('people-delete-name').textContent=kind==='traveler'?row.first_name+' '+row.last_name:row.name;$('people-delete-help').textContent=kind==='traveler'?'مسافر از همهٔ لیست‌های خودت هم برداشته می‌شود. سایر مسافران باقی می‌مانند.':'فقط این لیست حذف می‌شود؛ مسافران ذخیره‌شده باقی می‌مانند.';$('people-delete-dialog').showModal();$('people-delete-cancel').focus();signal();}
    async function confirmDelete(){if(!deleting||busy)return;const target=deleting;await mutate('people_delete_'+target.kind,{id:target.row.id,version:target.row.version},()=>{$('people-delete-dialog').close();deleting=null;show('root');renderRoot();});if(deleting){$('people-delete-dialog').close();deleting=null;}}
    function switchTab(next){if(busy||tab===next)return;tab=next;error();$('people-search').value='';renderRoot();}
    $('people-tabs-travelers').onclick=()=>switchTab('travelers');$('people-tabs-lists').onclick=()=>switchTab('lists');
    $('people-add').onclick=()=>tab==='travelers'?openPerson():openList();$('people-search').oninput=renderRoot;$('people-contact').onclick=openContact;$('member-search').oninput=renderMembers;$('list-add-person').onclick=()=>openPerson(null,true);
    $('person-form').addEventListener('submit',savePerson);$('people-list-form').addEventListener('submit',saveList);$('people-contact-form').addEventListener('submit',saveContact);
    $('member-search').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing)event.preventDefault();});
    ['person-form','people-list-form','people-contact-form'].forEach(id=>$(id).addEventListener('input',event=>{if(event?.target!==$('member-search'))markDirty();}));
    ['person-cancel','list-cancel','contact-cancel'].forEach(id=>$(id).onclick=back);
    $('people-refresh').onclick=()=>load(tab);$('people-retry').onclick=()=>{if(canLeave())return load(retrySection);};
    $('people-delete-cancel').onclick=()=>{if(!busy){$('people-delete-dialog').close();deleting=null;signal();}};$('people-delete-confirm').onclick=confirmDelete;
    $('people-delete-dialog').addEventListener('cancel',event=>{if(busy)event.preventDefault();else deleting=null;});
    return {open:load,back,canLeave,isDirty,getBackLabel,resume};
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={create};else root.TrainPeople={create};
})(typeof window==='undefined'?globalThis:window);
