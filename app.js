'use strict';

const $ = selector => document.querySelector(selector);
const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
const esc = escapeHTML;
const today = () => dateKey(new Date());
function dateKey(date) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; }
function fromDate(value) { const [y,m,d] = String(value).split('-').map(Number); return new Date(y,m-1,d); }
function formatDate(value) { return value ? fromDate(value).toLocaleDateString('ru-RU',{day:'numeric',month:'long'}) : 'Без даты'; }
const money = value => new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(Number(value)||0);
const plain = html => { const node = document.createElement('div'); node.innerHTML = sanitize(noteMarkersToText(html)); return node.textContent || ''; };
const linksAllowed = /^(https?:|mailto:)/i;
function sanitize(html) {
  const tree = new DOMParser().parseFromString(String(html || ''),'text/html');
  const allowed = new Set(['P','DIV','BR','B','STRONG','I','EM','U','S','STRIKE','H1','H2','H3','H4','UL','OL','LI','BLOCKQUOTE','HR','TABLE','TBODY','THEAD','TR','TD','TH','SPAN','FONT','A','CODE','PRE','SUB','SUP','MARK']);
  for (const element of [...tree.body.querySelectorAll('*')]) {
    if (!allowed.has(element.tagName)) {
      if (['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','SVG','MATH'].includes(element.tagName)) element.remove();
      else element.replaceWith(...element.childNodes);
      continue;
    }
    const href = element.getAttribute('href');
    const color = element.style.color;
    const background = element.style.backgroundColor;
    const fontColor = element.getAttribute('color');
    [...element.attributes].forEach(attribute => element.removeAttribute(attribute.name));
    if (href && element.tagName === 'A' && linksAllowed.test(href)) { element.setAttribute('href',href); element.setAttribute('target','_blank'); element.setAttribute('rel','noopener noreferrer'); }
    if (color) element.style.color = color;
    if (background) element.style.backgroundColor = background;
    if (fontColor && /^#[\da-f]{3,8}$/i.test(fontColor)) element.setAttribute('color',fontColor);
  }
  return tree.body.innerHTML;
}

const pages = {
  home:['Главная','⌂'], notes:['Заметки','▤'], tasks:['Задачи','☑'], projects:['Проекты','◇'], calendar:['Календарь','▦'], finance:['Финансы','₽'], collections:['Коллекции','❋'], wishes:['Хотелки и идеи','♡'], wellness:['Самочувствие','☼'], inbox:['Входящие','▣'], favorites:['Избранное','☆'], media:['Медиатека','▧'], notifications:['Уведомления','♧'], settings:['Настройки','⚙'], trash:['Корзина','♧']
};
const typeMeta = {
  note:['Заметка','▤','notes'], task:['Задача','☑','tasks'], project:['Проект','◇','projects'], event:['Событие','▦','calendar'], finance:['Операция','₽','finance'], collection:['Коллекция','❋','collections'], card:['Карточка коллекции','▧','collections'], wish:['Хотелка / идея','♡','wishes'], wellness:['Самочувствие','☼','wellness'], inbox:['Входящая запись','▣','inbox'], media:['Файл','▧','media'], reminder:['Напоминание','♧','calendar']
};
const initialState = () => ({ schema:1, records:[], folders:[], tags:[], templates:[], extraSections:[], settings:{ name:'', theme:'green', designVersion:2, dashboard:['tasks','calendar','notes','finance','wellness','favorites'], weekendDashboard:['calendar','notes','wellness','collections','wishes','favorites'], widePanels:[], autoDashboard:false, scheduleStart:'', workDays:3, offDays:3, scheduleOverrides:{}, salaryDay:25, salaryDays:[10,25], showMonthMemory:true, showYearMemory:true, notifications:true, quietStart:'22:00', quietEnd:'08:00' } });
let state = initialState();
let page = 'home';
let activeFolder = '';
let activeCollection = '';
let activeTag = '';
let taskView = 'all';
let taskLayout = 'list';
let calendarMode = 'month';
let calendarDate = new Date();
let selectedDate = today();
let financeMode = 'salary';
let financeOffset = 0;
let financeFilter = 'all';
let scheduleMonth = new Date();
let scheduleSelection = [];
let scheduleRangeStart = '';
let scheduleRangeMode = false;
let scheduleBrush = '';
let mediaFilter = 'all';
let listFilter = 'all';
let wellnessFilter = 'all';
let wellnessDateFilter = 'all';
let quickSymptoms = [];
let editingId = null;
let toastTimer;
let autosaveTimer;
let editorDirty = false;
let bulkMode = false;
const bulkIds = new Set();
let dragPanel = '';
const modal = $('#modal');

function normalizeState(value) {
  const base = initialState();
  if (!value || !Array.isArray(value.records) || value.schema !== 1) throw new Error('Неподдерживаемый формат резервной копии');
  const records = value.records.filter(record => record && typeof record.id === 'string' && typeMeta[record.type]);
  const settings={...base.settings,...value.settings};if(!value.settings?.designVersion){settings.designVersion=2;settings.theme='green';}
  return { ...base, ...value, records, folders:Array.isArray(value.folders)?value.folders:[], tags:Array.isArray(value.tags)?value.tags:[], templates:Array.isArray(value.templates)?value.templates:[], extraSections:Array.isArray(value.extraSections)?value.extraSections:[], settings };
}

function toast(message) {
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; },4000);
}
let saveGeneration = 0;
function save(renderAfter=true) {
  saveGeneration++;
  SpaceStorage.save(state).catch(error => toast(`Не удалось сохранить: ${error.message}`));
  if (renderAfter) render();
}
const all = () => state.records.filter(record => !record.deletedAt);
const records = type => all().filter(record => record.type === type);
const getRecord = id => state.records.find(record => record.id === id);
const browserDate = () => new Date().toLocaleDateString('ru-RU',{weekday:'long',day:'numeric',month:'long'});
const updated = record => record.updatedAt?.slice(0,10) || record.createdAt?.slice(0,10) || today();
const recordDate = record => record.date || '';
const latest = list => [...list].sort((a,b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
const folderName = id => state.folders.find(folder => folder.id === id)?.name || '';
const activeRecords = list => list.filter(record => (!activeFolder || record.folderId === activeFolder) && (!activeTag || (record.tags || []).includes(activeTag)) && (listFilter === 'all' || record.status === listFilter));
const customName = id => state.extraSections.find(section => section.id === id)?.name || '';
const typeForPage = name => ({notes:'note',tasks:'task',projects:'project',calendar:'event',finance:'finance',collections:'collection',wishes:'wish',wellness:'wellness',inbox:'inbox',media:'media'})[name] || 'note';

function go(next, options={}) {
  if (!pages[next] && !state.extraSections.some(section => section.id === next)) next='home';
  if (!options.keepFilters) { activeFolder=''; activeCollection=''; activeTag=''; listFilter='all'; }
  if(next!==page){bulkMode=false;bulkIds.clear();}
  page = next;
  if (location.hash !== `#${next}`) location.hash = next;
  $('#sidebar').classList.remove('open');
  render();
}
window.addEventListener('hashchange', () => { const next = location.hash.slice(1)||'home'; if (next !== page) go(next); });

function navItem(id,label,icon) { return `<button class="nav-item ${page===id?'active':''}" data-page="${esc(id)}"><span class="nav-icon">${icon}</span>${esc(label)}</button>`; }
function renderNav() {
  const main = ['home','notes','tasks','projects','calendar','finance','collections','wishes','wellness','inbox','favorites','media'];
  $('#navigation').innerHTML = main.map(id => navItem(id,...pages[id])).join('') + state.extraSections.map(section => navItem(section.id,section.name,esc(section.icon || '◇'))).join('');
  document.querySelectorAll('.side-bottom [data-page]').forEach(button => button.classList.toggle('active',button.dataset.page===page));
}
function header(title,desc='',button='') { return `<div class="page-head"><div><h1>${esc(title)}</h1>${desc?`<p>${esc(desc)}</p>`:''}</div>${button}</div>`; }
const addButton = (type,label='Добавить',extra='') => `<button class="primary" data-action="new" data-type="${type}" ${extra}>＋ ${esc(label)}</button>`;
function empty(text, type='', label='Добавить запись') { return `<div class="empty"><span class="empty-icon">❋</span>${esc(text)}${type?`<br>${addButton(type,label)}`:''}</div>`; }
function tagHTML(tags=[]) { return tags.map(tag => `<button class="tag" data-action="tag" data-tag="${esc(tag)}">#${esc(tag)}</button>`).join(''); }
function star(record) { return `<button class="star ${record.favorite?'selected':''}" data-action="favorite" data-id="${esc(record.id)}" aria-label="${record.favorite?'Убрать из избранного':'В избранное'}">${record.favorite?'★':'☆'}</button>`; }
function recordPreview(record) { return plain(record.content || '') || record.description || record.url || ''; }
function recordCard(record, options={}) {
  const photos=record.type==='note'?(record.files||[]).filter(file=>fileKind(file)==='image'):[];
  const thumbnails=photos.length?`<div class="note-card-photos" data-action="edit" data-id="${esc(record.id)}">${photos.slice(0,3).map(file=>`<img src="${esc(file.data)}" alt="${esc(file.name)}" loading="lazy">`).join('')}${photos.length>3?`<small>+ ${photos.length-3}</small>`:''}</div>`:'';
  const meta = typeMeta[record.type];
  return `<article class="record-card ${options.className||''}"><div class="card-top"><span class="badge">${esc(folderName(record.folderId)||meta[0])}</span><div class="record-actions">${record.pinned?'📌':''}${star(record)}<button data-action="edit" data-id="${esc(record.id)}" title="Открыть">⋯</button></div></div><h3 data-action="edit" data-id="${esc(record.id)}">${esc(record.title)}</h3>${thumbnails}${recordPreview(record)?`<div class="record-preview" data-action="edit" data-id="${esc(record.id)}">${esc(recordPreview(record))}</div>`:''}${options.body||''}<div class="card-bottom">${tagHTML(record.tags)}<small>${esc(record.date?formatDate(record.date):formatDate(updated(record)))}</small></div></article>`;
}
function recordRow(record,detail='') { return `<div class="entry-line"><span class="panel-icon">${typeMeta[record.type][1]}</span><div class="item-main" data-action="edit" data-id="${esc(record.id)}"><strong>${esc(record.title)}</strong><small>${esc(detail || typeMeta[record.type][0])}</small></div>${star(record)}</div>`; }
function cardGrid(list, message, type) { return list.length?`<div class="card-grid">${list.map(record => recordCard(record)).join('')}</div>`:empty(message,type); }
function panel(id,title,icon,body,more, color='') { return `<section class="panel ${page==='home'&&state.settings.widePanels.includes(id)?'wide-panel':''}" ${page==='home'?`draggable="true" data-panel="${id}"`:''}><div class="section-heading"><div class="panel-header"><span class="panel-icon ${color}">${icon}</span><h2>${esc(title)}</h2></div><div class="dashboard-panel-actions">${more?`<button class="ghost" data-page="${more}">Открыть ›</button>`:''}${page==='home'?`<button class="ghost" title="Изменить ширину блока" data-action="resize-panel" data-panel="${id}">↔</button><button class="ghost" title="Скрыть блок" data-action="hide-panel" data-panel="${id}">×</button>`:''}</div></div>${body}</section>`; }

function workingDay(value) {
  const settings = state.settings;
  if (settings.scheduleOverrides?.[value]) return settings.scheduleOverrides[value] === 'work';
  if (!settings.scheduleStart) return null;
  const days = Math.round((fromDate(value)-fromDate(settings.scheduleStart))/86400000);
  const cycle = Number(settings.workDays)+Number(settings.offDays);
  return ((days%cycle)+cycle)%cycle < Number(settings.workDays);
}
function taskCompleted(record, date=today()) { return record.repeat && record.repeat!=='none' ? (record.completedDates||[]).includes(date) : !!record.done; }
function dueOn(record,date) {
  if (!record.date) return false;
  if (record.workOnly && workingDay(date)===false) return false;
  if (!record.repeat || record.repeat==='none') return record.date===date;
  if (date<record.date || (record.endDate && date>record.endDate)) return false;
  const start=fromDate(record.date), target=fromDate(date);
  if (record.repeat==='daily') return true;
  if (record.repeat==='workdays') return workingDay(date) ?? (target.getDay()>=1&&target.getDay()<=5);
  if (record.repeat==='weekly') return start.getDay()===target.getDay();
  if (record.repeat==='monthly') return start.getDate()===target.getDate();
  return record.date===date;
}
function dayRecords(date) { return all().filter(record => ['task','event','reminder','finance','wellness'].includes(record.type) && (record.type==='task'?dueOn(record,date):record.date===date) && !(record.workOnly&&workingDay(date)===false)); }
function taskLine(record,date=today()) { const checked=taskCompleted(record,date); return `<div class="task-line ${checked?'done':''}"><button class="check ${checked?'checked':''}" data-action="check" data-id="${esc(record.id)}" data-date="${date}" aria-label="${checked?'Вернуть задачу':'Выполнить задачу'}">${checked?'✓':''}</button><div class="item-main" data-action="edit" data-id="${esc(record.id)}"><strong>${esc(record.title)}</strong><small>${esc([record.category,record.date&&formatDate(record.date),record.repeat&&record.repeat!=='none'?'Повторяется':''].filter(Boolean).join(' · ')||'Без срока')}</small></div>${star(record)}</div>`; }
function balance(list=records('finance')) { return list.reduce((sum,record) => sum+(record.status==='plan'?0:(record.direction==='income'?1:-1)*Number(record.amount||0)),0); }
function quickCounts() { const open=records('task').filter(record => !taskCompleted(record)).length; return [['notes','▤',records('note').length,'Заметки'],['tasks','☑',open,'Открытые задачи'],['wishes','♡',records('wish').filter(record=>record.status!=='Куплено').length,'Хотелки'],['collections','❋',records('collection').length,'Коллекции']].map(([target,icon,count,label])=>`<button class="overview-card" data-page="${target}"><span class="overview-icon">${icon}</span><span><b>${count}</b><small>${label}</small></span></button>`).join(''); }
function calendarMarkup(full=false) {
  const year=calendarDate.getFullYear(),month=calendarDate.getMonth();
  const first=new Date(year,month,1);
  const offset=(first.getDay()+6)%7;
  const start=new Date(year,month,1-offset);
  const count=full&&calendarMode==='week'?7:Math.ceil((offset+new Date(year,month+1,0).getDate())/7)*7;
  if(full&&calendarMode==='week'){ const selected=fromDate(selectedDate); start.setTime(selected.getTime()); start.setDate(selected.getDate()-(selected.getDay()+6)%7); }
  const cells=Array.from({length:count},(_,index)=>{const date=new Date(start);date.setDate(start.getDate()+index);const key=dateKey(date),items=dayRecords(key),status=shiftStatus(key);return `<button class="cal-day ${date.getMonth()!==month?'out':''} ${status} ${key===today()?'today':''} ${key===selectedDate?'selected':''}" data-action="select-date" data-date="${key}" aria-label="${formatDate(key)}, ${status==='work'?'рабочий день':status==='off'?'выходной':status==='vacation'?'отпуск':'без смены'}"><span>${date.getDate()}</span>${items.length?`<span class="day-dot"></span>`:''}${full?items.slice(0,2).map(item=>`<span class="day-label">${esc(item.title)}</span>`).join(''):''}</button>`;}).join('');
  const legend=`<div class="calendar-legend"><span><i class="work"></i>Рабочий</span><span><i class="off"></i>Выходной</span><span><i class="vacation"></i>Отпуск</span></div>`;
  return `<div class="${full?'calendar-full':''}"><div class="calendar-header"><strong>${calendarDate.toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</strong><div class="cal-controls"><button data-action="calendar-prev" aria-label="Назад">‹</button><button data-action="calendar-today">Сегодня</button><button data-action="calendar-next" aria-label="Вперёд">›</button></div></div>${full&&calendarMode==='day'?'':`<div class="calendar-grid">${['пн','вт','ср','чт','пт','сб','вс'].map(day=>`<span class="weekday">${day}</span>`).join('')}${cells}</div>${legend}`}</div>`;
}

const moods = [['panda-1','Тяжело'],['panda-2','Не очень'],['panda-3','Нормально'],['panda-4','Хорошо'],['panda-5','Отлично']];
const symptomOptions = ['Головная боль','Мигрень','Боль в плечах','Боль в шее'];
function moodFace(value){const mood=moods[Number(value)-1];return mood?`<span class="panda-face ${mood[0]}" aria-hidden="true"></span>`:'☀';}
const panelNames={tasks:'Сегодня',calendar:'Календарь',notes:'Недавние заметки',finance:'Финансы',wellness:'Самочувствие',favorites:'Избранное',collections:'Коллекции',wishes:'Хотелки',inbox:'Входящие',projects:'Проекты',quick:'Быстрые действия'};
function currentDashboardKey(){return state.settings.autoDashboard&&workingDay(today())===false?'weekendDashboard':'dashboard';}
function dashboardPanel(id){
  switch(id){
    case 'tasks': {const list=records('task').filter(item=>dueOn(item,today())&&!taskCompleted(item));return panel(id,'Сегодня','☑',list.length?list.slice(0,5).map(item=>taskLine(item)).join(''):empty('На сегодня пока нет задач.','task','Новая задача'),'tasks');}
    case 'calendar': return panel(id,'Календарь','▦',calendarMarkup(),'calendar','rose');
    case 'notes': {const list=latest(records('note')).slice(0,4);return panel(id,'Недавние заметки','▤',list.length?list.map(item=>recordRow(item,recordPreview(item).slice(0,65)||formatDate(updated(item)))).join(''):empty('Здесь будут твои мысли, планы и идеи.','note','Создать заметку'),'notes','cream');}
    case 'finance': {const list=records('finance').filter(item=>item.status!=='plan'&&!item.openingBalance&&item.date?.slice(0,7)===today().slice(0,7)&&item.date<=today());return panel(id,'Финансы','₽',`<span class="muted">Сколько денег сейчас</span><div class="money">${money(balance(records('finance').filter(item=>item.date<=today())))}</div><div class="money-row"><div><small>Получила за месяц</small><b>${money(sumAmounts(list.filter(item=>item.direction==='income')))}</b></div><div><small>Потратила за месяц</small><b>${money(sumAmounts(list.filter(item=>item.direction!=='income')))}</b></div></div>`,'finance');}
    case 'wellness': return panel(id,'Как ты сегодня?','☼',`<p class="muted-line">Маленькая отметка о самочувствии</p><div class="mood-row">${moods.map(([,label],i)=>`<button class="mood-button" data-action="mood" data-mood="${i+1}">${moodFace(i+1)}<small>${label}</small></button>`).join('')}</div>`,'wellness','peach');
    case 'favorites': {const list=latest(all().filter(item=>item.favorite||item.pinned)).slice(0,4);return panel(id,'Избранное','☆',list.length?list.map(item=>recordRow(item)).join(''):empty('Любимые записи будут здесь.'),'favorites','rose');}
    case 'quick': return panel(id,'Быстрые действия','＋',`<div class="add-types">${[['note','Мысль'],['task','Задача'],['finance','Расход'],['media','Фото / файл'],['inbox','Ссылка'],['wellness','Самочувствие']].map(([type,title])=>`<button class="add-type" data-action="new" data-type="${type}"><span>${typeMeta[type][1]}</span>${title}</button>`).join('')}</div>`,'');
    default: {const type=typeForPage(id);const list=latest(records(type)).slice(0,4);return panel(id,panelNames[id]||id,pages[id]?.[1]||'◇',list.length?list.map(item=>recordRow(item)).join(''):empty('Пока здесь пусто.',type),id);}
  }
}

function homeGreeting(at=new Date(), name=state.settings.name){
  const hour=at.getHours();
  const greeting=hour<5||hour>=23?'Тихой ночи':hour<12?'Ласкового утра':hour<18?'Пусть день радует':'Уютного вечера';
  const nickname=String(name||'').trim()||'солнышко';
  return `${greeting}, ${nickname}!`;
}
function refreshHomeGreeting(){
  const title=$('#home-greeting');
  if(title){const text=homeGreeting();if(title.textContent!==text)title.textContent=text;const date=$('.hero .hero-date');if(date&&date.textContent!==browserDate())date.textContent=browserDate();}
}
function renderHome(){
  const greeting=homeGreeting();
  const ids=(state.settings[currentDashboardKey()]||[]).filter(id=>panelNames[id]);
  return `<div class="hero"><div class="hero-art"></div><span class="scrap-sticker scrap-magnolia" aria-hidden="true"></span><span class="scrap-sticker scrap-knot" aria-hidden="true"></span><div class="hero-content"><div class="hero-date">${esc(browserDate())}</div><h1 id="home-greeting">${esc(greeting)}</h1><p>Твоё личное пространство для мыслей, планов, маленьких радостей и больших идей.</p><div class="hero-actions"><button class="primary" data-action="add">＋ Новая запись</button><button class="secondary" data-action="dashboard-settings">Настроить главную</button></div></div></div><div class="section-heading"><h2>Моё пространство</h2><button class="ghost" data-action="dashboard-settings">Настроить ⚙</button></div><div class="overview-cards">${quickCounts()}<span class="scrap-sticker scrap-lotus" aria-hidden="true"></span></div><div class="dashboard-grid">${ids.map(dashboardPanel).join('')}<span class="scrap-sticker scrap-doll" aria-hidden="true"></span><span class="scrap-sticker scrap-inkflower" aria-hidden="true"></span></div>${ids.length?'':empty('Добавь нужные блоки в настройках главной.')}`;
}

function folderBar(section){
  const folders=state.folders.filter(folder=>folder.section===section&&folder.parentId===activeFolder);
  const current=state.folders.find(folder=>folder.id===activeFolder);
  return `<div class="folder-grid">${current?`<button class="folder" data-action="folder-go" data-id="${esc(current.parentId||'')}">‹ ${esc(current.parentId?folderName(current.parentId):'Все папки')}</button><button class="folder active" data-action="folder-edit" data-id="${esc(current.id)}"><span>${esc(current.icon||'▰')}</span>${esc(current.name)} ⋯</button>`:''}${folders.map(folder=>`<button class="folder" data-action="folder-go" data-id="${esc(folder.id)}"><span>${esc(folder.icon||'▰')}</span>${esc(folder.name)}</button>`).join('')}<button class="folder" data-action="folder-new" data-section="${esc(section)}"><span>＋</span> Новая папка</button></div>`;
}
function tagFilter(){const tags=[...new Set(all().flatMap(record=>record.tags||[]))];return tags.length?`<div class="toolbar"><button class="pill ${!activeTag?'active':''}" data-action="tag" data-tag="">Все теги</button>${tags.map(tag=>`<button class="pill ${activeTag===tag?'active':''}" data-action="tag" data-tag="${esc(tag)}">#${esc(tag)}</button>`).join('')}</div>`:'';}
function renderNotes(section='notes'){
  const list=records('note').filter(record=>section==='notes'?!record.section||record.section==='notes':record.section===section);
  return header(section==='notes'?'Заметки':customName(section),'Мысли, знания, планы и всё, что хочется сохранить.',addButton('note','Новая заметка'))+folderBar(section)+tagFilter()+cardGrid(latest(activeRecords(list)), 'Здесь пока нет заметок.','note');
}
function renderTasks(){
  const date=today();let list=activeRecords(records('task'));
  if(taskView==='today')list=list.filter(record=>dueOn(record,date));
  if(taskView==='upcoming')list=list.filter(record=>record.date&&record.date>=date||record.repeat&&record.repeat!=='none');
  if(taskView==='done')list=list.filter(record=>taskCompleted(record));
  if(taskView==='lists') list=list.filter(record=>activeFolder?record.folderId===activeFolder:record.folderId);
  list.sort((a,b)=>Number(taskCompleted(a))-Number(taskCompleted(b))||String(a.date||'9999').localeCompare(b.date||'9999'));
  const toolbar=`<div class="toolbar">${[['all','Все задачи'],['today','Сегодня'],['upcoming','Предстоящие'],['lists','Мои списки'],['done','Выполненные']].map(([value,label])=>`<button class="pill ${taskView===value?'active':''}" data-action="task-view" data-value="${value}">${label}</button>`).join('')}<button class="pill" data-page="projects">Проекты</button><span class="spacer"></span>${[['list','☷'],['cards','▦'],['calendar','▦ Календарь']].map(([value,label])=>`<button class="pill ${taskLayout===value?'active':''}" data-action="task-layout" data-value="${value}">${label}</button>`).join('')}</div>`;
  return header('Задачи','Маленькие дела и большие шаги.',addButton('task','Новая задача'))+toolbar+folderBar('tasks')+tagFilter()+(taskLayout==='calendar'?`<section class="panel">${calendarMarkup(true)}<div class="calendar-detail">${dayRecords(selectedDate).filter(record=>record.type==='task').map(record=>taskLine(record,selectedDate)).join('')||empty('Нет задач на этот день.')}</div></section>`:taskLayout==='cards'?`<div class="card-grid">${list.map(record=>recordCard(record,{body:taskLine(record)})).join('')}</div>${list.length?'':empty('Нет задач.','task')}`:`<div class="panel">${list.length?list.map(record=>taskLine(record,record.date&&record.repeat!=='none'&&record.date>today()?record.date:today())).join(''):empty('Нет задач в этом списке.','task')}</div>`);
}
function renderProjects(){return header('Проекты','Задачи, материалы, события и идеи вокруг одной цели.',addButton('project','Новый проект'))+folderBar('projects')+`<div class="card-grid">${activeRecords(records('project')).map(project=>{const tasks=records('task').filter(item=>item.projectId===project.id),done=tasks.filter(item=>taskCompleted(item)).length;return recordCard(project,{body:`<small>${done} из ${tasks.length} задач</small><div class="project-progress"><span style="width:${tasks.length?done/tasks.length*100:0}%"></span></div><button class="secondary" data-action="project-details" data-id="${esc(project.id)}">Связанные материалы</button>`});}).join('')}</div>${records('project').length?'':empty('Создай первый проект.','project')}`;}
function renderCalendar(){
  const list=dayRecords(selectedDate);
  const date=fromDate(selectedDate);
  const memories=all().filter(item=>item.date&&item.date!==selectedDate&&fromDate(item.date).getDate()===date.getDate()&&((state.settings.showYearMemory&&fromDate(item.date).getMonth()===date.getMonth()&&fromDate(item.date).getFullYear()<date.getFullYear())||(state.settings.showMonthMemory&&(()=>{const last=new Date(date);last.setMonth(last.getMonth()-1);return dateKey(last)===item.date;})())));
  return header('Календарь','Планы, напоминания, рабочие дни и история.',addButton('event','Новое событие'))+`<div class="toolbar">${[['month','Месяц'],['week','Неделя'],['day','День']].map(([value,label])=>`<button class="pill ${calendarMode===value?'active':''}" data-action="calendar-mode" data-value="${value}">${label}</button>`).join('')}<span class="spacer"></span><button class="secondary" data-action="schedule">Мой график</button></div><div class="section-stack"><section class="panel">${calendarMarkup(true)}<div class="calendar-detail"><div class="section-heading"><h2>${formatDate(selectedDate)}</h2><div class="toolbar" style="margin:0">${addButton('task','Задача',`data-date="${selectedDate}"`)}${addButton('event','Событие',`data-date="${selectedDate}"`)}${addButton('reminder','Напоминание',`data-date="${selectedDate}"`)}</div></div>${list.length?list.map(item=>item.type==='task'?taskLine(item,selectedDate):recordRow(item,item.time||typeMeta[item.type][0])).join(''):empty('На этот день пока ничего нет.')}</div></section>${memories.length?panel('memories','Воспоминания','❋',memories.map(item=>recordRow(item,item.date)).join(''),''):''}</div>`;
}

function paydayDays(){const days=state.settings.salaryDays;if(Array.isArray(days)&&days.length===2)return days.map(day=>Math.max(1,Math.min(31,Number(day)||10))).sort((a,b)=>a-b);return [10,25];}
function paydaysInMonth(year,month){const limit=new Date(year,month+1,0).getDate();return [...new Set(paydayDays().map(day=>dateKey(new Date(year,month,Math.min(day,limit)))))].sort();}
function paydayAround(reference,offset=0){const date=fromDate(reference);const points=[];const span=Math.ceil(Math.abs(offset)/2)+3;for(let i=-span;i<=span;i++)points.push(...paydaysInMonth(date.getFullYear(),date.getMonth()+i));const index=points.findLastIndex(day=>day<=reference)+offset;return [points[index],points[index+1]];}
function financePeriod(){
  if(financeMode==='salary'){const [start,next]=paydayAround(today(),financeOffset);const end=fromDate(next);end.setDate(end.getDate()-1);return [start,dateKey(end)];}
  const now=new Date();now.setDate(1);now.setMonth(now.getMonth()+financeOffset);return [dateKey(now),dateKey(new Date(now.getFullYear(),now.getMonth()+1,0))];
}
const financeCategories={income:['Зарплата','Аванс','Подарок','Возврат','Подработка','Другие доходы'],expense:['Продукты','Дом','Транспорт','Здоровье','Одежда','Подарки','Подписки','Развлечения','Обязательные платежи','Другое']};
const sumAmounts=list=>list.reduce((sum,record)=>sum+Number(record.amount||0),0);
function financeAction(mode,icon,title,desc){return `<button class="finance-action ${mode}" data-action="finance-new" data-mode="${mode}"><span class="finance-action-icon">${icon}</span><span><strong>${title}</strong><small>${desc}</small></span><span class="finance-action-arrow">＋</span></button>`;}
function financeEntry(record){const income=record.direction==='income';return `<button class="finance-entry" data-action="edit" data-id="${esc(record.id)}"><span class="finance-entry-icon ${income?'income':'expense'}">${income?'↙':'↗'}</span><span class="finance-entry-label"><strong>${esc(record.title||record.category||'Операция')}</strong><small>${esc(record.category||'Без категории')} · ${formatDate(record.date)}</small></span><strong class="${income?'amount-in':'amount-out'}">${income?'+':'−'}${money(record.amount)}</strong><span class="finance-entry-arrow">›</span></button>`;}
function renderFinance(){
  const [start,end]=financePeriod();const allFinance=records('finance');const list=allFinance.filter(record=>record.date>=start&&record.date<=end);const actual=list.filter(record=>record.status!=='plan');const incomes=actual.filter(item=>item.direction==='income'&&!item.openingBalance),expenses=actual.filter(item=>item.direction!=='income'&&!item.openingBalance),plans=list.filter(item=>item.status==='plan'&&item.direction!=='income');const income=sumAmounts(incomes),expense=sumAmounts(expenses),plan=sumAmounts(plans);const total=balance(allFinance.filter(record=>record.date<=today()));const opening=balance(allFinance.filter(record=>record.date<start))+balance(actual.filter(record=>record.openingBalance));const closing=opening+income-expense;const next=paydayAround(today())[1];
  const categories=[...new Set(expenses.map(record=>record.category||'Другое'))].map(category=>[category,sumAmounts(expenses.filter(record=>(record.category||'Другое')===category))]).sort((a,b)=>b[1]-a[1]);
  const shown=actual.filter(record=>financeFilter==='all'||record.direction===financeFilter).sort((a,b)=>`${b.date} ${b.createdAt}`.localeCompare(`${a.date} ${a.createdAt}`));
  return header('Финансы','')+`<div class="finance-top"><section class="finance-balance"><div class="finance-balance-art"></div><div class="finance-balance-content"><span>Сколько денег сейчас</span><strong>${money(total)}</strong><button class="finance-balance-link" data-action="finance-new" data-mode="opening">${allFinance.some(record=>record.status!=='plan')?'Уточнить начальный остаток':'Указать, сколько уже есть'} ›</button><small>Следующая зарплата — ${formatDate(next)}</small></div></section><section class="finance-how"><h2>Что записать?</h2>${financeAction('income','↙','Получила деньги','Зарплата, перевод, возврат')}${financeAction('expense','↗','Потратила деньги','Покупки, оплата, счета')}${financeAction('plan','✿','Запланировать расход','То, на что хочешь отложить деньги')}</section></div><section class="finance-period-panel"><div class="finance-period-top"><div><h2>Мой бюджет</h2><p class="muted">${formatDate(start)} — ${formatDate(end)}</p></div><div class="finance-period-controls"><button class="secondary" data-action="finance-prev" aria-label="Предыдущий период">‹</button><button class="secondary" data-action="finance-current">Текущий</button><button class="secondary" data-action="finance-next" aria-label="Следующий период">›</button></div></div><div class="toolbar"><button class="pill ${financeMode==='salary'?'active':''}" data-action="finance-mode" data-value="salary">Между зарплатами</button><button class="pill ${financeMode==='month'?'active':''}" data-action="finance-mode" data-value="month">За месяц</button><span class="spacer"></span><button class="ghost" data-action="payday-settings">Зарплата ${paydayDays().join(' и ')} числа ⚙</button></div><div class="finance-summary"><div><small>Было в начале</small><strong>${money(opening)}</strong></div><div class="income"><small>Получила</small><strong>+${money(income)}</strong></div><div class="expense"><small>Потратила</small><strong>−${money(expense)}</strong></div><div><small>Осталось по записям</small><strong>${money(closing)}</strong></div></div></section><div class="finance-detail-grid"><section class="panel finance-plans"><div class="section-heading"><h2>План расходов</h2><button class="ghost" data-action="finance-new" data-mode="plan">＋ Добавить</button></div>${plans.length?`<div class="plan-summary"><span>Запланировано</span><strong>${money(plan)}</strong></div>${plans.map(item=>{const planned=Number(item.amount||0);const linked=sumAmounts(expenses.filter(expense=>expense.planId===item.id));const ratio=planned?Math.min(100,linked/planned*100):0;return `<div class="finance-plan-line"><div class="finance-plan-head"><button class="plan-title" data-action="edit" data-id="${esc(item.id)}">${esc(item.title||item.category||'План')}</button><strong>${money(planned)}</strong></div><div class="plan-progress"><span style="width:${ratio}%"></span></div><div class="finance-plan-foot"><small>Потрачено ${money(linked)} · осталось ${money(Math.max(0,planned-linked))}</small><button class="ghost" data-action="finance-new" data-mode="expense" data-plan="${esc(item.id)}">Учесть расход</button></div></div>`;}).join('')}`:`<div class="finance-empty"><span>✿</span><p>Запланируй обязательные платежи, покупки или другие траты.</p><button class="secondary" data-action="finance-new" data-mode="plan">＋ Первый план</button></div>`}</section><section class="panel finance-categories"><div class="section-heading"><h2>Куда ушли деньги</h2></div>${categories.length?categories.map(([category,amount],index)=>`<div class="finance-category"><span class="finance-category-dot color-${index%5}"></span><span>${esc(category)}</span><strong>${money(amount)}</strong><div class="finance-category-track"><span style="width:${expense?amount/expense*100:0}%"></span></div></div>`).join(''):`<div class="finance-empty"><span>↗</span><p>Здесь появятся категории после первого расхода.</p><button class="secondary" data-action="finance-new" data-mode="expense">＋ Записать расход</button></div>`}</section></div><section class="panel finance-ledger"><div class="section-heading"><h2>Мои операции</h2><span class="muted">${shown.length} записей</span></div><div class="toolbar">${[['all','Все'],['income','Доходы'],['expense','Расходы']].map(([value,label])=>`<button class="pill ${financeFilter===value?'active':''}" data-action="finance-filter" data-value="${value}">${label}</button>`).join('')}</div>${shown.length?shown.map(financeEntry).join(''):`<div class="finance-empty"><span>₽</span><p>Когда запишешь доход или расход, он появится здесь.</p></div>`}</section>`;
}
function collectionCard(record){const members=records('card').filter(item=>item.collectionId===record.id);const file=record.files?.find(item=>item.mime?.startsWith('image/'));return `<article class="record-card cover-card"><button class="cover" data-action="open-collection" data-id="${esc(record.id)}" style="background-image:${file?'none':"url('assets/botanical.jpeg')"}">${file?`<img src="${esc(file.data)}" alt="">`:'❋'}</button><div class="cover-content"><div class="card-top"><h3 data-action="open-collection" data-id="${esc(record.id)}">${esc(record.title)}</h3>${star(record)}</div><p class="muted">${members.length} материалов</p><div class="card-bottom"><button class="ghost" data-action="open-collection" data-id="${esc(record.id)}">Открыть доску ›</button><button class="ghost" data-action="edit" data-id="${esc(record.id)}">Изменить</button></div></div></article>`;}
function renderCollections(){
  if(activeCollection){const collection=getRecord(activeCollection);if(!collection||collection.deletedAt){activeCollection='';return renderCollections();}const list=records('card').filter(record=>record.collectionId===collection.id);return `<button class="ghost" data-action="close-collection">‹ Все коллекции</button>`+header(collection.title,'Визуальная доска',addButton('card','Добавить карточку',`data-collection="${esc(collection.id)}"`))+`<div class="board-layout">${list.map(record=>recordCard(record,{body:record.files?.filter(file=>file.mime?.startsWith('image/')).map(file=>`<img style="width:100%;border-radius:8px" src="${esc(file.data)}" alt="${esc(file.name)}">`).join('')||''})).join('')}</div>${list.length?'':empty('Добавь фотографии, ссылки, заметки и идеи на эту доску.')}`;}
  const list=activeRecords(records('collection'));
  return header('Коллекции','Доски вдохновения, референсы и любимые материалы.',addButton('collection','Новая коллекция'))+folderBar('collections')+`<div class="card-grid">${list.map(collectionCard).join('')}</div>${list.length?'':empty('Создай свою первую доску.','collection')}`;
}
function renderWishes(){const statuses=['Хочу','Планирую купить','Куплено','Больше не хочу'];const list=activeRecords(records('wish'));return header('Хотелки и идеи','Сохраняй то, что хочется воплотить или купить.',addButton('wish','Новая хотелка'))+`<div class="toolbar"><button class="pill ${listFilter==='all'?'active':''}" data-action="list-filter" data-value="all">Все</button>${statuses.map(status=>`<button class="pill ${listFilter===status?'active':''}" data-action="list-filter" data-value="${status}">${status}</button>`).join('')}</div>`+folderBar('wishes')+`<div class="card-grid">${list.map(record=>recordCard(record,{body:`<span class="badge">${esc(record.status||'Хочу')}</span>${record.amount?`<strong>${money(record.amount)}</strong>`:''}${record.url&&linksAllowed.test(record.url)?`<a class="ghost" href="${esc(record.url)}" target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a>`:''}`})).join('')}</div>${list.length?'':empty('Сохрани первую хотелку.','wish')}`;}
const wellnessSlots=[['morning','Утро','☀','До полудня'],['day','День','✿','После полудня'],['evening','Вечер','☾','Перед сном']];
function slotForTime(time){const hour=Number(String(time||'12:00').slice(0,2));return hour<12?'morning':hour<18?'day':'evening';}
function wellnessSlot(record){return record.slot||slotForTime(record.time);}
function wellnessKind(record){return record.status==='Эпизод'?'episode':'check';}
function symptomBadges(record){return (record.symptomTags||[]).length?`<div class="symptom-badges">${record.symptomTags.map(symptom=>`<span>${esc(symptom)}</span>`).join('')}</div>`:'';}
function quickSymptomMarkup(){return `<section class="symptom-quick panel"><div class="section-heading"><h2>Что беспокоит сейчас?</h2></div><div class="symptom-options">${symptomOptions.map(symptom=>`<button class="symptom-choice ${quickSymptoms.includes(symptom)?'chosen':''}" aria-pressed="${quickSymptoms.includes(symptom)}" data-action="symptom-toggle" data-value="${esc(symptom)}"><span class="symptom-check">${quickSymptoms.includes(symptom)?'✓':'＋'}</span>${esc(symptom)}</button>`).join('')}</div><div class="symptom-actions"><button class="primary" data-action="symptom-save" ${quickSymptoms.length?'':'disabled'}>Сохранить отметку</button><button class="secondary" data-action="symptom-detail" ${quickSymptoms.length?'':'disabled'}>Добавить подробности</button></div></section>`;}
function wellnessRow(record){const episode=wellnessKind(record)==='episode',mood=moods[Number(record.mood)-1],physical=moods[Number(record.physical)-1];const details=episode?[record.duration,record.intensity!==''&&record.intensity!=null?`Выраженность ${record.intensity}/10`:'',record.ongoing?'Продолжается':'']:[physical?`Самочувствие: ${physical[1]}`:'',mood?`Настроение: ${mood[1]}`:'',record.energy!==''&&record.energy!=null?`Энергия ${record.energy}/10`:''];const body=record.symptoms||plain(record.content)||record.context||'';return `<article class="wellness-entry ${episode?'episode-entry':''}" data-action="edit" data-id="${esc(record.id)}"><div class="wellness-time">${esc(record.time||'—')}</div><div class="wellness-entry-icon">${episode?'✦':moodFace(record.mood||record.physical)}</div><div class="wellness-entry-content"><div class="wellness-entry-title"><strong>${esc(episode?(record.title||'Эпизод симптомов'):(wellnessSlots.find(slot=>slot[0]===wellnessSlot(record))?.[1]||'Отметка'))}</strong><span class="badge ${episode?'rose':''}">${episode?'Эпизод':'Короткая отметка'}</span></div>${symptomBadges(record)}${details.filter(Boolean).length?`<div class="wellness-entry-meta">${esc(details.filter(Boolean).join(' · '))}</div>`:''}${body?`<p class="wellness-entry-text">${esc(body)}</p>`:''}</div><span class="wellness-open">›</span></article>`;}
function renderWellness(){
  const allWellness=records('wellness');const todays=allWellness.filter(record=>record.date===today()&&wellnessKind(record)==='check');
  const list=allWellness.filter(record=>(wellnessFilter==='all'||wellnessKind(record)===wellnessFilter)&&(wellnessDateFilter==='all'||wellnessDateFilter===record.date)).sort((a,b)=>`${b.date||''} ${b.time||''}`.localeCompare(`${a.date||''} ${a.time||''}`));
  const days=[...new Set(list.map(record=>record.date||updated(record)))];
  return header('Самочувствие','Дневник наблюдений за собой.')+`<div class="wellness-cover"><div><span class="wellness-date">${esc(browserDate())}</span><h2>Как ты себя чувствуешь?</h2><p>Отмечай самочувствие, когда удобно.</p></div><div class="wellness-cover-art"></div></div><section class="wellness-check-section"><div class="section-heading"><h2>Отметки на сегодня</h2><button class="ghost" data-action="wellness-new" data-mode="check">＋ Свободная отметка</button></div><div class="wellness-slots">${wellnessSlots.map(([id,label,icon,desc])=>{const check=[...todays].reverse().find(item=>wellnessSlot(item)===id);return `<button class="wellness-slot ${id} ${check?'filled':''}" data-action="${check?'edit':'wellness-new'}" ${check?`data-id="${esc(check.id)}"`:`data-mode="check" data-slot="${id}"`}><span class="slot-icon">${icon}</span><span class="slot-text"><strong>${label}</strong><small>${check?`${moods[Number(check.physical||check.mood)-1]?.[1]||'Отмечено'} · ${esc(check.time||'')}`:desc}</small></span><span class="slot-add">${check?'✓':'＋'}</span></button>`;}).join('')}</div></section>${quickSymptomMarkup()}<section class="episode-action"><div class="episode-icon">✦</div><div><h2>Приступ или необычные симптомы</h2><p>Зафиксировать начало, длительность, ощущения и обстоятельства.</p></div><button class="primary" data-action="wellness-new" data-mode="episode">＋ Записать эпизод</button></section><section class="wellness-history"><div class="section-heading"><h2>Дневник</h2><button class="secondary" data-action="wellness-export">Экспорт для врача</button></div><div class="toolbar wellness-toolbar">${[['all','Все записи'],['check','Отметки'],['episode','Эпизоды']].map(([value,label])=>`<button class="pill ${wellnessFilter===value?'active':''}" data-action="wellness-filter" data-value="${value}">${label}</button>`).join('')}<span class="spacer"></span><input type="date" id="wellness-date-filter" value="${wellnessDateFilter==='all'?'':esc(wellnessDateFilter)}" aria-label="Выбрать дату"><button class="ghost" data-action="wellness-date-reset">Все даты</button></div>${days.length?days.map(day=>`<section class="wellness-day"><div class="wellness-day-heading"><span>${esc(formatDate(day))}</span><small>${day===today()?'Сегодня':esc(fromDate(day).toLocaleDateString('ru-RU',{weekday:'long'}))}</small></div><div>${list.filter(record=>(record.date||updated(record))===day).map(wellnessRow).join('')}</div></section>`).join(''):`<div class="wellness-empty"><span>❋</span><h3>Здесь появятся твои наблюдения</h3><p>Можно начать с любой короткой отметки или записи эпизода.</p></div>`}</section>`;
}
function renderInbox(){return header('Входящие','Всё, что хочется быстро сохранить и разобрать позже.',addButton('inbox','Быстрая запись'))+cardGrid(latest(records('inbox')),'Входящие пока пусты.','inbox');}
function renderFavorites(){const items=latest(all().filter(record=>record.favorite||record.pinned));return header('Избранное','Закреплённые и любимые материалы из всех разделов.')+`<div class="section-stack"><div><div class="section-heading"><h2>Закреплённое</h2></div>${cardGrid(items.filter(record=>record.pinned),'Пока нет закреплённых записей.')}</div><div><div class="section-heading"><h2>Избранное</h2></div>${cardGrid(items.filter(record=>record.favorite),'Отметь любую запись звёздочкой.')}</div></div>`;}
function allFiles(){return all().flatMap(record=>(record.files||[]).map(file=>({...file,recordId:record.id,recordTitle:record.title})));}
function fileKind(file){if(file.mime?.startsWith('image/')||/\.(jpe?g|png|gif|webp|heic|avif)$/i.test(file.name||''))return 'image';if(file.mime?.startsWith('video/')||/\.(mp4|webm|mov)$/i.test(file.name||''))return 'video';if(file.mime?.startsWith('audio/')||/\.(mp3|m4a|wav|ogg|flac|aac)$/i.test(file.name||''))return 'audio';return 'file';}
function renderMedia(){const files=allFiles().filter(file=>mediaFilter==='all'||fileKind(file)===mediaFilter);return header('Медиатека','Все фотографии, видео, музыка и файлы из пространства.',addButton('media','Загрузить файлы'))+`<div class="toolbar">${[['all','Все'],['image','Фото'],['video','Видео'],['audio','Музыка'],['file','Документы']].map(([value,label])=>`<button class="pill ${mediaFilter===value?'active':''}" data-action="media-filter" data-value="${value}">${label}</button>`).join('')}</div><div class="card-grid">${files.map(file=>`<article class="record-card media-card"><div data-action="view-file" data-id="${esc(file.recordId)}" data-file="${esc(file.id)}">${fileKind(file)==='image'?`<img src="${esc(file.data)}" alt="${esc(file.name)}">`:fileKind(file)==='video'?`<video src="${esc(file.data)}" muted></video>`:`<div class="file-symbol">${fileKind(file)==='audio'?'♫':'▧'}</div>`}</div><h3 data-action="view-file" data-id="${esc(file.recordId)}" data-file="${esc(file.id)}">${esc(file.name)}</h3><div class="card-bottom"><button class="ghost" data-action="edit" data-id="${esc(file.recordId)}">${esc(file.recordTitle)}</button><small>${Math.round((file.size||0)/1024)} КБ</small></div></article>`).join('')}</div>${files.length?'':empty('Загруженные материалы появятся здесь.','media','Загрузить файлы')}`;}
function dueNotifications(){const now=new Date();return all().filter(record=>{const target=record.reminderDate||((record.type==='reminder'||record.type==='event')?record.date:'');const time=record.reminderTime||record.time||'00:00';return target&&new Date(`${target}T${time}`)<=now&&!record.dismissed&&!record.deletedAt&&!(record.workOnly&&workingDay(today())===false)&&!(record.type==='task'&&taskCompleted(record));});}
function renderNotifications(){const list=dueNotifications();return header('Уведомления','Напоминания об актуальных делах и событиях.')+`<div class="panel">${list.length?list.map(record=>`<div class="entry-line"><span class="panel-icon">♧</span><div class="item-main" data-action="edit" data-id="${esc(record.id)}"><strong>${esc(record.title)}</strong><small>${esc(record.reminderDate||record.date)} ${esc(record.reminderTime||record.time||'')}</small></div><button class="secondary" data-action="dismiss" data-id="${esc(record.id)}">Прочитано</button></div>`).join(''):empty('Новых напоминаний нет.')}</div>`;}
function renderTrash(){const list=latest(state.records.filter(record=>record.deletedAt));return header('Корзина','Удалённые записи можно восстановить.')+`<div class="panel">${list.length?list.map(record=>`<div class="entry-line"><span class="panel-icon">${typeMeta[record.type][1]}</span><div class="item-main"><strong>${esc(record.title)}</strong><small>Удалено ${esc(record.deletedAt.slice(0,10))}</small></div><button class="secondary" data-action="restore" data-id="${esc(record.id)}">Восстановить</button><button class="secondary danger" data-action="purge" data-id="${esc(record.id)}">Удалить</button></div>`).join(''):empty('Корзина пуста.')}</div>`;}
function renderSettings(){const s=state.settings, info=SpaceStorage.info();return header('Настройки','Сделай пространство своим.')+`<div class="settings-grid"><section class="panel"><h2>Личное оформление</h2><div class="form-line"><label for="profile-name">Как к тебе обращаться</label><input id="profile-name" value="${esc(s.name)}" placeholder="Имя"></div><span class="field-label">Тема</span><div class="theme-options">${[['green','Зелень','#dce5cc'],['rose','Роза','#f1d8d1'],['cream','Крем','#efe2c4']].map(([value,label,color])=>`<button class="theme-option ${s.theme===value?'active':''}" style="background:${color}" data-action="theme" data-value="${value}">${label}</button>`).join('')}</div><button class="secondary" data-action="profile-save">Сохранить имя</button><button class="secondary" data-action="dashboard-settings">Настроить главную</button></section><section class="panel"><h2>Мой график</h2><p class="profile-note">Цикл ${s.workDays}/${s.offDays}. ${s.scheduleStart?`Начало ${formatDate(s.scheduleStart)}.`:'Дата начала ещё не задана.'}</p><button class="secondary" data-action="schedule">Открыть календарь смен</button><h2>Календарь</h2><label class="checkbox-row"><input type="checkbox" data-setting="showMonthMemory" ${s.showMonthMemory?'checked':''}> Воспоминания прошлого месяца</label><label class="checkbox-row"><input type="checkbox" data-setting="showYearMemory" ${s.showYearMemory?'checked':''}> Воспоминания прошлых лет</label></section><section class="panel"><h2>Финансы</h2><p class="profile-note">Зарплата ${paydayDays().join(' и ')} числа каждого месяца.</p><button class="secondary" data-action="payday-settings">Изменить даты зарплаты</button></section><section class="panel"><h2>Данные и резервные копии</h2><p class="profile-note">Данные хранятся в базе браузера. ${info.demo?'Это локальная проверка обмена. Данные не отправляются в Supabase.':info.cloud?'Облачный обмен с Supabase. На устройстве также хранится локальная копия.':info.localOnly?'На этом устройстве. Для переноса используй экспорт и импорт.':info.server?'Локальный сервер сохраняет независимую копию.':'При запуске через start.cmd доступна серверная копия.'}</p><button class="secondary" data-action="export">Экспорт всех данных (JSON)</button><button class="secondary" data-action="import">Импорт резервной копии</button>${info.localOnly?"":`<button class="secondary" data-action="sync">Синхронизировать</button>`}${info.conflict?`<button class="secondary danger" data-action="conflict">Разрешить конфликт копий</button>`:''}<p class="profile-note">Записей ${all().length}; вложений ${allFiles().length}; в корзине ${state.records.filter(record=>record.deletedAt).length}.</p></section><section class="panel"><h2>Разделы, теги и шаблоны</h2><button class="secondary" data-action="section-new">＋ Свой раздел</button>${state.extraSections.map(section=>`<button class="secondary" data-action="section-edit" data-id="${esc(section.id)}">${esc(section.name)} · Изменить</button>`).join('')}<button class="secondary" data-action="manage-tags">Управление тегами</button><button class="secondary" data-action="templates">Шаблоны записей</button></section><section class="panel"><h2>Напоминания</h2><label class="checkbox-row"><input type="checkbox" data-setting="notifications" ${s.notifications?'checked':''}> Уведомления внутри приложения</label><div class="form-row"><div class="form-line"><label>Тихие часы с</label><input type="time" id="quiet-start" value="${esc(s.quietStart)}"></div><div class="form-line"><label>До</label><input type="time" id="quiet-end" value="${esc(s.quietEnd)}"></div></div><button class="secondary" data-action="quiet-save">Сохранить</button><p class="profile-note">Напоминания отображаются в центре уведомлений. Push при закрытом приложении пока недоступны.</p></section></div>`;}

function render(){
  document.body.dataset.theme=state.settings.theme;
  renderNav();
  const label=pages[page]?.[0]||customName(page);
  $('#breadcrumb').textContent=`Моё пространство / ${label}`;
  $('#notification-dot').hidden=!dueNotifications().length;
  const renderers={home:renderHome,notes:renderNotes,tasks:renderTasks,projects:renderProjects,calendar:renderCalendar,finance:renderFinance,collections:renderCollections,wishes:renderWishes,wellness:renderWellness,inbox:renderInbox,favorites:renderFavorites,media:renderMedia,notifications:renderNotifications,settings:renderSettings,trash:renderTrash};
  $('#content').innerHTML=renderers[page]?renderers[page]():renderNotes(page);
  prepareAppearance();
  prepareBulkSelection();
}

function prepareBulkSelection(){
  const content=$('#content');
  if(['home','settings','notifications','media'].includes(page))return;
  const candidates=new Map();
  const selector=page==='trash'?'[data-action="restore"][data-id]':'[data-action="edit"][data-id]';
  for(const target of content.querySelectorAll(selector)){
    const id=target.dataset.id;
    if(!getRecord(id))continue;
    let container=target.closest('.record-card,.task-line,.entry-line,.wellness-entry,tr')||target;
    if(container===target&&target.tagName==='BUTTON'){
      const wrapper=document.createElement('div');
      target.replaceWith(wrapper);wrapper.append(target);container=wrapper;
    }
    if(!candidates.has(container))candidates.set(container,id);
  }
  if(!candidates.size)return;
  const visible=new Set(candidates.values());
  for(const id of bulkIds)if(!visible.has(id))bulkIds.delete(id);
  const bar=document.createElement('div');
  bar.className='bulk-toolbar';
  const button=(label,action,style='secondary')=>{
    const element=document.createElement('button');
    element.type='button';element.className=style;element.textContent=label;element.onclick=action;bar.append(element);
    return element;
  };
  if(!bulkMode){
    button('☑ Выбрать несколько',()=>{bulkMode=true;render();});
  }else{
    const count=document.createElement('strong');
    count.textContent='Выбрано: '+bulkIds.size;bar.append(count);
    button('Выбрать всё',()=>{visible.forEach(id=>bulkIds.add(id));render();});
    button('Снять выбор',()=>{bulkIds.clear();render();});
    const apply=(operation)=>{
      if(!bulkIds.size)return;
      const selected=state.records.filter(record=>bulkIds.has(record.id));
      operation(selected);
      bulkIds.clear();bulkMode=false;save();toast('Изменения применены');
    };
    const actions=[];
    if(page==='trash')actions.push(button('Восстановить',()=>apply(items=>items.forEach(item=>delete item.deletedAt))));
    else{
      actions.push(button('В избранное',()=>apply(items=>items.forEach(item=>item.favorite=true))));
      actions.push(button('В список / папку',()=>bulkFolderDialog(apply)));
      actions.push(button('Добавить тег',()=>bulkTagDialog(apply)));
      actions.push(button('В корзину',()=>apply(items=>items.forEach(item=>item.deletedAt=new Date().toISOString())),'secondary danger'));
    }
    actions.forEach(action=>action.disabled=!bulkIds.size);
    button('Готово',()=>{bulkIds.clear();bulkMode=false;render();});
    for(const [container,id] of candidates){
      container.classList.add('bulk-selectable');
      container.classList.toggle('bulk-selected',bulkIds.has(id));
      container.dataset.bulkId=id;
      const label=document.createElement('label');
      label.className='bulk-select-label';
      const check=document.createElement('input');
      check.type='checkbox';check.checked=bulkIds.has(id);
      check.setAttribute('aria-label','Выбрать '+getRecord(id).title);
      label.append(check);
      label.onclick=event=>event.stopPropagation();
      check.onchange=()=>{check.checked?bulkIds.add(id):bulkIds.delete(id);render();};
      container.prepend(label);
    }
  }
  content.prepend(bar);
}

function bulkFolderDialog(apply){
  const selected=state.records.filter(record=>bulkIds.has(record.id));
  const sections=new Set(selected.map(record=>record.section||typeMeta[record.type][2]));
  if(sections.size!==1){toast('Выбери записи из одного раздела для переноса в папку.');return;}
  const section=[...sections][0];
  showModal('Перенести в список / папку',`<form id="bulk-folder-form">${selectField('Папка или список','folder',folderOptions(section),'')}${field('Или создать новый список / папку','new-folder','','text','placeholder="Название"')}<div class="modal-actions"><button type="submit" class="primary">Перенести</button></div></form>`);
  $('#bulk-folder-form').onsubmit=event=>{
    event.preventDefault();const data=new FormData(event.target), name=String(data.get('new-folder')||'').trim();
    let folder=data.get('folder');
    if(name){folder=uid();state.folders.push({id:folder,section,parentId:'',name,icon:'▰'});}
    modal.close();apply(items=>items.forEach(item=>item.folderId=folder));
  };
}
function bulkTagDialog(apply){
  showModal('Добавить тег',`<form id="bulk-tag-form">${field('Тег','tag','','text','required')}<div class="modal-actions"><button type="submit" class="primary">Добавить</button></div></form>`);
  $('#bulk-tag-form').onsubmit=event=>{
    event.preventDefault();const tag=String(new FormData(event.target).get('tag')).trim().replace(/^#/,'');
    if(!tag)return;
    modal.close();apply(items=>items.forEach(item=>item.tags=[...new Set([...(item.tags||[]),tag])]));
  };
}

function showModal(title,body){if(modal.open)modal.close();$('#modal-title').textContent=title;$('#modal-body').innerHTML=body;modal.showModal();}
function closeModal(){ if(editorDirty) commitDraft(false); clearTimeout(autosaveTimer);editingId=null;editorDirty=false;if(modal.open)modal.close(); }
const field=(label,name,value='',type='text',extra='')=>`<div class="form-line"><label for="field-${name}">${esc(label)}</label><input type="${type}" id="field-${name}" name="${name}" value="${esc(value)}" ${extra}></div>`;
const area=(label,name,value='')=>`<div class="form-line"><label for="field-${name}">${esc(label)}</label><textarea id="field-${name}" name="${name}" rows="3">${esc(value)}</textarea></div>`;
function selectField(label,name,values,value=''){return `<div class="form-line"><label for="field-${name}">${esc(label)}</label><select name="${name}" id="field-${name}">${values.map(option=>{const [key,text]=Array.isArray(option)?option:[option,option];return `<option value="${esc(key)}" ${String(key)===String(value)?'selected':''}>${esc(text)}</option>`;}).join('')}</select></div>`;}
function checkbox(label,name,checked){return `<label class="checkbox-row"><input type="checkbox" name="${name}" ${checked?'checked':''}>${label}</label>`;}
function editorHTML(value){return `<div class="form-line"><label>Содержание</label><div class="editor-toolbar" aria-label="Форматирование">${[['bold','<b>Ж</b>'],['italic','<i>К</i>'],['underline','<u>Ч</u>'],['strikeThrough','<s>З</s>'],['formatBlock','H2'],['insertUnorderedList','• Список'],['insertOrderedList','1.'],['indent','→'],['formatBlockQuote','❝'],['insertHorizontalRule','―'],['link','↗'],['table','▦'],['mark','▨'],['undo','↶'],['redo','↷']].map(([command,label])=>`<button type="button" data-action="format" data-command="${command}">${label}</button>`).join('')}<input type="color" id="editor-color" title="Цвет текста" value="#536745" style="width:32px;height:29px;min-height:0"></div><div id="rich-editor" class="editor" contenteditable="true" data-placeholder="Запиши то, что хочется сохранить…">${sanitize(value||'')}</div></div>`;}
function folderOptions(section){const folders=state.folders.filter(folder=>folder.section===section);function label(folder){let path=[folder.name],parent=folder.parentId,seen=new Set();while(parent&&!seen.has(parent)){seen.add(parent);const next=folders.find(item=>item.id===parent);if(!next)break;path.unshift(next.name);parent=next.parentId;}return path.join(' / ');}return [['','Без папки'],...folders.map(folder=>[folder.id,label(folder)])];}

function createRecord(type,opts={}){
  const timestamp=new Date().toISOString();
  const seed=opts.seed||{},seedText=String(seed.text||'').trim();const textTitle=seedText.split('\n')[0].slice(0,72);const title=['note','inbox','media','wellness'].includes(type)?'':textTitle;
  return {id:uid(),type,title,content:esc(seedText).replace(/\n/g,'<br>'),symptoms:type==='wellness'?seedText:'',createdAt:timestamp,updatedAt:timestamp,tags:[],files:seed.files||[],versions:[],favorite:false,pinned:false,folderId:activeFolder||'',section:type==='note'&&state.extraSections.some(section=>section.id===page)?page:typeMeta[type][2],date:opts.date||(['event','finance','wellness','reminder'].includes(type)?today():''),status:type==='wish'?'Хочу':type==='finance'?'fact':type==='project'?'В процессе':type==='wellness'?'Отметка':'',direction:'expense',repeat:'none',collectionId:opts.collection||activeCollection||'',projectId:opts.project||'',mood:opts.mood||'',time:type==='wellness'?new Date().toTimeString().slice(0,5):'',linkedIds:[]};
}
let formRecord=null;
let formFiles=[];
let formLinkedIds=[];
let isExisting=false;
function conditionOptions(name,selected){return `<div class="wellness-choice-row">${moods.map(([,label],index)=>`<label class="wellness-choice"><input type="radio" name="${name}" value="${index+1}" ${String(selected)===String(index+1)?'checked':''}>${moodFace(index+1)}<span>${label}</span></label>`).join('')}</div>`;}
function symptomFields(selected=[]){return `<div class="wellness-field-group"><label class="field-label">Какие симптомы?</label><div class="symptom-options">${symptomOptions.map(symptom=>`<label class="symptom-choice"><input type="checkbox" name="symptomTags" value="${esc(symptom)}" ${selected.includes(symptom)?'checked':''}><span class="symptom-check"></span>${esc(symptom)}</label>`).join('')}</div></div>`;}
function showPaydaySettings(){closeModal();const days=paydayDays();showModal('Когда приходит зарплата?',`<form id="payday-form"><p class="muted-line">Укажи два числа каждого месяца. Бюджет будет автоматически разделён на периоды между этими датами.</p><div class="form-row">${field('Первая выплата','paydayOne',days[0],'number','min="1" max="31" required')}${field('Вторая выплата','paydayTwo',days[1],'number','min="1" max="31" required')}</div><p class="muted-line">Если указанного числа нет в коротком месяце, используется последний день месяца.</p><div class="modal-actions"><button class="primary" type="submit">Сохранить</button></div></form>`);$('#payday-form').onsubmit=event=>{event.preventDefault();const a=Number($('#field-paydayOne').value),b=Number($('#field-paydayTwo').value);if(a===b){toast('Выбери два разных числа');return;}state.settings.salaryDays=[a,b].sort((x,y)=>x-y);closeModal();save();toast('Даты зарплаты сохранены');};}
let financeQuickSeed=null;
function showFinanceChoice(seed){closeModal();financeQuickSeed=seed;showModal('Что записать в финансы?',`<div class="finance-how">${financeAction('income','↙','Получила деньги','Доход')}${financeAction('expense','↗','Потратила деньги','Расход')}${financeAction('plan','✿','Запланировать расход','Будущая трата')}</div>`);}
function openFinanceEditor(id='',opts={}){
  closeModal();let existing=id?getRecord(id):null;let opening=opts.mode==='opening'||!!existing?.openingBalance;if(opening&&!existing)existing=records('finance').find(record=>record.openingBalance)||null;
  const plan=opts.plan?getRecord(opts.plan):null;let mode=opening?'opening':existing?(existing.status==='plan'?'plan':existing.direction==='income'?'income':'expense'):(opts.mode||'expense');
  const r=structuredClone(existing||createRecord('finance',opts));const [periodStart,periodEnd]=financePeriod();const actualDate=today()>=periodStart&&today()<=periodEnd?today():periodStart;
  if(!existing){r.date=actualDate;r.direction=mode==='income'?'income':'expense';r.status=mode==='plan'?'plan':'fact';if(plan){r.planId=plan.id;r.category=plan.category;r.title=plan.title;const paid=sumAmounts(records('finance').filter(record=>record.planId===plan.id&&record.status!=='plan'));r.amount=Math.max(0,Number(plan.amount||0)-paid)||'';}}
  if(opening&&!existing){const earliest=records('finance').filter(record=>record.status!=='plan').map(record=>record.date).filter(Boolean).sort()[0];r.date=earliest||today();r.direction='income';r.category='Начальный остаток';}
  const titles={income:'Получила деньги',expense:'Потратила деньги',plan:'Запланировать расход',opening:'Начальный остаток'};
  const categorySet=mode==='income'?financeCategories.income:financeCategories.expense;const custom=records('finance').filter(item=>item.direction===(mode==='income'?'income':'expense')).map(item=>item.category).filter(Boolean);const categories=[...new Set([...categorySet,...custom])];
  const amount=opening&&existing?.direction==='expense'?-Number(r.amount||0):r.amount||'';
  const categoryField=opening?'':`<div class="form-line"><label for="field-category">${mode==='income'?'Откуда пришли деньги?':'На что?'} </label><input id="field-category" name="category" list="finance-category-options" value="${esc(r.category||'')}" placeholder="${mode==='income'?'Например, зарплата':'Например, продукты'}"><datalist id="finance-category-options">${categories.map(item=>`<option value="${esc(item)}">`).join('')}</datalist><div class="finance-category-pills">${categories.slice(0,8).map(item=>`<button type="button" class="pill ${r.category===item?'active':''}" data-action="finance-pick-category" data-value="${esc(item)}">${esc(item)}</button>`).join('')}</div></div>`;
  showModal(titles[mode],`<form id="finance-form" class="finance-form">${opening?`<p class="muted-line">${existing?'Уточни, сколько денег было на дату начала учёта.':'Сколько денег у тебя уже было перед первой учтённой операцией?'}</p>`:''}<div class="finance-amount-field"><label for="field-amount">${opening?'Сколько было денег?':mode==='income'?'Сколько получила?':mode==='plan'?'Сколько планируешь потратить?':'Сколько потратила?'}</label><div class="finance-amount-input"><input type="number" id="field-amount" name="amount" step="0.01" ${opening?'':'min="0.01"'} value="${esc(amount)}" placeholder="0,00" required><span>₽</span></div></div>${categoryField}${field(mode==='plan'?'Когда планируешь?':'Дата','date',r.date||actualDate,'date','required')}${opening?'':field(mode==='plan'?'Что именно? (необязательно)':'Комментарий (необязательно)','title',r.autoTitle?'':r.title,'text','placeholder="Например, продукты на неделю"')}${plan?`<p class="muted-line">Будет учтено в плане «${esc(plan.title)}».</p>`:''}<div class="modal-actions">${existing?`<button type="button" class="secondary danger" data-action="delete" data-id="${esc(r.id)}">В корзину</button>`:''}<span class="spacer"></span><button type="button" class="secondary" data-action="close">Отмена</button><button type="submit" class="primary">${mode==='income'?'Добавить доход':mode==='expense'?'Добавить расход':mode==='plan'?'Сохранить план':'Сохранить остаток'}</button></div></form>`);
  $('#finance-form').onsubmit=event=>{event.preventDefault();const data=new FormData(event.target);const value=Number(data.get('amount'));if(!Number.isFinite(value)||(!opening&&value<=0))return;const category=String(data.get('category')||'').trim()||(opening?'Начальный остаток':mode==='income'?'Другие доходы':'Другое');const entered=String(data.get('title')||'').trim();const next={...r,amount:Math.abs(value),date:data.get('date'),direction:opening?(value<0?'expense':'income'):mode==='income'?'income':'expense',status:mode==='plan'?'plan':'fact',category,title:entered||category,autoTitle:!entered,openingBalance:opening,updatedAt:new Date().toISOString()};if(existing){const index=state.records.findIndex(item=>item.id===existing.id);state.records[index]=next;}else state.records.push(next);closeModal();save();toast(mode==='income'?'Доход записан':mode==='expense'?'Расход записан':mode==='plan'?'План сохранён':'Остаток сохранён');};
  $('#field-amount').focus();
}
function openWellnessEditor(id='',opts={}){
  closeModal();const existing=id?getRecord(id):null;const r=structuredClone(existing||createRecord('wellness',opts));const episode=opts.mode==='episode'||(existing&&wellnessKind(existing)==='episode');
  const slot=opts.slot||r.slot||slotForTime(r.time);const slotLabel=wellnessSlots.find(item=>item[0]===slot)?.[1];
  const common=`<div class="form-row">${field(episode?'Дата начала':'Дата','date',r.date||today(),'date','required')}${field(episode?'Время начала':'Время','time',r.time||new Date().toTimeString().slice(0,5),'time','required')}</div>`;
  const selectedSymptoms=r.symptomTags||opts.symptomTags||[];
  const quick=`<div class="wellness-field-group"><label class="field-label">Физическое самочувствие</label>${conditionOptions('physical',r.physical||'')}</div><div class="wellness-field-group"><label class="field-label">Настроение</label>${conditionOptions('mood',r.mood||opts.mood||'')}</div>${symptomFields(selectedSymptoms)}<div class="form-row">${field('Энергия (0–10)','energy',r.energy,'number','min="0" max="10" placeholder="Необязательно"')}${field('Стресс (0–10)','stress',r.stress,'number','min="0" max="10" placeholder="Необязательно"')}</div>${area('Другие ощущения (необязательно)','symptoms',r.symptoms||'')}<details class="wellness-extra"><summary>Дополнительные наблюдения</summary><div class="form-row">${field('Сон, часов','sleep',r.sleep,'number','min="0" max="24" step="0.5"')}${field('Вода, мл','water',r.water,'number','min="0"')}</div>${field('Еда и кофеин','food',r.food)}${field('Физическая нагрузка','activity',r.activity)}${area('Обстоятельства или заметки','context',r.context||'')}</details>`;
  const detailed=`${symptomFields(selectedSymptoms)}${area('Другие симптомы и ощущения (необязательно)','symptoms',r.symptoms||plain(r.content||'')||(!r.autoTitle&&r.title!=='Отметка самочувствия'?r.title:''))}<div class="form-row">${field('Длительность','duration',r.duration,'text','placeholder="Например, 20 минут"')}${field('Выраженность (0–10)','intensity',r.intensity,'number','min="0" max="10"')}</div>${checkbox('Эпизод ещё продолжается','ongoing',r.ongoing)}${area('Что ещё ощущала одновременно?','sensations',r.sensations||'')}${area('Что происходило до или во время эпизода?','context',r.context||'')}<details class="wellness-extra"><summary>Дополнительные обстоятельства</summary><div class="form-row">${field('Сон, часов','sleep',r.sleep,'number','min="0" max="24" step="0.5"')}${field('Стресс (0–10)','stress',r.stress,'number','min="0" max="10"')}</div>${field('Еда и кофеин','food',r.food)}${field('Вода, мл','water',r.water,'number','min="0"')}${field('Физическая нагрузка','activity',r.activity)}${area('Что помогло или что изменилось после?','after',r.after||'')}</details>`;
  const title=episode?'Запись о приступе / симптомах':`Короткая отметка · ${slotLabel||'Самочувствие'}`;
  showModal(title,`<form id="wellness-form" class="wellness-form">${common}${episode?'':selectField('Время дня','slot',wellnessSlots.map(([key,label])=>[key,label]),slot)}${episode?detailed:quick}<div class="modal-actions">${existing?`<button type="button" class="secondary danger" data-action="delete" data-id="${esc(r.id)}">В корзину</button>`:''}<span class="spacer"></span><button type="button" class="secondary" data-action="close">Отмена</button><button type="submit" class="primary">Сохранить ${episode?'эпизод':'отметку'}</button></div></form>`);
  $('#wellness-form').onsubmit=event=>{event.preventDefault();const data=new FormData(event.target);const next={...r};for(const [key,value] of data){if(key!=='symptomTags')next[key]=value;}next.symptomTags=data.getAll('symptomTags');if(episode)next.ongoing=data.has('ongoing');next.status=episode?'Эпизод':'Отметка';next.title=episode?(next.symptomTags.join(', ')||String(next.symptoms||'').trim().split('\n')[0].slice(0,72)||'Эпизод симптомов'):`${wellnessSlots.find(item=>item[0]===next.slot)?.[1]||'Самочувствие'} · отметка`;next.autoTitle=true;next.updatedAt=new Date().toISOString();if(existing){const index=state.records.findIndex(item=>item.id===r.id);state.records[index]=next;}else state.records.push(next);if(opts.symptomTags)quickSymptoms=[];closeModal();save();toast(episode?'Эпизод сохранён':'Отметка сохранена');};
}
function openEditor(type,id='',opts={}){
  if(type==='wellness'){openWellnessEditor(id,opts);return;}
  if(type==='finance'){openFinanceEditor(id,opts);return;}
  closeModal();
  const existing=id?getRecord(id):null;isExisting=!!existing;
  formRecord=structuredClone(existing||createRecord(type,opts));
  if(opts.template){const template=state.templates.find(item=>item.id===opts.template);if(template){formRecord.title=template.title||'';formRecord.content=template.content||'';formRecord.templateId=template.id;formRecord.customFields={};}}
  formFiles=structuredClone(formRecord.files||[]);formLinkedIds=[...(formRecord.linkedIds||[])];editingId=existing?.id||null;editorDirty=false;
  const r=formRecord;const section=r.section||typeMeta[type][2];const titleLabel=type==='media'?'Название загрузки':'Название';const optionalTitle=['note','inbox','media'].includes(type);let specifics='';
  if(type==='task')specifics=`<div class="form-row">${field('Категория','category',r.category,'text','list="categories"')}${field('Срок','date',r.date,'date')}</div><datalist id="categories">${['Работа','Дом','Личное','Игры','Покупки','Учёба'].map(value=>`<option value="${value}">`).join('')}</datalist><div class="form-row">${selectField('Приоритет','priority',[['','Обычный'],['high','Высокий'],['low','Низкий']],r.priority)}${selectField('Повтор','repeat',[['none','Нет'],['daily','Каждый день'],['workdays','Рабочие дни'],['weekly','Каждую неделю'],['monthly','Каждый месяц']],r.repeat)}</div><div class="form-row">${field('Повторять до','endDate',r.endDate,'date')}${selectField('Проект','projectId',[['','Без проекта'],...records('project').map(item=>[item.id,item.title])],r.projectId)}</div>${checkbox('Только в рабочие дни','workOnly',r.workOnly)}`;
  if(type==='event'||type==='reminder')specifics=`<div class="form-row">${field('Дата','date',r.date,'date','required')}${field('Время','time',r.time,'time')}</div>${field('Категория','category',r.category)}${checkbox('Только в рабочие дни','workOnly',r.workOnly)}`;
  if(type==='wish')specifics=`<div class="form-row">${field('Цена, ₽','amount',r.amount,'number','min="0" step="0.01"')}${selectField('Статус','status',['Хочу','Планирую купить','Куплено','Больше не хочу'],r.status)}</div>${field('Ссылка','url',r.url,'url')}<div class="form-row">${field('Желаемая дата','date',r.date,'date')}${field('Категория','category',r.category)}</div>${selectField('Приоритет','priority',[['','Обычный'],['high','Высокий'],['low','Низкий']],r.priority)}`;
  if(type==='project')specifics=`<div class="form-row">${selectField('Статус','status',['В процессе','Запланирован','Завершён','На паузе'],r.status)}${field('Срок','date',r.date,'date')}</div>`;
  if(type==='card')specifics=`${selectField('Коллекция','collectionId',records('collection').map(item=>[item.id,item.title]),r.collectionId)}${field('Ссылка','url',r.url,'url')}`;
  const folders=!['event','reminder','finance','wellness','media','card','inbox'].includes(type)?selectField('Папка / список','folderId',folderOptions(section),r.folderId):'';
  const reminder=['task','event','wish','project','note'].includes(type)?`<details><summary class="field-label">Напоминание</summary><div class="form-row">${field('Дата напоминания','reminderDate',r.reminderDate,'date')}${field('Время','reminderTime',r.reminderTime,'time')}</div></details>`:'';
  const content=type==='media'?'':editorHTML(r.content||'');
  const template=state.templates.find(item=>item.id===r.templateId);
  const customFields=template?.fields?.map(label=>field(label,`custom:${label}`,r.customFields?.[label]||'')).join('')||'';
  const deleteButtons=existing?`<button type="button" class="secondary danger" data-action="delete" data-id="${esc(r.id)}">В корзину</button>${['note','inbox','project'].includes(type)?`<button type="button" class="secondary" data-action="history" data-id="${esc(r.id)}">История версий</button>`:''}`:'';
  const titleField=optionalTitle&&type!=='media'?`<details class="note-title-options" ${r.title&&!r.autoTitle?'open':''}><summary>Добавить название <small>(необязательно)</small></summary>${field('Название','title',r.autoTitle?'':r.title,'text','placeholder="Можно оставить пустым"')}</details>`:field(titleLabel,'title',r.autoTitle?'':r.title,'text',optionalTitle?'placeholder="Необязательно"':'required placeholder="Без названия"');
  showModal(existing?`Редактировать: ${typeMeta[type][0]}`:`Новая запись · ${typeMeta[type][0]}`,`<form id="record-form" data-type="${type}" novalidate>${titleField}${specifics}${content}${customFields}${folders}${field('Теги через запятую','tags',(r.tags||[]).join(', '),'text','placeholder="например: идеи, дом"')}${reminder}<div class="form-line"><label for="attachment-input">Вложения</label><input type="file" id="attachment-input" multiple><small id="file-progress"></small><div class="file-links" id="form-files"></div></div><div class="form-line"><label>Связанные записи</label><select id="link-choice"><option value="">Выбрать материал</option>${all().filter(item=>item.id!==r.id&&!formLinkedIds.includes(item.id)).map(item=>`<option value="${esc(item.id)}">${esc(typeMeta[item.type][0])} · ${esc(item.title)}</option>`).join('')}</select><div class="file-links" id="form-links"></div></div><div class="form-row">${checkbox('В избранное','favorite',r.favorite)}${checkbox('Закрепить','pinned',r.pinned)}</div>${type==='inbox'?selectField('Разобрать во…','convertType',[['inbox','Оставить во входящих'],['note','Заметки'],['task','Задачи'],['wish','Хотелки'],['project','Проекты']],'inbox'):''}<div class="modal-actions">${deleteButtons}<span class="spacer"></span><button type="button" class="secondary" data-action="close">Закрыть</button><button type="submit" class="primary">Сохранить</button></div><small id="draft-status" class="muted"></small></form>`);
  renderFormFiles();renderFormLinks();prepareNoteEditor();
  $('#record-form').addEventListener('submit',event=>{event.preventDefault();commitDraft(true);});
  $('#record-form').addEventListener('input',event=>{if(event.target.id==='attachment-input'||event.target.id==='link-choice'||event.target.id==='editor-color')return;markDirty();});
  if(!$('#rich-editor'))$('#attachment-input').addEventListener('change',readFiles);
  $('#link-choice').addEventListener('change',event=>{if(event.target.value&&!formLinkedIds.includes(event.target.value)){formLinkedIds.push(event.target.value);event.target.selectedOptions[0].remove();event.target.value='';renderFormLinks();markDirty();}});
  if($('#editor-color'))$('#editor-color').addEventListener('change',event=>{document.execCommand('foreColor',false,event.target.value);markDirty();});
  if(!existing){if(optionalTitle&&$('#rich-editor'))$('#rich-editor').focus();else $('#field-title').focus();}
}

function markDirty(){editorDirty=true;clearTimeout(autosaveTimer);if($('#record-form'))$('#draft-status').textContent='Есть изменения';autosaveTimer=setTimeout(()=>{if(modal.open&&$('#record-form')&&editorDirty)commitDraft(false);},1000);}
function flushDraft(){if(modal.open&&$('#record-form')&&editorDirty)commitDraft(false);}
window.addEventListener('pagehide',flushDraft);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushDraft();});
function renderFormFiles(){const target=$('#form-files');if(!target)return;target.innerHTML=formFiles.map(file=>`<span class="file-link">${esc(file.name)} <button type="button" data-action="remove-file" data-id="${esc(file.id)}" title="Убрать">×</button></span>`).join('');}
function renderFormLinks(){const target=$('#form-links');if(!target)return;target.innerHTML=formLinkedIds.map(id=>`<span class="file-link">${esc(getRecord(id)?.title||'Удалённый материал')} <button type="button" data-action="remove-link" data-id="${esc(id)}">×</button></span>`).join('');}
async function readFiles(event){
  const files=[...event.target.files];const progress=$('#file-progress');let skipped=0;
  for(let i=0;i<files.length;i++){const file=files[i];if(progress)progress.textContent=`Загрузка ${i+1} из ${files.length}…`;
    if(formFiles.some(existing=>existing.name===file.name&&existing.size===file.size)){skipped++;continue;}
    const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(file);}).catch(()=>null);
    if(data)formFiles.push({id:uid(),name:file.name,size:file.size,mime:file.type||'application/octet-stream',data});
  }
  if(progress)progress.textContent=skipped?`Дубликатов пропущено: ${skipped}`:'';
  renderFormFiles();
  if(event.target.id==='attachment-input'&&$('#rich-editor')){
    const editor=$('#rich-editor');
    const placed=new Set([...editor.querySelectorAll('[data-note-file]')].map(node=>node.dataset.noteFile));
    for(const file of formFiles)if(!placed.has(file.id)&&['image','audio','video'].includes(fileKind(file))){
      editor.append(document.createElement('br'),noteMediaBlock(file),document.createElement('br'));
    }
  }
  markDirty();
}
function commitDraft(explicit){
  clearTimeout(autosaveTimer);const form=$('#record-form');if(!form||!formRecord)return;
  const title=form.elements.title.value.trim();
  const optionalTitle=['note','inbox','media'].includes(formRecord.type);
  if(!title&&!optionalTitle) {if(explicit){toast('Укажи название записи');form.elements.title.focus();}return;}
  const draftContent=$('#rich-editor')?sanitize(serializeNoteEditor($('#rich-editor'))):formRecord.content;
  if(!title&&['note','inbox'].includes(formRecord.type)&&!plain(draftContent).trim()&&!formFiles.length&&!editingId&&!explicit)return;
  if(formRecord.type==='media'&&!formFiles.length&&!editingId){if(explicit)toast('Добавь хотя бы один файл');return;}
  if(!form.checkValidity()){if(explicit)form.reportValidity();return;}
  const previous=getRecord(formRecord.id);const data=new FormData(form);const next={...formRecord};
  for(const [key,value] of data){if(key.startsWith('custom:')){next.customFields={...next.customFields,[key.slice(7)]:value};}else if(!['tags','convertType','favorite','pinned','workOnly'].includes(key))next[key]=value;}
  const excerpt=plain(draftContent.replace(/<\/(?:p|div|h[1-6]|li)>|<br\s*\/?>/gi,'\n')).split('\n').map(line=>line.trim()).find(Boolean)||'';
  const fallback=formRecord.type==='media'?'Файлы':formRecord.type==='inbox'?'Входящая запись':'Заметка';
  next.title=title||(excerpt.length>72?`${excerpt.slice(0,69)}…`:excerpt)||formFiles[0]?.name||fallback;next.autoTitle=optionalTitle&&!title;next.tags=String(data.get('tags')||'').split(',').map(tag=>tag.trim().replace(/^#/,'')).filter(Boolean);next.tags=[...new Set(next.tags)];next.favorite=data.has('favorite');next.pinned=data.has('pinned');next.workOnly=data.has('workOnly');next.content=draftContent;next.files=formFiles;next.linkedIds=formLinkedIds;
  if(data.get('convertType')&&data.get('convertType')!=='inbox'){next.type=data.get('convertType');next.section=typeMeta[next.type][2];next.folderId='';}
  if(previous&&(previous.title!==next.title||previous.content!==next.content||previous.autoTitle!==next.autoTitle)&&['note','inbox','project'].includes(previous.type)){const versions=[...(previous.versions||[])];versions.push({date:previous.updatedAt,title:previous.title,content:previous.content,autoTitle:!!previous.autoTitle});next.versions=versions.slice(-100);}
  next.updatedAt=new Date().toISOString();if(previous){const index=state.records.indexOf(previous);state.records[index]=next;}else state.records.push(next);
  formRecord=structuredClone(next);editingId=next.id;editorDirty=false;save();
  if(explicit){closeModal();toast('Запись сохранена');}else if($('#draft-status'))$('#draft-status').textContent='Автосохранено';
}

let captureFiles=[];
let captureReading=false;
function captureSeed(){return {text:$('#quick-capture-text')?.value||'',files:structuredClone(captureFiles)};}
function showAdd(){closeModal();captureFiles=[];captureReading=false;showModal('Новая запись',`<form id="quick-capture-form"><div class="quick-capture-destination"><span>▣</span><strong>Входящие</strong><small>Потом можно разобрать запись</small></div><textarea id="quick-capture-text" placeholder="Что хочется сохранить? Мысль, ссылка, список…" rows="5" autofocus></textarea><div class="quick-capture-actions"><label class="secondary quick-file-label">＋ Прикрепить файл<input type="file" id="quick-capture-files" multiple hidden></label><span id="quick-file-count" class="muted"></span><span class="spacer"></span><button type="submit" class="primary">Сохранить во входящие</button></div><div id="quick-file-list" class="file-links"></div></form><section class="quick-destination-list"><h3>Или сразу в нужный раздел</h3><div class="quick-add-grid">${Object.entries(typeMeta).filter(([type])=>!['card','inbox','wellness','finance'].includes(type)).map(([type,[label,icon]])=>`<button class="add-type" data-action="quick-type" data-type="${type}"><span>${icon}</span>${label}</button>`).join('')}<button class="add-type" data-action="quick-type" data-type="finance"><span>₽</span>Финансы</button><button class="add-type" data-action="quick-type" data-type="wellness" data-mode="check"><span>☀</span>Самочувствие</button><button class="add-type" data-action="quick-type" data-type="wellness" data-mode="episode"><span>✦</span>Приступ / симптомы</button></div>${state.templates.length?`<h3 style="margin:16px 0 8px">Мои шаблоны</h3><div class="quick-add-grid">${state.templates.map(template=>`<button class="add-type" data-action="quick-type" data-type="${esc(template.type)}" data-template="${esc(template.id)}"><span>▤</span>${esc(template.name)}</button>`).join('')}</div>`:''}</section>`);$('#quick-capture-text').focus();$('#quick-capture-files').onchange=async event=>{captureReading=true;$('#quick-file-count').textContent='Загрузка…';for(const file of event.target.files){const data=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>resolve(null);reader.readAsDataURL(file);});if(data&&!captureFiles.some(item=>item.name===file.name&&item.size===file.size))captureFiles.push({id:uid(),name:file.name,size:file.size,mime:file.type||'application/octet-stream',data});}captureReading=false;if($('#quick-file-count')){$('#quick-file-count').textContent=`Файлов: ${captureFiles.length}`;$('#quick-file-list').innerHTML=captureFiles.map(file=>`<span class="file-link">${esc(file.name)} <button type="button" data-action="quick-file-remove" data-id="${esc(file.id)}">×</button></span>`).join('');}};$('#quick-capture-form').onsubmit=event=>{event.preventDefault();if(captureReading){toast('Файлы ещё загружаются');return;}const seed=captureSeed();if(!seed.text.trim()&&!seed.files.length){$('#quick-capture-text').focus();return;}const record=createRecord('inbox',{seed});record.title=seed.text.trim().split('\n')[0].slice(0,72)||seed.files[0]?.name||'Входящая запись';record.autoTitle=true;record.folderId='';state.records.push(record);closeModal();save();toast('Сохранено во входящие');};}
function showSearch(query=''){closeModal();showModal('Поиск по пространству','<input id="search-input" placeholder="Заметка, тег, задача, файл…" autocomplete="off"><div id="search-results"></div>');const input=$('#search-input');input.value=query;input.addEventListener('input',()=>searchResults(input.value));input.focus();searchResults(query);}
function searchResults(query){const terms=query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);const list=latest(all()).filter(record=>{const values=[record.title,plain(record.content),record.category,record.status,record.url,...(record.symptomTags||[]),record.symptoms,record.sensations,record.context,record.after,folderName(record.folderId),...(record.tags||[]),...(record.files||[]).map(file=>file.name),...(record.linkedIds||[]).map(id=>getRecord(id)?.title),getRecord(record.projectId)?.title].filter(Boolean).join(' ').toLocaleLowerCase();return terms.every(term=>values.includes(term.replace(/^#/,'')));});$('#search-results').innerHTML=list.length?list.slice(0,100).map(record=>`<div class="search-result" data-action="edit" data-id="${esc(record.id)}"><span class="panel-icon">${typeMeta[record.type][1]}</span><div class="item-main"><strong>${esc(record.title)}</strong><small>${esc(typeMeta[record.type][0])} · ${esc((record.symptoms||recordPreview(record)).slice(0,70))}</small></div></div>`).join(''):empty('Ничего не найдено.');}
function download(name,data,type='application/json'){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function exportData(){download(`moe-prostranstvo-${today()}.json`,JSON.stringify(state,null,2));toast('Резервная копия скачивается');}
$('#import-input').addEventListener('change',async event=>{const file=event.target.files[0];event.target.value='';if(!file)return;try{const candidate=normalizeState(JSON.parse(await file.text()));showModal('Импорт резервной копии',`<p>В копии ${candidate.records.length} записей и ${candidate.folders.length} папок. Можно объединить её с текущими данными или заменить ими пространство.</p><div class="modal-actions"><button class="secondary" id="import-merge">Объединить</button><button class="primary" id="import-replace">Заменить</button></div>`);$('#import-merge').onclick=()=>{const ids=new Set(state.records.map(record=>record.id));for(const record of candidate.records){if(!ids.has(record.id))state.records.push(record);else if(JSON.stringify(getRecord(record.id))!==JSON.stringify(record))state.records.push({...record,id:uid(),title:`${record.title} (импортированная копия)`});}for(const key of ['folders','templates','extraSections']){const existing=new Set(state[key].map(item=>item.id));state[key].push(...candidate[key].filter(item=>!existing.has(item.id)));}closeModal();save();toast('Данные объединены');};$('#import-replace').onclick=()=>{if(!confirm('Заменить все текущие записи данными из файла?'))return;exportData();state=candidate;closeModal();save();toast('Резервная копия восстановлена');};}catch(error){toast(`Не удалось импортировать: ${error.message}`);}});

function showHistory(id){if(editorDirty)commitDraft(false);const record=getRecord(id);if(!record)return;editingId=null;editorDirty=false;showModal('История версий',`<p class="muted-line">${esc(record.title)} · ${(record.versions||[]).length} предыдущих версий</p>${[...(record.versions||[])].reverse().map((version,index)=>`<div class="history-item"><div><strong>${esc(version.title)}</strong><small>${new Date(version.date).toLocaleString('ru-RU')}</small><div class="record-preview">${esc(plain(version.content).slice(0,100))}</div></div><button class="secondary" data-action="version-view" data-id="${esc(id)}" data-index="${record.versions.length-1-index}">Открыть</button></div>`).join('')||empty('История появится после изменений.')}<div class="modal-actions"><button class="secondary" data-action="edit" data-id="${esc(id)}">К записи</button></div>`);}
function viewVersion(id,index){const record=getRecord(id);const version=record?.versions?.[index];if(!version)return;showModal('Предыдущая версия',`<h3>${esc(version.title)}</h3><small>${new Date(version.date).toLocaleString('ru-RU')}</small><div class="editor" style="margin-top:12px">${sanitize(version.content)}</div><div class="modal-actions"><button class="secondary" data-action="history" data-id="${esc(id)}">Все версии</button><button class="primary" data-action="version-restore" data-id="${esc(id)}" data-index="${index}">Восстановить</button></div>`);}
function restoreVersion(id,index){const record=getRecord(id),version=record?.versions?.[index];if(!version)return;record.versions.push({date:record.updatedAt,title:record.title,content:record.content,autoTitle:!!record.autoTitle});record.title=version.title;record.content=version.content;record.autoTitle=!!version.autoTitle;record.updatedAt=new Date().toISOString();save();openEditor(record.type,id);toast('Версия восстановлена');}
function folderDialog(section,id=''){closeModal();const folder=state.folders.find(item=>item.id===id);showModal(folder?'Изменить папку':'Новая папка',`<form id="folder-form">${field('Название','folder-name',folder?.name||'','text','required')}${field('Значок','folder-icon',folder?.icon||'▰')}<div class="modal-actions">${folder?'<button type="button" class="secondary danger" id="folder-delete">Удалить папку</button>':''}<button type="submit" class="primary">Сохранить</button></div></form>`);$('#folder-form').onsubmit=event=>{event.preventDefault();const name=$('#field-folder-name').value.trim();if(!name)return;if(folder){folder.name=name;folder.icon=$('#field-folder-icon').value;}else state.folders.push({id:uid(),section,parentId:activeFolder||'',name,icon:$('#field-folder-icon').value});closeModal();save();};if(folder)$('#folder-delete').onclick=()=>{if(!confirm('Удалить папку и переместить её записи и подпапки на уровень выше?'))return;state.records.filter(record=>record.folderId===folder.id).forEach(record=>record.folderId=folder.parentId||'');state.folders.filter(item=>item.parentId===folder.id).forEach(item=>item.parentId=folder.parentId||'');state.folders=state.folders.filter(item=>item.id!==id);activeFolder=folder.parentId||'';closeModal();save();};}
function showDashboardSettings(){closeModal();const key=currentDashboardKey();showModal('Настроить главную',`<form id="dashboard-form"><p class="muted-line">Выбери блоки для обычной главной и главной выходного дня. Порядок можно изменить перетаскиванием карточек.</p><div class="form-row"><div><h3>Обычная</h3>${Object.entries(panelNames).map(([id,name])=>`<div style="margin:8px 0">${checkbox(name,`dashboard:${id}`,state.settings.dashboard.includes(id))}</div>`).join('')}</div><div><h3>Выходной</h3>${Object.entries(panelNames).map(([id,name])=>`<div style="margin:8px 0">${checkbox(name,`weekendDashboard:${id}`,state.settings.weekendDashboard.includes(id))}</div>`).join('')}</div></div><div class="form-line">${checkbox('Автоматически переключать по графику','autoDashboard',state.settings.autoDashboard)}</div><div class="modal-actions"><button class="primary" type="submit">Сохранить</button></div></form>`);$('#dashboard-form').onsubmit=event=>{event.preventDefault();const data=new FormData(event.target);for(const field of ['dashboard','weekendDashboard']){const chosen=Object.keys(panelNames).filter(id=>data.has(`${field}:${id}`));state.settings[field]=[...state.settings[field].filter(id=>chosen.includes(id)),...chosen.filter(id=>!state.settings[field].includes(id))];}state.settings.autoDashboard=data.has('autoDashboard');closeModal();save();};}
function showSchedule(){closeModal();scheduleMonth=fromDate(page==='calendar'?selectedDate:today());scheduleSelection=[];scheduleRangeStart='';scheduleRangeMode=false;scheduleBrush='';showModal('Календарь смен','<div id="shift-calendar"></div>');renderScheduleCalendar();}
function shiftStatus(date){const override=state.settings.scheduleOverrides?.[date];if(override==='vacation')return 'vacation';const work=workingDay(date);return work===true?'work':work===false?'off':'unset';}
function renderScheduleCalendar(){
  const y=scheduleMonth.getFullYear(),m=scheduleMonth.getMonth();const start=new Date(y,m,1);const offset=(start.getDay()+6)%7;const count=new Date(y,m+1,0).getDate();const statuses={work:'Рабочий',off:'Выходной',vacation:'Отпуск',unset:'Не задан'};const cells=Array.from({length:Math.ceil((offset+count)/7)*7},(_,i)=>{const day=i-offset+1;if(day<1||day>count)return '<span class="shift-blank"></span>';const date=dateKey(new Date(y,m,day));const status=shiftStatus(date);return `<button class="shift-day ${status} ${date===today()?'current':''} ${scheduleSelection.includes(date)?'chosen':''}" data-action="shift-day" data-date="${date}" aria-label="${formatDate(date)}, ${statuses[status]}"><strong>${day}</strong><small>${statuses[status]}</small></button>`;}).join('');
  const monthDates=Array.from({length:count},(_,i)=>dateKey(new Date(y,m,i+1)));const selected=scheduleSelection.length===1?formatDate(scheduleSelection[0]):scheduleSelection.length?`${formatDate(scheduleSelection[0])} — ${formatDate(scheduleSelection.at(-1))}`:'Выбери день в календаре';
  $('#shift-calendar').innerHTML=`<div class="shift-help">Нажми на дату и назначь её рабочей, выходной или отпуском. Для нескольких дней подряд можно выбрать диапазон.</div><div class="shift-month"><button class="secondary" data-action="shift-month" data-value="-1" aria-label="Предыдущий месяц">‹</button><h2>${scheduleMonth.toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}</h2><button class="secondary" data-action="shift-month" data-value="1" aria-label="Следующий месяц">›</button></div><div class="shift-toolbar"><button class="pill ${scheduleRangeMode?'active':''}" data-action="shift-range">${scheduleRangeMode?'✓ Выбрать диапазон':'Выбрать диапазон'}</button><button class="ghost" data-action="shift-today">Сегодня</button><span class="spacer"></span><span class="muted">Рабочих: ${monthDates.filter(day=>shiftStatus(day)==='work').length} · выходных: ${monthDates.filter(day=>['off','vacation'].includes(shiftStatus(day))).length}</span></div><div class="shift-grid">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(day=>`<div class="shift-weekday">${day}</div>`).join('')}${cells}</div><div class="shift-selection"><strong>${esc(scheduleRangeStart?'Нажми на последний день диапазона':selected)}</strong><div class="shift-assign">${[['work','Рабочий'],['off','Выходной'],['vacation','Отпуск'],['clear','Сбросить']].map(([value,label])=>`<button class="shift-assign-button ${value} ${scheduleBrush===value?'selected':''}" data-action="shift-assign" data-value="${value}">${label}</button>`).join('')}</div>${scheduleBrush?`<small>Выбран режим «${scheduleBrush==='clear'?'Сбросить':statuses[scheduleBrush]}». Следующие дни можно отмечать одним нажатием. <button class="ghost" data-action="shift-brush-clear">Выйти из режима</button></small>`:'<small>Выбери цвет для отмеченной даты или заранее выбери режим и нажимай на нужные дни.</small>'}</div><details class="shift-cycle"><summary>Автоматический цикл смен (необязательно)</summary><form id="schedule-cycle-form">${field('Первый рабочий день цикла','scheduleStart',state.settings.scheduleStart,'date')}<div class="form-row">${field('Рабочих дней подряд','workDays',state.settings.workDays,'number','min="1" max="31" required')}${field('Выходных дней подряд','offDays',state.settings.offDays,'number','min="1" max="31" required')}</div><button class="secondary" type="submit">Применить цикл</button><p class="muted-line">Отмеченные вручную даты имеют приоритет.</p></form></details><div class="modal-actions"><span class="muted shift-save-note">Изменения сохраняются сразу</span><span class="spacer"></span><button class="primary" data-action="close">Готово</button></div>`;
  $('#schedule-cycle-form').onsubmit=event=>{event.preventDefault();const data=new FormData(event.target);state.settings.scheduleStart=data.get('scheduleStart');state.settings.workDays=Number(data.get('workDays'));state.settings.offDays=Number(data.get('offDays'));save();renderScheduleCalendar();};
}
function assignShifts(value){if(!state.settings.scheduleOverrides)state.settings.scheduleOverrides={};const hasSelection=scheduleSelection.length>0;for(const date of scheduleSelection){if(value==='clear')delete state.settings.scheduleOverrides[date];else state.settings.scheduleOverrides[date]=value;}scheduleSelection=[];scheduleBrush=value;if(hasSelection)save();renderScheduleCalendar();}
function selectShiftDay(date){if(scheduleRangeMode){if(!scheduleRangeStart){scheduleRangeStart=date;scheduleSelection=[date];renderScheduleCalendar();return;}const first=fromDate(date<scheduleRangeStart?date:scheduleRangeStart),last=date>scheduleRangeStart?date:scheduleRangeStart;scheduleSelection=[];for(let i=0;i<3660&&dateKey(first)<=last;i++){scheduleSelection.push(dateKey(first));first.setDate(first.getDate()+1);}scheduleRangeStart='';scheduleRangeMode=false;}else scheduleSelection=[date];if(scheduleBrush)assignShifts(scheduleBrush);else renderScheduleCalendar();}
function showSection(id=''){closeModal();const section=state.extraSections.find(item=>item.id===id);showModal(section?'Изменить раздел':'Свой раздел',`<form id="section-form">${field('Название','sectionName',section?.name||'','text','required')}${field('Значок','sectionIcon',section?.icon||'◇')}<div class="modal-actions"><button class="primary" type="submit">Сохранить</button></div></form>`);$('#section-form').onsubmit=event=>{event.preventDefault();const data=new FormData(event.target),name=data.get('sectionName').trim(),icon=data.get('sectionIcon').trim();if(!name)return;if(section){section.name=name;section.icon=icon;}else state.extraSections.push({id:`section-${uid()}`,name,icon});closeModal();save();};}
function manageTags(){closeModal();const names=[...new Set(all().flatMap(record=>record.tags||[]))];showModal('Управление тегами',`${names.map(name=>`<div class="entry-line"><strong class="spacer">#${esc(name)}</strong><button class="secondary" data-action="tag-rename" data-tag="${esc(name)}">Переименовать / объединить</button><button class="secondary danger" data-action="tag-delete" data-tag="${esc(name)}">Удалить</button></div>`).join('')||empty('Теги появляются при добавлении их к записи.')}`);}
function showTemplates(){closeModal();showModal('Мои шаблоны',`${state.templates.map(template=>`<div class="entry-line"><div class="item-main"><strong>${esc(template.name)}</strong><small>${esc(typeMeta[template.type]?.[0])}</small></div><button class="secondary" data-action="template-edit" data-id="${esc(template.id)}">Изменить</button><button class="secondary danger" data-action="template-delete" data-id="${esc(template.id)}">Удалить</button></div>`).join('')||empty('Создай первый шаблон для часто повторяющихся записей.')}<div class="modal-actions"><button class="primary" data-action="template-edit">＋ Новый шаблон</button></div>`);}
function templateEditor(id=''){const template=state.templates.find(item=>item.id===id);showModal(template?'Изменить шаблон':'Новый шаблон',`<form id="template-form">${field('Название шаблона','templateName',template?.name,'text','required')}${selectField('Тип записи','templateType',Object.entries(typeMeta).filter(([key])=>key!=='card').map(([key,value])=>[key,value[0]]),template?.type||'note')}${field('Название новой записи по умолчанию','templateTitle',template?.title)}${area('Начальный текст','templateContent',plain(template?.content||''))}${field('Дополнительные поля через запятую','templateFields',(template?.fields||[]).join(', '))}<div class="modal-actions"><button class="primary" type="submit">Сохранить</button></div></form>`);$('#template-form').onsubmit=event=>{event.preventDefault();const d=new FormData(event.target);const next={id:template?.id||uid(),name:d.get('templateName').trim(),type:d.get('templateType'),title:d.get('templateTitle'),content:esc(d.get('templateContent')).replace(/\n/g,'<br>'),fields:[...new Set(d.get('templateFields').split(',').map(value=>value.trim()).filter(Boolean))]};if(!next.name)return;if(template)state.templates[state.templates.indexOf(template)]=next;else state.templates.push(next);save();showTemplates();};}
function showProject(id){const project=getRecord(id);if(!project)return;closeModal();const list=all().filter(item=>item.id!==id&&(item.projectId===id||(project.linkedIds||[]).includes(item.id)||(item.linkedIds||[]).includes(id)));showModal(project.title,`<div class="section-heading"><h3>Связанные материалы</h3>${addButton('task','Задача',`data-project="${esc(id)}"`)}</div>${list.map(item=>item.type==='task'?taskLine(item):recordRow(item)).join('')||empty('Связанные записи пока отсутствуют.')}<div class="modal-actions"><button class="secondary" data-action="edit" data-id="${esc(id)}">Изменить проект</button></div>`);}
function viewFile(id,fileId){const record=getRecord(id),file=record?.files?.find(item=>item.id===fileId);if(!file)return;closeModal();const kind=fileKind(file);let preview=kind==='image'?`<img style="width:100%;max-height:65vh;object-fit:contain" src="${esc(file.data)}" alt="${esc(file.name)}">`:kind==='video'?`<video style="width:100%" src="${esc(file.data)}" controls></video>`:kind==='audio'?`<audio style="width:100%" src="${esc(file.data)}" controls></audio>`:file.mime==='application/pdf'?`<object style="width:100%;height:55vh" type="application/pdf" data="${esc(file.data)}"></object>`:empty('Документ можно открыть после скачивания.');showModal(file.name,`${preview}<div class="modal-actions"><a class="secondary" download="${esc(file.name)}" href="${esc(file.data)}">Скачать оригинал</a><button class="secondary" data-action="edit" data-id="${esc(id)}">К записи</button></div>`);}
function conflictDialog(){
  closeModal();
  showModal('Конфликт синхронизации',`<p>На устройстве и в облаке разные версии. Сначала можно скачать обе копии. Выбор заменит другую версию.</p>
    <p id="conflict-counts">На устройстве записей: ${state.records.length}. Проверяем облачную копию…</p>
    <div class="modal-actions"><button class="secondary" id="backup-device">Скачать копию устройства</button>
    <button class="secondary" id="backup-cloud" disabled>Скачать копию облака</button></div>
    <div class="modal-actions"><button class="secondary" id="conflict-remote" disabled>Оставить облачную версию</button>
    <button class="primary" id="conflict-local" disabled>Оставить версию устройства</button></div>`);
  $('#backup-device').onclick=exportData;
  SpaceStorage.getRemote().then(remote=>{
    if(!$('#conflict-counts'))return;
    const count=Array.isArray(remote.state?.records)?remote.state.records.length:0;
    $('#conflict-counts').textContent=`На устройстве записей: ${state.records.length}. В облаке: ${count}.`;
    $('#backup-cloud').disabled=!remote.state;
    $('#conflict-remote').disabled=!remote.state;
    $('#conflict-local').disabled=false;
    const saveCloud=()=>{if(remote.state)download(`moe-prostranstvo-server-${today()}.json`,JSON.stringify(remote.state,null,2));};
    $('#backup-cloud').onclick=saveCloud;
    $('#conflict-remote').onclick=async()=>{try{exportData();state=normalizeState(await SpaceStorage.useRemote(remote.revision));closeModal();render();toast('Открыта облачная версия');}catch(error){toast(error.message);}};
    $('#conflict-local').onclick=async()=>{try{saveCloud();await SpaceStorage.useLocal(state,remote.revision);closeModal();render();toast('Сохранена версия устройства');}catch(error){toast(error.message);}};
  }).catch(()=>{if($('#conflict-counts'))$('#conflict-counts').textContent='Не удалось получить облачную копию. Локальная версия сохранена.';});
}

function formatCommand(command){const editor=$('#rich-editor');if(!editor)return;editor.focus();if(command==='formatBlock')document.execCommand('formatBlock',false,'h2');else if(command==='formatBlockQuote')document.execCommand('formatBlock',false,'blockquote');else if(command==='link'){const url=prompt('Адрес ссылки (https://…)');if(url&&linksAllowed.test(url))document.execCommand('createLink',false,url);}else if(command==='table')document.execCommand('insertHTML',false,'<table><tbody><tr><td>Ячейка</td><td>Ячейка</td></tr><tr><td><br></td><td><br></td></tr></tbody></table><p><br></p>');else if(command==='mark')document.execCommand('hiliteColor',false,'#f3d9ac');else document.execCommand(command,false,null);markDirty();}
function shiftCalendar(direction){if(calendarMode==='week'&&page==='calendar'){const date=fromDate(selectedDate);date.setDate(date.getDate()+direction*7);selectedDate=dateKey(date);calendarDate=date;}else if(calendarMode==='day'&&page==='calendar'){const date=fromDate(selectedDate);date.setDate(date.getDate()+direction);selectedDate=dateKey(date);calendarDate=date;}else calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()+direction,1);render();}
function toggleTask(id,date){const record=getRecord(id);if(!record)return;if(record.repeat&&record.repeat!=='none'){const days=new Set(record.completedDates||[]);if(days.has(date))days.delete(date);else days.add(date);record.completedDates=[...days];}else record.done=!record.done;record.updatedAt=new Date().toISOString();save();}
function wellnessExport(){const headers=['Дата','Время','Время дня','Тип','Физическое самочувствие','Настроение','Симптомы','Сопутствующие ощущения','Выраженность','Длительность','Продолжается','Сон','Энергия','Стресс','Вода, мл','Еда и кофеин','Нагрузка','Контекст','После эпизода','Заметки'];const rows=records('wellness').sort((a,b)=>`${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).map(record=>[record.date,record.time,wellnessSlots.find(slot=>slot[0]===wellnessSlot(record))?.[1],record.status,moods[Number(record.physical)-1]?.[1],moods[Number(record.mood)-1]?.[1],[...(record.symptomTags||[]),record.symptoms].filter(Boolean).join("; "),record.sensations,record.intensity,record.duration,record.ongoing?'Да':'',record.sleep,record.energy,record.stress,record.water,record.food,record.activity,record.context,record.after,plain(record.content)]);const csv=values=>values.map(value=>'"'+String(value??'').replace(/"/g,'""')+'"').join(';');download(`samochuvstvie-${today()}.csv`,'\uFEFF'+[headers,...rows].map(csv).join('\r\n'),'text/csv;charset=utf-8');}

document.addEventListener('mousedown',event=>{if(event.target.closest('[data-action="format"]'))event.preventDefault();});
document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action],[data-page]');if(!target)return;
  if(target.dataset.page){closeModal();go(target.dataset.page);return;}
  const action=target.dataset.action,id=target.dataset.id,value=target.dataset.value,date=target.dataset.date;
  if(target.tagName==='BUTTON'&&target.type==='submit'&&target.closest('form'))event.preventDefault();
  switch(action){
    case 'menu': $('#sidebar').classList.toggle('open');break;
    case 'add':showAdd();break;
    case 'quick-type':{if(captureReading){toast('Файлы ещё загружаются');break;}const seed=captureSeed(),type=target.dataset.type;if(type==='finance')showFinanceChoice(seed);else openEditor(type,'',{seed,mode:target.dataset.mode,template:target.dataset.template});break;}
    case 'quick-file-remove':captureFiles=captureFiles.filter(file=>file.id!==id);target.closest('.file-link')?.remove();$('#quick-file-count').textContent=`Файлов: ${captureFiles.length}`;break;
    case 'new':openEditor(target.dataset.type,'',{date:date||(page==='calendar'?selectedDate:page==='home'&&target.dataset.type==='task'?today():''),collection:target.dataset.collection,project:target.dataset.project,template:target.dataset.template});break;
    case 'edit': {const record=getRecord(id);if(record)openEditor(record.type,id);break;}
    case 'close':closeModal();break;
    case 'search':showSearch();break;
    case 'favorite': {const record=getRecord(id);if(record){record.favorite=!record.favorite;save();}break;}
    case 'check':toggleTask(id,date||today());break;
    case 'delete': {const record=getRecord(id);if(record){editorDirty=false;record.deletedAt=new Date().toISOString();closeModal();save();toast('Запись перемещена в корзину');}break;}
    case 'restore': {const record=getRecord(id);if(record){delete record.deletedAt;save();toast('Запись восстановлена');}break;}
    case 'purge':if(confirm('Удалить запись окончательно?')){state.records=state.records.filter(record=>record.id!==id);save();}break;
    case 'history':showHistory(id);break;
    case 'version-view':viewVersion(id,Number(target.dataset.index));break;
    case 'version-restore':restoreVersion(id,Number(target.dataset.index));break;
    case 'format':formatCommand(target.dataset.command);break;
    case 'remove-file':formFiles=formFiles.filter(file=>file.id!==id);document.querySelectorAll('[data-note-file]').forEach(node=>{if(node.dataset.noteFile===id)node.remove();});renderFormFiles();markDirty();break;
    case 'remove-link':formLinkedIds=formLinkedIds.filter(link=>link!==id);renderFormLinks();markDirty();break;
    case 'tag':if(target.classList.contains('tag'))showSearch(`#${target.dataset.tag}`);else{activeTag=target.dataset.tag||'';render();}break;
    case 'folder-go':activeFolder=id||'';render();break;
    case 'folder-new':folderDialog(target.dataset.section);break;
    case 'folder-edit':folderDialog(state.folders.find(item=>item.id===id)?.section||page,id);break;
    case 'task-view':taskView=value;render();break;
    case 'task-layout':taskLayout=value;render();break;
    case 'calendar-mode':calendarMode=value;calendarDate=fromDate(selectedDate);render();break;
    case 'calendar-prev':shiftCalendar(-1);break;
    case 'calendar-next':shiftCalendar(1);break;
    case 'calendar-today':calendarDate=new Date();selectedDate=today();render();break;
    case 'select-date':selectedDate=date;calendarDate=fromDate(date);if(page==='home')go('calendar',{keepFilters:true});else render();break;
    case 'finance-mode':financeMode=value;financeOffset=0;render();break;
    case 'finance-prev':financeOffset--;render();break;
    case 'finance-next':financeOffset++;render();break;
    case 'finance-current':financeOffset=0;render();break;
    case 'finance-filter':financeFilter=value;render();break;
    case 'finance-new':{const seed=target.closest('#modal-body')?financeQuickSeed:null;financeQuickSeed=null;openFinanceEditor('',{mode:target.dataset.mode,plan:target.dataset.plan,seed});break;}
    case 'finance-pick-category':$('#field-category').value=value;document.querySelectorAll('.finance-category-pills .pill').forEach(button=>button.classList.toggle('active',button.dataset.value===value));break;
    case 'list-filter':listFilter=value;render();break;
    case 'media-filter':mediaFilter=value;render();break;
    case 'open-collection':activeCollection=id;render();break;
    case 'close-collection':activeCollection='';render();break;
    case 'project-details':showProject(id);break;
    case 'mood':openWellnessEditor('',{mood:target.dataset.mood,mode:'check'});break;
    case 'wellness-new':openWellnessEditor('',{mode:target.dataset.mode,slot:target.dataset.slot});break;
    case 'symptom-toggle':{const symptom=target.dataset.value;if(!symptomOptions.includes(symptom))break;quickSymptoms=quickSymptoms.includes(symptom)?quickSymptoms.filter(item=>item!==symptom):[...quickSymptoms,symptom];const section=target.closest('.symptom-quick');if(section)section.outerHTML=quickSymptomMarkup();break;}
    case 'symptom-save':{if(!quickSymptoms.length)break;const record=createRecord('wellness');record.status='Эпизод';record.symptomTags=[...quickSymptoms];record.title=quickSymptoms.join(', ');record.autoTitle=true;state.records.push(record);quickSymptoms=[];save();toast('Симптомы отмечены');break;}
    case 'symptom-detail':if(quickSymptoms.length)openWellnessEditor('',{mode:'episode',symptomTags:[...quickSymptoms]});break;
    case 'wellness-filter':wellnessFilter=value;render();break;
    case 'wellness-date-reset':wellnessDateFilter='all';render();break;
    case 'view-file':viewFile(id,target.dataset.file);break;
    case 'dashboard-settings':showDashboardSettings();break;
    case 'hide-panel':state.settings[currentDashboardKey()]=state.settings[currentDashboardKey()].filter(item=>item!==target.dataset.panel);save();break;
    case 'resize-panel':{const id=target.dataset.panel;const sizes=state.settings.widePanels;sizes.includes(id)?sizes.splice(sizes.indexOf(id),1):sizes.push(id);save();break;}
    case 'schedule':showSchedule();break;
    case 'shift-month':scheduleMonth=new Date(scheduleMonth.getFullYear(),scheduleMonth.getMonth()+Number(value),1);renderScheduleCalendar();break;
    case 'shift-today':scheduleMonth=new Date();renderScheduleCalendar();break;
    case 'shift-day':selectShiftDay(date);break;
    case 'shift-assign':assignShifts(value);break;
    case 'shift-brush-clear':scheduleBrush='';renderScheduleCalendar();break;
    case 'shift-range':scheduleRangeMode=!scheduleRangeMode;scheduleRangeStart='';scheduleSelection=[];renderScheduleCalendar();break;
    case 'profile-save':state.settings.name=$('#profile-name').value.trim();save();toast('Имя сохранено');break;
    case 'theme':state.settings.theme=value;save();break;
    case 'payday-settings':showPaydaySettings();break;
    case 'quiet-save':state.settings.quietStart=$('#quiet-start').value;state.settings.quietEnd=$('#quiet-end').value;save();toast('Настройки сохранены');break;
    case 'section-new':showSection();break;
    case 'section-edit':showSection(id);break;
    case 'manage-tags':manageTags();break;
    case 'tag-rename':{const name=target.dataset.tag;const next=prompt('Новое имя тега',name)?.trim().replace(/^#/,'');if(next){state.records.forEach(record=>record.tags=[...new Set((record.tags||[]).map(tag=>tag===name?next:tag))]);save();manageTags();}break;}
    case 'tag-delete':if(confirm(`Удалить тег #${target.dataset.tag}?`)){state.records.forEach(record=>record.tags=(record.tags||[]).filter(tag=>tag!==target.dataset.tag));save();manageTags();}break;
    case 'templates':showTemplates();break;
    case 'template-edit':templateEditor(id);break;
    case 'template-delete':if(confirm('Удалить шаблон?')){state.templates=state.templates.filter(item=>item.id!==id);save();showTemplates();}break;
    case 'export':exportData();break;
    case 'import':$('#import-input').click();break;
     case 'sync':runManualSync();break;
    case 'conflict':conflictDialog();break;
    case 'wellness-export':wellnessExport();break;
    case 'dismiss':{const record=getRecord(id);if(record){record.dismissed=true;save();}break;}
  }
});
document.addEventListener('change',event=>{if(event.target.id==='wellness-date-filter'){wellnessDateFilter=event.target.value||'all';render();}if(event.target.dataset.setting){state.settings[event.target.dataset.setting]=event.target.checked;save();}});
window.addEventListener('space-sync',event=>{if(event.detail&&!editorDirty){state=normalizeState(event.detail);render();}});
let manualSyncRunning=false;
window.addEventListener('space-sync-progress',event=>{
  if(!manualSyncRunning)return;
  const top=document.getElementById('manual-sync');
  if(top)top.textContent=event.detail;
  const status=document.getElementById('storage-status');
  if(status)status.textContent=event.detail;
});
async function runManualSync(){
  if(manualSyncRunning)return;
  if(modal.open||editorDirty){toast('Сначала закрой редактор записи.');return;}
  manualSyncRunning=true;
  const buttons=[...document.querySelectorAll('[data-action="sync"]')];
  buttons.forEach(button=>{button.disabled=true;});
  const top=document.getElementById('manual-sync');
  if(top)top.textContent='Обмен…';
  const generation=saveGeneration;
  try{
    const value=await SpaceStorage.syncBoth();
    const info=SpaceStorage.info();
    if(value&&generation===saveGeneration&&!editorDirty){state=normalizeState(value);render();}
    toast(info.conflict?'Синхронизация остановлена. Данные сохранены на устройстве.':info.pending||!info.server?(info.lastError||'Синхронизация не завершена. Данные сохранены на устройстве.'):'✓ Синхронизация выполнена');
  }catch(error){toast(error.message||'Нет связи с облаком. Данные сохранены на устройстве.');}
  finally{
    manualSyncRunning=false;
    document.querySelectorAll('[data-action="sync"]').forEach(button=>{button.disabled=false;});
    if(top)top.textContent='↻ Синхронизировать';
  }
}
let refreshingSpace = false;
async function refreshSpace() {
  const info = SpaceStorage.info();
  if (refreshingSpace || info.localOnly || document.hidden || modal.open || editorDirty) return;
  const generation = saveGeneration;
  const canApply = () => generation === saveGeneration && !modal.open && !editorDirty;
  refreshingSpace = true;
  try {
    const next = await SpaceStorage.sync(canApply);
    if (next && canApply() && SpaceStorage.info().revision !== info.revision) {
      state = normalizeState(next);
      render();
      if(SpaceStorage.info().server&&!SpaceStorage.info().pending&&!SpaceStorage.info().conflict)
        toast('✓ Синхронизация выполнена · изменения получены');
    }
  } catch { /* The next refresh will retry. */ }
  finally { refreshingSpace = false; }
}
window.addEventListener('online', refreshSpace);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshSpace(); });
setTimeout(refreshSpace, 1500);
setInterval(refreshSpace, 30000);
document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();showSearch();}});
modal.addEventListener('cancel',event=>{event.preventDefault();closeModal();});
document.addEventListener('dragstart',event=>{const panel=event.target.closest('[data-panel][draggable]');if(panel){dragPanel=panel.dataset.panel;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',dragPanel);}});
document.addEventListener('dragover',event=>{const panel=event.target.closest('[data-panel][draggable]');if(dragPanel&&panel){event.preventDefault();panel.classList.add('drag-target');}});
document.addEventListener('dragleave',event=>event.target.closest('[data-panel][draggable]')?.classList.remove('drag-target'));
document.addEventListener('drop',event=>{const panel=event.target.closest('[data-panel][draggable]');if(!dragPanel||!panel)return;event.preventDefault();const list=state.settings[currentDashboardKey()];const from=list.indexOf(dragPanel),to=list.indexOf(panel.dataset.panel);if(from!==-1&&to!==-1&&from!==to){list.splice(from,1);list.splice(to,0,dragPanel);save();}dragPanel='';document.querySelectorAll('.drag-target').forEach(item=>item.classList.remove('drag-target'));});
document.addEventListener('dragend',()=>{dragPanel='';document.querySelectorAll('.drag-target').forEach(item=>item.classList.remove('drag-target'));});

function monitorNotifications(){const items=dueNotifications();$('#notification-dot').hidden=!items.length;if(!state.settings.notifications||!items.length)return;const now=new Date().toTimeString().slice(0,5),start=state.settings.quietStart,end=state.settings.quietEnd;const quiet=start<end?now>=start&&now<end:now>=start||now<end;if(quiet)return;const item=items.find(record=>!record.notified);if(item){item.notified=true;save(false);toast(`Напоминание: ${item.title}`);}}
async function boot(){
  try {const loaded=await SpaceStorage.init(initialState(),message=>{$('#storage-status').textContent=message;});state=normalizeState(loaded);if(!loaded.settings?.designVersion)save(false);go(location.hash.slice(1)||'home');window.spaceAppStarted=true;document.getElementById('startup-help')?.remove();monitorNotifications();setInterval(monitorNotifications,60000);setInterval(refreshHomeGreeting,15000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshHomeGreeting();});if('serviceWorker' in navigator&&location.protocol!=='file:')navigator.serviceWorker.register('./sw.js').catch(()=>{});}
  catch(error){$('#content').innerHTML=header('Хранилище недоступно','Не удалось открыть приложение.')+`<div class="panel">${esc(error.message)}<p class="muted-line">Попробуй открыть через start.cmd или разрешить хранение данных в браузере.</p></div>`;$('#storage-status').textContent='Ошибка хранилища';}
}
boot();
