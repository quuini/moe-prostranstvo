// Personal artwork is stored with the rest of the user's settings.
const artworkDefaults = {
  wallpaper:'assets/bamboo-wallpaper.webp',
  homeBanner:'assets/scrapbook-hero.webp',
  stickers:{
    magnolia:'assets/sticker-magnolia.webp', knot:'assets/sticker-knot.webp',
    lotus:'assets/sticker-lotus.webp', doll:'assets/sticker-doll.webp',
    inkflower:'assets/phone-inkflower.webp'
  },
  sectionBanners:{
    notes:'assets/inspiration.jpeg', tasks:'assets/bamboo-wallpaper.webp',
    projects:'assets/scrapbook-hero.webp', calendar:'assets/botanical.jpeg',
    finance:'assets/scrapbook-hero.webp', collections:'assets/inspiration.jpeg',
    wishes:'assets/phone-panda.webp', wellness:'assets/scrapbook-hero.webp',
    inbox:'assets/botanical.jpeg', favorites:'assets/inspiration.jpeg',
    media:'assets/scrapbook-hero.webp', trash:'assets/bamboo-wallpaper.webp',
    notifications:'assets/botanical.jpeg'
  }
};
let appearanceSection = 'notes';
const artworkOpen = new Set(['art']);
function artworkSettings(){
  const art=state.settings.artwork||{};
  return { ...art, stickers:{...art.stickers}, sectionBanners:{...art.sectionBanners}, sectionStickers:{...art.sectionStickers} };
}
function artworkValue(art,kind,key){
  if(kind==='wallpaper'||kind==='homeBanner')return art[kind]===undefined?artworkDefaults[kind]:art[kind];
  if(kind==='stickers')return art.stickers[key]===undefined?artworkDefaults.stickers[key]:art.stickers[key];
  if(kind==='sectionBanners')return art.sectionBanners[key]===undefined?(artworkDefaults.sectionBanners[key]||artworkDefaults.homeBanner):art.sectionBanners[key];
  return art.sectionStickers[key]===undefined?artworkDefaults.stickers.inkflower:art.sectionStickers[key];
}
function updateArtwork(kind,key,value){
  document.querySelectorAll('[data-art-group]').forEach(group=>group.open?artworkOpen.add(group.dataset.artGroup):artworkOpen.delete(group.dataset.artGroup));
  const art=artworkSettings();
  if(kind==='wallpaper'||kind==='homeBanner'){
    if(value===undefined)delete art[kind];else art[kind]=value;
  }else if(value===undefined)delete art[kind][key];else art[kind][key]=value;
  state.settings.artwork=art;
  save();
}
async function readArtwork(file,large){
  if(!file?.type.startsWith('image/'))throw Error('Выбери изображение.');
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();
    await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
    const limit=large?1600:480, scale=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/webp',large ? 0.82 : 0.87);
  }finally{URL.revokeObjectURL(url);}
}
function artworkControl(label,kind,key='',large=false){
  const art=artworkSettings(), value=artworkValue(art,kind,key);
  const row=document.createElement('div');row.className='artwork-control';
  const preview=document.createElement('div');preview.className='artwork-preview'+(large?' wide':'');
  if(value){const image=document.createElement('img');image.src=value;image.alt='';preview.append(image);}
  else preview.textContent='Скрыто';
  const details=document.createElement('div');details.className='artwork-control-body';
  const title=document.createElement('strong');title.textContent=label;details.append(title);
  const actions=document.createElement('div');actions.className='artwork-actions';
  const upload=document.createElement('label');upload.className='secondary';upload.textContent='Заменить';
  const input=document.createElement('input');input.type='file';input.accept='image/*';input.hidden=true;
  input.onchange=async()=>{
    if(!input.files[0])return;
    try{updateArtwork(kind,key,await readArtwork(input.files[0],large));toast('Картинка обновлена');}
    catch{toast('Не удалось открыть картинку. Попробуй JPG, PNG или WebP.');}
  };
  upload.append(input);actions.append(upload);
  const reset=document.createElement('button');reset.type='button';reset.className='secondary';reset.textContent='По умолчанию';
  reset.onclick=()=>updateArtwork(kind,key,undefined);actions.append(reset);
  if(kind==='stickers'||kind==='sectionStickers'){
    const hide=document.createElement('button');hide.type='button';hide.className='secondary';hide.textContent='Скрыть';
    hide.onclick=()=>updateArtwork(kind,key,false);actions.append(hide);
  }
  details.append(actions);row.append(preview,details);return row;
}
function prepareAppearance(){
  const art=artworkSettings();
  document.body.classList.toggle('has-custom-wallpaper',!!art.wallpaper);
  if(art.wallpaper)document.body.style.setProperty('--user-wallpaper','url("'+art.wallpaper+'")');
  else document.body.style.removeProperty('--user-wallpaper');
  const hero=document.querySelector('.hero-art');
  if(hero&&art.homeBanner)hero.style.backgroundImage='linear-gradient(90deg,#e5e6bf 0%,#e5e6bf00 38%),url("'+art.homeBanner+'")';
  for(const key of Object.keys(artworkDefaults.stickers)){
    const element=document.querySelector('.scrap-'+key);
    if(!element)continue;
    const value=artworkValue(art,'stickers',key);
    if(value===false)element.style.display='none';
    else if(art.stickers[key])element.style.backgroundImage='url("'+value+'")';
  }
  if(page!=='home'&&page!=='settings'){
    const header=document.querySelector('#content .page-head');
    if(header){
      const artBox=document.createElement('div');artBox.className='section-artwork';artBox.setAttribute('aria-hidden','true');
      const banner=artworkValue(art,'sectionBanners',page), sticker=artworkValue(art,'sectionStickers',page);
      if(banner){const image=document.createElement('img');image.className='section-artwork-banner';image.src=banner;image.alt='';artBox.append(image);}
      if(sticker){const image=document.createElement('img');image.className='section-artwork-sticker';image.src=sticker;image.alt='';artBox.append(image);}
      header.append(artBox);
    }
    const banner=art.sectionBanners[page];
    if(banner)document.querySelectorAll('.wellness-cover-art,.finance-balance-art').forEach(element=>{
      element.style.backgroundImage='linear-gradient(90deg,#e5e6bf 0%,#e5e6bf00 38%),url("'+banner+'")';
    });
  }
  if(page!=='settings')return;
  const panel=document.querySelector('.settings-grid .panel');
  if(!panel)return;
  const details=document.createElement('details');details.className='artwork-settings';details.dataset.artGroup='art';details.open=artworkOpen.has('art');
  details.innerHTML='<summary>Фон, баннеры и декор</summary>';
  details.append(artworkControl('Фон приложения','wallpaper','',true),artworkControl('Баннер главной','homeBanner','',true));
  const stickers=document.createElement('details');stickers.dataset.artGroup='stickers';stickers.open=artworkOpen.has('stickers');stickers.innerHTML='<summary>Декор главной</summary>';
  for(const [key,label] of Object.entries({magnolia:'Цветок на баннере',knot:'Подвеска',lotus:'Цветы у карточек',doll:'Кукла',inkflower:'Цветок у блоков'})){
    stickers.append(artworkControl(label,'stickers',key));
  }
  details.append(stickers);
  const sections=document.createElement('details');sections.dataset.artGroup='sections';sections.open=artworkOpen.has('sections');sections.innerHTML='<summary>Картинки разделов</summary>';
  const select=document.createElement('select');select.setAttribute('aria-label','Раздел');
  for(const [key,label] of Object.entries({...Object.fromEntries(Object.entries(pages).filter(([key])=>!['home','settings'].includes(key)).map(([key,value])=>[key,value[0]])),...Object.fromEntries(state.extraSections.map(item=>[item.id,item.name]))})){
    const option=document.createElement('option');option.value=key;option.textContent=label;select.append(option);
  }
  select.value=appearanceSection;
  if(!select.value)select.selectedIndex=0;
  appearanceSection=select.value;
  const controls=document.createElement('div');
  const refresh=()=>{
    controls.replaceChildren(artworkControl('Картинка раздела','sectionBanners',appearanceSection,true),artworkControl('Декор раздела','sectionStickers',appearanceSection));
  };
  select.onchange=()=>{appearanceSection=select.value;refresh();};
  sections.append(select,controls);refresh();details.append(sections);panel.append(details);
}
