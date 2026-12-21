import {Ribbon} from './ribbon'
import {iphone} from './iphone'
import {Composer,SelectionTools,type PickedText} from './compose'
import {Notebook,bookKey,draftPath,type Anchor,type Note,type Destination} from './notes'
import {ForkGate,checkCandidate,listen,menuFor,paper,proof,request,supported,navLink} from './fork'
import {openRoom} from './room'
import {LeafReader} from './leaf'
import {position,locate,readPlace,writePlace,rememberView,demoView,type Place,type View} from './place'
import {Spread,geometry} from './spread'
import {Margin} from './margin'
import {Contents} from './contents'
import {NativeLayer} from './layer'
import css from './reader.css'
import {el,icon,btn} from './render'
import {Layout,Page,mount} from './pages'
import {findRoot,streaming,readTurns,Block,Turn} from './source'

const ROOT='folio-root',CLOSE='folio-close'
type Transfer={host:HTMLElement;dispose:()=>void;signal:AbortSignal;previous?:HTMLElement|null;creating?:boolean}
async function launch(transfer?:Transfer){
  const existing=document.getElementById(ROOT)
  if(existing&&existing!==transfer?.host){existing.dispatchEvent(new Event(CLOSE));return}
  if(!supported()||!bookKey()){boot();return}
  const path=location.pathname
  const stopped=()=>path!==location.pathname||transfer?.signal.aborted
  const deadline=Date.now()+4800
  let ctx=await request('context')
  while(!stopped()&&Date.now()<deadline&&(!ctx?.ok||transfer?.creating&&ctx.view==='home'&&!ctx.select)){
    await new Promise(r=>setTimeout(r,150))
    ctx=await request('context')
  }
  if(stopped()){transfer?.dispose();return}
  if(!transfer&&document.getElementById(ROOT))return
  if(transfer){
    // Keep the mounted page while ChatGPT swaps visible thread containers.
    // The prior editor must never be made available on the new route.
    if(ctx.ok&&ctx.view==='candidate'){
      const match=await checkCandidate(ctx,transfer.signal)
      if(stopped()){transfer.dispose();return}
      transfer.dispose()
      if(match?.ok){openRoom(match as any,launch);return}
      boot('','分支未接入。请在原书页选择「关联已有分支」。');return
    }
    const until=Date.now()+8000
    while(!stopped()&&Date.now()<until&&(!findRoot()||transfer.previous===findRoot()))
      await new Promise(r=>setTimeout(r,120))
    const stale=stopped()||transfer.previous!=null&&transfer.previous===findRoot()
    transfer.dispose()
    if(stale)return
    if(transfer.creating&&ctx.view!=='room'){boot('','分支未接入。请在原书页选择「关联已有分支」。');return}
  }
  if(ctx.ok&&ctx.view==='candidate'){
    const pending=el('div');pending.id=ROOT;pending.dataset.view='checking'
    const r=pending.attachShadow({mode:'open'}),shade=el('div','stage')
    const label=el('div','fork-check','正在核对原回答和独立分支…')
    const quit=btn('quit','取消接入','flat','');quit.append('取消');label.append(quit);shade.append(label)
    r.append(el('style','',css),shade);document.body.append(pending)
    const abort=new AbortController()
    const cancel=()=>{abort.abort();pending.remove()}
    pending.addEventListener(CLOSE,cancel,{once:true});quit.onclick=cancel
    const match=await checkCandidate(ctx,abort.signal)
    if(abort.signal.aborted)return
    pending.remove()
    if(path!==location.pathname)return
    if(match?.ok){openRoom(match as any,launch);return}
    boot('','未找到匹配的原回答，未关联便条。');return
  }
  if(ctx.ok&&ctx.view==='room'){openRoom(ctx as any,launch);return}
  boot(ctx.select,ctx.view==='unlinked'?'此分支已解除关联，可独立阅读。':'',ctx.main,ctx.anchor,ctx.resume)
}
function boot(select='',notice='',main=false,draftAnchor?:Anchor,resume:View|undefined=demoView()){
  const host=el('div');host.id=ROOT;host.dataset.version=VERSION
  const shadow=host.attachShadow({mode:'open'})
  const style=el('style','',css)
  const stage=el('section','stage'),phone=el('div','phone')
  const head=el('div','bar'),heading=el('div','heading')
  const name=el('b'),status=el('small')
  heading.append(name,status)
  const exit=btn('exit','退出阅读，返回对话')
  const viewport=el('div','viewport'),sheet=el('article','folio-page')
  viewport.append(sheet)
  const rail=el('div','track');rail.setAttribute('aria-label','拖动缩略图翻页')
  const contents=new Contents()
  const nav=el('nav','navigator')
  const first=btn('home','当前已读内容的第一页'),prev=btn('prev','上一页'),next=btn('next','下一页'),last=btn('latest','回到末页并跟随新内容')
  const count=btn('overview-count','查看全部书页','summary','')
  contents.tab.append(heading)
  head.append(exit,contents.tab,btn('overview','全部书页'))
  nav.append(first,prev,count,next,last)
  const footer=el('div','composer fixed-dock')
  const ask=btn('ask',DEMO?'发起本地模拟提问':'在书页上展开 ChatGPT 输入框','ask','')
  const arrow=el('span');arrow.append(icon('chevron'))
  const askLabel=el('span','ask-name'),askTag=el('b','ask-tag')
  arrow.className='ask-arrow'
  ask.append(askLabel,askTag,arrow)
  footer.append(ask)
  const bench=el('div','measure')
  const map=el('section','map'),grid=el('div','collection')
  const mapTop=el('div','map-top'),sectionCount=el('b')
  const more=el('div','more')
  const older=btn('older','载入上一段对话','flat',''),newer=btn('newer','载入下一段对话','flat','')
  older.append('← 载入上一段');newer.append('载入下一段 →')
  more.append(older,newer)
  mapTop.append(contents.header,sectionCount,btn('close-map','关闭总览','ic','exit'))
  map.append(mapTop,more,contents.directory,grid);map.hidden=true
  const toast=el('div','notice');toast.hidden=true;toast.setAttribute('role','status')
  phone.append(viewport,map,toast)
  stage.append(phone,head,footer);shadow.append(style,bench,stage);document.body.append(host)
  const layer=new NativeLayer(shadow,stage,()=>act('resume'))
  const life=new AbortController(),signal=life.signal
  const layout=new Layout(bench),book=new Notebook(notify)
  const margin=new Margin(book,()=>markNotes())
  const note=margin.panel
  stage.append(note)
  contents.header.append(margin.tab);map.append(margin.list);contents.directory.hidden=true
  const pick:SelectionTools=new SelectionTools(shadow,stage,()=>mode==='read'&&map.hidden&&!margin.visible&&!leaf.active&&!gate.visible,signal,page=>spread.mark(page??current))
  stage.append(pick.bar)
  const writer=new Composer(layer,(intent,text)=>{
    if(!book.active&&(DEMO||intent.mode==='main')){book.start(intent,[...known,...frames.map(f=>f.turn.key)],text);schedule()}
  })
  const gate=new ForkGate(stage,()=>write(undefined,undefined,true),notify)
  const leaf:LeafReader=new LeafReader(stage,{
    blocks:pair=>leaf.active?.branch?[]:book.blocks(pair),
    show:(b,i)=>{
      if(mode==='read'&&b.source.isConnected&&layer.open(b,i)){mode='native';openedKey=b.key}
    },
    reconnect:(n,target)=>{void enterBranch(n,'full',target)},
    ask:n=>{if(n.branch)void enterBranch(n,'ask');else write(undefined,n)},
    exit:closeNote,pending:n=>book.active===n,view:saveView,flush:()=>book.store.flush(),signal
  })
  let current=0,following=false,busy=false,dirty=0,toastId=0,streamTimer=0,route=location.pathname
  let panels:Page[]=[],previousPage='',mode:'read'|'native'|'input'='read',ready=false
  let thread:HTMLElement|null=null,readingStarted=false
  let virtual=false,known:string[]=[],held=false,bookStart=0
  let blockMap=new Map<string,Block>()
  let frames:{turn:Turn;offset:number;bottom:number}[]=[]
  let pending: {dir:number;keys:Set<string>;time:number}|null=null
  let pendingTarget:{key:string;time:number}|null=null
  let pendingPage:{note:Note;time:number}|null=null,restored=false
  let placeUnavailable=false
  let bookmark:Place|undefined,seekAt=0,seekTried=false,lastPosition='',lastView='',hydrateTimer=0
  let incoming=select,connecting=false,syncing=false,returnUntil=0,transferring=false
  function saveView(){
    if(signal.aborted||route!==location.pathname||transferring)return
    const view={note:leaf.active?.id||margin.item?.id||'',full:!!leaf.active}
    const id=JSON.stringify(view)
    if(lastView!==id&&bookKey()){lastView=id;rememberView(view)}
  }
  function savePosition(){
    if(placeUnavailable||!readingStarted||bookmark||!panels[current]||signal.aborted||transferring||location.pathname!==route||!bookKey())return
    const key=panels[current].parts[0].key
    const offset=frames.find(f=>f.turn.blocks.some(b=>b.key===key))?.offset
    const place=position(panels,current,offset)
    if(!place)return
    if(layout.balanced)place.flow=2
    place.cards=layout.footprints();place.bodyHeight=layout.height;place.column=spread.column
    const id=JSON.stringify(place)
    if(id!==lastPosition){lastPosition=id;writePlace(place)}
  }
  function restorePosition(root:HTMLElement){
    if(!bookmark||!panels.length)return
    following=false
    if(!seekAt)seekAt=Date.now()
    const fallback=Date.now()-seekAt>3800
    const best=locate(panels,bookmark,fallback)
    if(best>=0){
      current=best
      // A card still loading can temporarily pull the bookmarked paragraph
      // into the preceding page. Keep seeking until that line leads again.
      if(!fallback&&bookmark.cue&&position(panels,best)?.cue!==bookmark.cue)return
      bookmark=undefined
      return
    }
    if(virtual&&!seekTried&&bookmark.offset!=null){
      seekTried=true
      root.scrollTo({top:bookmark.offset+2,behavior:'instant' as ScrollBehavior})
    }
  }
  const preview=()=>paper(sheet,rail,name.textContent||'',contents.tab.querySelector('span')?.textContent||'')
  const ribbon:Ribbon=new Ribbon(stage,rail,nav,footer,{current:()=>current,choose:i=>{spread.recenter();go(i,false,true,!map.hidden)},populate:populateThumb,signal})
  const spread:Spread=new Spread(stage,phone,rail,contents,{
    notes:i=>book.at(i).length,active:i=>!!book.active&&book.page(book.active)===i,
    signal,blocked:()=>mode!=='read'||!map.hidden||margin.visible&&note.matches('.compact,.enlarged')||
      gate.visible||!!leaf.active||transferring||!!pending,
    start:()=>{following=false;pendingTarget=null;closeNote();pick.reset();ribbon.close()},commit:index=>go(index)
  })
  function restoreDraftAnchor(a:Anchor,edit=false){
    let pos=-1
    for(const [i,p] of panels.entries())if(p.parts.some(f=>f.key===a.key&&f.start<=a.start))pos=i
    if(pos>=0)go(pos)
    else if(a.seed){
      const byText=panels.findIndex(p=>p.parts.some(f=>f.node.textContent?.includes(a.seed)))
      if(byText>=0)go(byText)
    }
    if(edit)write(undefined,undefined,true)
    else notify('尚未发送分支问题，未添加便条。')
  }
  function selectBranch(n:Note,edit=false){
    if(mode!=='read'||gate.visible)return
    if(leaf.active)leaf.close()
    const pos=book.page(n)
    if(pos!==undefined)go(pos)
    if(edit){closeNote();write(undefined,undefined,true)}
    else {showNote(n);if(pos===undefined)locateNote(n)}
  }
  async function enterBranch(n:Note,show:'read'|'ask'|'full',target?:Destination){
    if(connecting||!n.branch||signal.aborted)return
    connecting=true
    const link=navLink(n.branch.path)
    const result=await request('reopen',{id:n.id,show,preview:book.page(n)===current?preview():undefined,here:!!link,target})
    connecting=false
    if(signal.aborted||location.pathname!==route)return
    if(result.here&&link?.isConnected&&link.pathname===n.branch.path&&link.origin===location.origin){
      returnUntil=Date.now()+11500
      link.click()
      window.setTimeout(()=>{if(!signal.aborted&&location.pathname===route&&!transferring&&Date.now()>=returnUntil)notify('未能切换聊天，请从历史记录打开已有分支。')},11700)
      return
    }
    if(!result.ok)notify('未能连接原分支，请先检查聊天是否仍可访问。')
    else if(result.waiting)notify('分支已打开，请在对应标签页点一次页读。')
    else if(result.newTab)notify('若分支未自动接入，在新标签页点一次页读。')
  }
  listen(signal,m=>{
    if(location.pathname!==route||signal.aborted)return {ok:false}
    if(m.op==='settings-home'){
      if(gate.visible&&!gate.inFlight)gate.close()
      return {ok:true}
    }
    if(m.op==='draft'&&gate.pending===m.item?.id){
      gate.close(false);notify('分支已打开，发送后会保存便条。');return {ok:true}
    }
    if(m.op==='already'&&gate.pending===m.id){
      gate.close(false);notify('该分支已有独立便条，已打开原关联。');return {ok:true}
    }
    if((m.op==='bound'||m.op==='updated')&&m.item?.branch?.origin===route){
      const item=book.replaceBranch(m.item)
      if(!item)return {ok:false}
      const started=gate.pending===item.id
      if(started)gate.close(false)
      markNotes();margin.refresh();leaf.refresh()
      if(started&&mode==='read'&&book.page(item)===current)showNote(item)
      return {ok:true,preview:m.op==='bound'&&book.page(item)===current?preview():undefined}
    }
    if(m.op==='home'){
      if(m.anchor){
        if(mode==='read'&&!gate.visible&&!leaf.active)restoreDraftAnchor(m.anchor,!!m.main)
        return {ok:true}
      }
      const item=book.items.get(m.id)
      if(!item?.branch)return {ok:false}
      selectBranch(item,!!m.main);return {ok:true}
    }
    return {ok:false}
  })
  async function sync(){
    if(signal.aborted||!ready||!supported()||syncing||location.pathname!==route)return
    if(gate.visible)void gate.status()
    syncing=true
    try{
      await book.syncBranches()
      if(!signal.aborted){
        if(margin.item?.branch&&!book.items.has(margin.item.id)){leaf.close();closeNote()}
        markNotes();margin.refresh();leaf.refresh()
      }
    }finally{syncing=false}
  }
  window.addEventListener('focus',()=>{void sync()},{signal})
  const clearHighlight=()=>{if(typeof CSS!=='undefined'&&CSS.highlights)CSS.highlights.delete('folio-note-anchor')}
  function highlightAnchor(){
    clearHighlight()
    sheet.querySelectorAll('.annotated').forEach(el=>el.classList.remove('annotated'))
    const n=margin.item
    if(!n||book.page(n)!==current||!n.anchor.quote)return
    const rows=[...sheet.querySelectorAll<HTMLElement>('.piece')]
    const node=rows.find(x=>x.dataset.key===n.anchor.key)??rows.find(x=>x.textContent?.includes(n.anchor.seed))
    const body=node?.querySelector('.body')
    if(!node||!body)return
    node.classList.add('annotated')
    if(!CSS.highlights||typeof Highlight==='undefined')return
    const text=body.textContent||'',quote=n.anchor.quote.split(/\n+/)[0]
    const part=panels[current].parts.find(f=>f.key===node.dataset.key)
    let start=n.anchor.start-(part?.start||0)
    if(text.slice(start,start+quote.length)!==quote)start=text.indexOf(quote)
    if(start<0||!quote)return
    const walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT),r=document.createRange()
    let offset=0,at:Node|null,started=false
    while((at=walker.nextNode())){
      const end=offset+(at.textContent?.length||0)
      if(!started&&start>=offset&&start<end){r.setStart(at,start-offset);started=true}
      if(started&&start+quote.length<=end){
        r.setEnd(at,start+quote.length-offset);CSS.highlights.set('folio-note-anchor',new Highlight(r));break
      }
      offset=end
    }
  }
  const number=(n:number)=>String(n).padStart(2,'0')
  const notesAt=(i:number)=>book.at(i).length
  function anchorFor(selected?:PickedText):Anchor{
    const p=panels[current],f=p?.parts.find(f=>f.key===selected?.key)||p?.parts[0]
    const entry=frames.find(row=>row.turn.blocks.some(b=>b.key===f?.key))
    const text=selected?.text||f?.node.querySelector('.body')?.textContent?.trim()||''
    return {page:current,key:f?.key||'',start:(f?.start??0)+(selected?.offset??0),
      seed:text.slice(0,34),quote:selected?.text||'',offset:entry?.offset}
  }
  function labelThumb(t:HTMLElement,i:number){
    contents.decorate(t,i)
    const count=notesAt(i)
    if(count){
      t.dataset.notes=String(count);t.title+=' · '+count+' 张便条';t.setAttribute('aria-label',t.title)
    }else delete t.dataset.notes
    t.classList.toggle('answering',!!book.active&&book.page(book.active)===i)
  }
  function markNotes(){
    if(signal.aborted)return
    spread.markers()
    for(const [i,t] of [...rail.children].entries())labelThumb(t as HTMLElement,i)
    if(!map.hidden)refreshMap(false)
  }
  function notify(text:string){
    toast.textContent=text;toast.hidden=false;clearTimeout(toastId)
    toastId=window.setTimeout(()=>toast.hidden=true,2400)
  }
  function size(){
    host.style.setProperty('--zoom',String(geometry().zoom))
    margin.resize();requestAnimationFrame(()=>gate.align())
    updateDock()
  }
  function updateDock(){
    askLabel.textContent='继续正文'
    askTag.textContent=DEMO?'模拟':''
    askTag.hidden=!DEMO
    ask.title=DEMO?'继续正文 · 模拟提问':'继续正文 · 展开 ChatGPT 原生输入框'
    ask.setAttribute('aria-label',ask.title)
  }
  function leave(){
    if(signal.aborted)return
    if(!transferring&&route===location.pathname)rememberView()
    life.abort();changes.disconnect();writer.close();layer.close();gate.close();leaf.close();book.store.flush();layout.clear();clearHighlight()
    for(const id of [dirty,toastId,streamTimer,hydrateTimer])clearTimeout(id)
    frames=[];panels=[];blockMap.clear();book.live.clear()
    host.remove()
    if(DEMO&&!document.getElementById('folio-reopen')){
      const entry=el('button','','重新打开页读');entry.id='folio-reopen'
      entry.style.cssText='position:fixed;z-index:99;top:10px;right:14px;padding:8px 15px;border:none;border-radius:22px;background:#ddcfff;color:#241938;font:600 14px system-ui;cursor:pointer'
      entry.onclick=()=>{entry.remove();boot()}
      document.body.append(entry)
    }
  }
  function centerRail(){ribbon.sync()}
  function populateThumb(i:number){
    const page=panels[i],t=rail.children[i] as HTMLElement
    if(page&&t&&t.dataset.v!==page.id){
      const mini=el('div','mini-page');mini.inert=true;mount(page,mini,true)
      t.replaceChildren(mini);t.dataset.v=page.id
    }
  }
  function updateThumbs(dest:HTMLElement,large=false){
    while(dest.children.length>panels.length)dest.lastElementChild!.remove()
    for(let i=0;i<panels.length;i++){
      let t=dest.children[i] as HTMLButtonElement|undefined
      if(!t){t=el('button','thumb');t.dataset.jump=''+(i+1);t.setAttribute('aria-label','第 '+(i+1)+' 页');dest.append(t)}
      const page=panels[i]
      labelThumb(t,i)
      const id=page.id+(large&&notesAt(i)>0?'-note':'')
      if(t.dataset.v!==id){
        t.dataset.v=id
        t.replaceChildren()
        // Keep the thin rail light even after reading many replies.
        if(large||Math.abs(i-current)<=20){
          const mini=el('div','mini-page');mini.inert=true;mount(page,mini,true)
          t.append(mini)
        }else t.dataset.v=''
        if(large){
          const label=el('span','thumb-caption')
          label.append(el('b','',number(i+1)),el('span','',notesAt(i)>0?'便条':t.title.split('  ·  ')[1]||''))
          t.append(label)
        }
      }
      t.setAttribute('aria-current',String(i===current))
      if(!large)t.tabIndex=i===current?0:-1
    }
  }
  function paint(rebuild=false,align=true){
    current=Math.max(0,Math.min(panels.length-1,current))
    contents.update(current)
    const p=panels[current]
    if(p){
      if(p.id!==previousPage){mount(p,sheet);highlightAnchor()}
      sheet.dataset.page=String(current+1)
      sheet.setAttribute('aria-label','第 '+(current+1)+' 页，共 '+panels.length+' 页')
      previousPage=p.id
    }else{
      previousPage=''
      const msg=el('div','empty')
      msg.append(el('b','','等待对话内容'),DEMO?'正在准备本地示例…':'可以点下方按钮回到 ChatGPT 提问，或先在原网页滚到想读的回答。')
      sheet.replaceChildren(msg);sheet.removeAttribute('data-page')
    }
    name.textContent=DEMO?'从单位圆到正弦波':document.title.replace(/^(ChatGPT|OpenAI)\s*[-·–—|]\s*|\s*[-·–—|]\s*ChatGPT$/gi,'')||'当前对话'
    const live=book.active?'页边追问生成中':busy?'生成中 · 第 '+Math.max(1,panels.length)+' 页':(DEMO?'离线演示':virtual?'已载入片段 · 总览可续读':'对话阅读')
    status.textContent=busy&&!following?'回看中  ·  '+live:live
    status.classList.toggle('live',busy||!!book.active)
    count.replaceChildren(el('b','',p?number(current+1):'00'),el('span','',' / '+number(panels.length)))
    count.classList.toggle('live',busy&&!following)
    prev.disabled=current===0&&!virtual
    next.disabled=current+1>=panels.length&&!virtual
    updateDock()
    margin.refresh()
    last.title=busy?'返回生成中的第 '+panels.length+' 页':'回到已载入内容的末页'
    more.hidden=!virtual
    if(rebuild||rail.childElementCount!==panels.length)updateThumbs(rail)
    else {
      const old=rail.querySelector<HTMLElement>('[aria-current=true]')
      if(old){old.setAttribute('aria-current','false');old.tabIndex=-1}
      const t=rail.children[current] as HTMLElement|undefined
      if(t){t.setAttribute('aria-current','true');t.tabIndex=0}
      if(t&&!t.dataset.v)updateThumbs(rail)
    }
    if(!map.hidden)refreshMap(align)
    if(align)centerRail()
    spread.update(panels,current)
    margin.resize()
    savePosition()
  }
  function closeNote(){
    if(!margin.visible)return
    margin.close();highlightAnchor();markNotes();saveView()
  }
  function showNote(n?:Note,selected?:PickedText){
    if(!n&&!panels.length)return
    following=false;ribbon.close();closeMap();pick.reset()
    margin.resize()
    if(n)margin.open(n);else margin.blank(anchorFor(selected))
    markNotes();highlightAnchor();saveView()
  }
  function closeMap(){
    const open=!map.hidden
    if(open){ribbon.close();map.hidden=true;grid.replaceChildren();contents.clear();margin.clearList();viewport.inert=false;footer.inert=false}
    contents.tab.setAttribute('aria-expanded','false')
    if(open){delete stage.dataset.map;stage.focus({preventScroll:true})}
  }
  function refreshMap(align:boolean){
    const outline=!contents.directory.hidden,notes=!margin.list.hidden
    sectionCount.textContent=notes?book.count+' 张':outline?contents.count+' 标题':panels.length+' 页'
    if(notes)return margin.renderList(current,align)
    if(outline){
      const row=contents.render(current,align);contents.markNotes(notesAt);return row
    }
    updateThumbs(grid,true)
    const active=grid.children[current] as HTMLElement|undefined
    if(align)active?.scrollIntoView({block:'center',behavior:'instant' as ScrollBehavior})
    return active
  }
  function openMap(outline:boolean,notes=false){
    closeNote();pick.reset();following=false;map.hidden=false;grid.hidden=outline||notes
    ribbon.close();stage.dataset.map='';margin.list.hidden=!notes; margin.tab.setAttribute('aria-pressed',String(notes))
    viewport.inert=true;footer.inert=true
    contents.switchView(outline)
    if(notes)contents.tiles.setAttribute('aria-pressed','false')
    contents.tab.setAttribute('aria-expanded',String(outline))
    const row=refreshMap(true)
    ;(row||contents.book).focus({preventScroll:true})
  }
  function go(index:number,follow=false,align=true,keepMap=false){
    bookmark=undefined;resume=undefined;pendingTarget=null;pendingPage=null
    ribbon.close();closeNote();pick.reset();if(!keepMap)closeMap();following=follow
    if(index<0||index>=panels.length){
      if(virtual&&panels.length){loadPart(index<0?-1:1);return}
      index=Math.max(0,Math.min(panels.length-1,index))
    }
    current=index;paint(false,align)
  }
  function loadPart(dir:number){
    if(!virtual||!thread||pending)return
    held=false
    if(!frames.length){thread.scrollTo({top:dir<0?0:thread.scrollHeight,behavior:'instant' as ScrollBehavior});schedule();return}
    const end=dir>0?frames[frames.length-1].bottom:frames[0].offset
    if((dir>0&&end>=thread.scrollHeight-220)||(dir<0&&end<=150)){
      notify(dir>0?'已到对话末尾':'已到对话开头');return
    }
    pending={dir,keys:new Set(frames.map(f=>f.turn.key)),time:Date.now()}
    following=false;closeMap()
    thread.scrollTo({top:Math.max(0,end+(dir>0?80:-thread.clientHeight-80)),behavior:'instant' as ScrollBehavior})
    notify(dir>0?'正在载入下一段…':'正在载入上一段…');schedule()
  }
  function locateNote(n:Note){
    if(!thread||n.anchor.offset===undefined)return
    pendingPage={note:n,time:Date.now()};following=false;held=false
    thread.scrollTo({top:Math.max(0,n.anchor.offset+2),behavior:'instant' as ScrollBehavior})
    schedule()
  }
  function merge(turns:Turn[],root:HTMLElement){
    const r=root.getBoundingClientRect()
    const fresh=turns.map(t=>{
      const box=t.node.getBoundingClientRect()
      const top=(box.height?box:t.blocks[0].source.getBoundingClientRect()).top
      const bottom=(box.height?box:t.blocks[t.blocks.length-1].source.getBoundingClientRect()).bottom
      return {turn:t,offset:top-r.top+root.scrollTop,bottom:bottom-r.top+root.scrollTop}
    })
    virtual=!!root.querySelector('[data-virtualized-turns-below],[data-virtualized-turn]')
    if(!virtual){frames=fresh;return}
    const keys=new Set(fresh.map(f=>f.turn.key))
    // A scroll list can unmount a complete row or recycle its outer article.
    // Check the actual contents: a still-mounted shell may already represent another turn.
    frames=frames.filter(f=>!keys.has(f.turn.key)&&!f.turn.blocks.some(b=>b.source.isConnected))
    frames.push(...fresh);frames.sort((a,b)=>a.offset-b.offset)
  }
  function sample(){
    clearTimeout(dirty)
    dirty=0
    if(signal.aborted||!ready||transferring)return
    if(location.pathname!==route){
      if(gate.inFlight||returnUntil>Date.now()){
        if(!bookKey())return
        transferring=true
        void launch({host,signal,creating:gate.inFlight,previous:thread,dispose:()=>{gate.close(false);leave()}})
        return
      }
      // A new chat receives its permanent URL when the first message is sent.
      if(!route.includes('/c/')&&location.pathname.includes('/c/')){route=location.pathname;book.store.updateBook();saveView()}
      else {leave();return}
    }
    if(gate.visible)return
    if(mode==='native'){
      if(layer.valid)return
      hideNative();notify('原组件已被网页更新，已返回书页')
    }
    if(mode==='input'&&!book.hasPending&&!book.active&&!busy){
      if(writer.valid)return
      hideNative();notify('输入框已由网页更新，可以重新打开')
    }
    const root=findRoot()
    const active=streaming()
    if(root!==thread){
      changes.disconnect();thread=root
      if(root)changes.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-checked','aria-pressed','aria-valuenow','data-state','data-is-streaming','data-talvt-turn-state','data-d-component','viewBox','width','height','src','hidden']})
    }
    const turns=root?readTurns(root):[]
    const receipt=book.receive(turns,active)
    known=turns.map(t=>t.key)
    if(book.hasPending&&mode==='read')return
    if(receipt.confirmed){
      const inEditor=mode==='input'
      if(inEditor)hideNative()
      following=receipt.confirmed.mode==='main'
      held=!following
      if(following)closeNote()
      // If the reader has already moved away, update the original page's
      // marker without covering another page, note or the open directory.
      if(receipt.created&&(inEditor||map.hidden&&!margin.visible&&book.page(receipt.created)===current))showNote(receipt.created)
    }
    busy=active&&!book.active
    if(mode==='input'){
      writer.busy(!!book.active||busy)
      if(!writer.valid&&!book.hasPending)hideNative()
      else return
    }
    let mains=turns.filter(t=>!book.hidden(t.key))
    if(pendingPage&&Date.now()-pendingPage.time>3500){pendingPage=null;notify('网页尚未载入原页，可以先看便条文字')}
    if(!restored&&turns.length&&!readingStarted){
      restored=true
      if(!mains.length&&root&&root.querySelector('[data-virtualized-turn]')){
        const last=book.owner(turns.at(-1)!.key)
        if(last)locateNote(last)
      }
    }
    if(held&&!book.active&&!receipt.done&&mains.some(t=>t.prompt!==undefined&&!frames.some(f=>f.turn.key===t.key))&&active)held=false
    if(book.active||receipt.done){
      // The webpage can replace or scroll its virtual rows while answering.
      // Keep the already mounted book and thumbnail ids completely untouched.
      if(receipt.created||receipt.done||bookStart!==book.version){
        markNotes();bookStart=book.version
        status.textContent=book.active?'页边追问生成中':'页边追问已存入便条'
        status.classList.toggle('live',!!book.active)
      }
      margin.refresh();leaf.refresh()
      if(!pendingTarget&&!pending)return
    }
    if(held&&!pendingTarget&&!pending){
      const existing=new Set(frames.map(f=>f.turn.key))
      mains=mains.filter(t=>existing.has(t.key))
      if(!virtual&&mains.length!==existing.size)return
    }
    if(!root||!mains.length){
      if(root&&turns.length)virtual=!!root.querySelector('[data-virtualized-turn],[data-virtualized-turns-below]')
      if(!readingStarted)paint()
      else if(margin.visible)margin.refresh()
      return
    }
    const anchor=panels[current]?.parts[0]
    merge(mains,root)
    const blocks=frames.flatMap(f=>f.turn.blocks)
    blockMap=new Map(blocks.map(b=>[b.key,b]))
    panels=layout.build(blocks,busy);contents.build(panels);book.index(panels)
    const idx=(key:string,start=0)=>panels.findIndex(p=>p.parts.some(s=>s.key===key&&s.start===start))
    if(!readingStarted){
      hydrateTimer=window.setTimeout(()=>{if(layout.release())schedule()},5000)
      following=busy
      const line=root.getBoundingClientRect().top+Math.min(160,root.clientHeight*.2)
      const firstHere=blocks.find(b=>b.source.getBoundingClientRect().bottom>=line)
      current=DEMO?0:firstHere?Math.max(0,idx(firstHere.key)):0
      readingStarted=true
    }
    if(following)current=panels.length-1
    else if(anchor){const found=idx(anchor.key,anchor.start);if(found!==-1)current=found}
    if(bookmark)restorePosition(root)
    if(pending){
      const req=pending
      const added=frames.filter(f=>!req.keys.has(f.turn.key))
      if(added.length){
        const blocks=added.flatMap(f=>f.turn.blocks)
        current=Math.max(0,idx((req.dir>0?blocks[0]:blocks[blocks.length-1]).key))
        pending=null;toast.hidden=true
      }else if(Date.now()-req.time>3500){pending=null;notify('这一段尚未加载，可回原对话滚动后再试')}
    }
    if(pendingTarget){
      const b=blockMap.get(pendingTarget.key)
      if(b?.source.isConnected){pendingTarget=null;openBlock(b);return}
      if(Date.now()-pendingTarget.time>3400){pendingTarget=null;notify('未能定位该控件，请回原对话重新打开')}
    }
    if(pendingPage){
      const pos=book.page(pendingPage.note)
      if(pos!==undefined){
        const n=pendingPage.note
        current=pos;pendingPage=null;paint(true);showNote(n);return
      }
    }
    paint(true)
    if(leaf.active)leaf.refresh()
    if(incoming){
      const item=book.items.get(incoming);incoming=''
      if(item?.branch)selectBranch(item,main)
      else if(draftAnchor)restoreDraftAnchor(draftAnchor,main)
    }else if(resume&&!bookmark){
      const {note,full}=resume
      resume=undefined
      const n=book.items.get(note)
      if(n&&mode==='read'&&!gate.visible&&!margin.visible&&map.hidden){
        showNote(n)
        if(full)leaf.open(n,current+1)
      }else saveView()
    }
  }
  function schedule(){
    if(!dirty&&!signal.aborted)dirty=window.setTimeout(sample,120)
  }
  const changes=new MutationObserver(schedule)
  let openedKey=''
  function write(selected?:PickedText,threadNote?:Note,forceMain=false){
    if(mode!=='read'||transferring||location.pathname!==route)return
    if(threadNote?.branch){void enterBranch(threadNote,'ask');return}
    if(book.hasPending){notify('正在等网页确认上一条提问');return}
    if((book.active||busy)&&selected){notify('这轮回复完成后可引用选文');return}
    ribbon.close();closeMap();pick.reset();following=false
    const anchor=threadNote?{...threadNote.anchor,quote:threadNote.type==='memo'?threadNote.anchor.quote:''}:anchorFor(selected)
    const side=!forceMain&&(!!selected||!!threadNote)
    if(!DEMO&&side){
      if(leaf.active)leaf.close()
      if(!bookKey()||draftPath(location.pathname)||!book.local||!supported()){notify('独立追问需要已保存的聊天和本机便条存储。');return}
      if(busy||streaming()){notify('请等当前回答生成完毕后再创建分支。');return}
      const index=frames.findIndex(f=>f.turn.blocks.some(b=>b.key===anchor.key))
      let turn=frames[index]?.turn
      if(turn?.prompt!==undefined&&!turn.combined&&frames[index+1]?.turn.prompt===undefined)turn=frames[index+1]?.turn
      if(!turn?.node.isConnected){
        if(thread&&anchor.offset!==undefined)thread.scrollTo({top:anchor.offset+1,behavior:'instant' as ScrollBehavior})
        notify('正在载入原回答。载入后请再次选择页边追问。');schedule();return
      }
      if(!turn.reply.length||!menuFor(turn)){notify('网页未提供该回答的分支入口，已保留书页。');return}
      const item=book.create('chat',anchor),view=preview()
      item.anchor.page=current
      item.branch={path:'',origin:location.pathname,source:turn.key,proof:proof(turn),updated:Date.now(),parentTitle:view.name,pages:view.total,chapter:view.chapter}
      gate.open({item,turn,preview:view});return
    }
    const excerpt=[...sheet.querySelectorAll<HTMLElement>('.piece:not(.crop)>.body')].map(n=>n.innerText.trim()).join('\n').trim()
    if(!writer.open({anchor,mode:side&&anchor.key?'margin':'main',parent:threadNote?.type==='chat'?threadNote.id:undefined},current+1,excerpt,!!book.active||busy)){
      notify('当前网页未提供可展开的输入框，书页已保留');return
    }
    mode='input'
  }
  function hideNative(){
    if(mode==='input'&&book.hasPending&&!writer.submitted)book.cancel()
    writer.close();mode='read';layer.close();stage.hidden=false
    const f=document.activeElement
    if(f instanceof HTMLElement&&f!==host)f.blur()
    stage.focus({preventScroll:true})
  }
  function openBlock(b:Block){
    if(mode!=='read')return
    following=false;closeMap()
    if(!margin.block(b.key))closeNote()
    if(b.source.isConnected){
      if(!layer.open(b,current+1)){
        notify('此控件暂时无法在书页上展开');return
      }
      layout.pin(b,blockMap)
      mode='native';openedKey=b.key;toast.hidden=true
      return
    }
    const entry=frames.find(f=>f.turn.blocks.some(m=>m.key===b.key))
    if(!entry||!thread){notify('请在原对话中载入此组件');return}
    pendingTarget={key:b.key,time:Date.now()}
    thread.scrollTo({top:entry.offset,behavior:'instant' as ScrollBehavior});notify('正在定位原控件…');schedule()
  }
  function act(a:string){
    switch(a){
      case 'prev':go(current-1,false,true,!map.hidden);break
      case 'next':go(current+1,false,true,!map.hidden);break
      case 'home':go(0);break
      case 'latest':go(Math.max(0,panels.length-1),true);break
      case 'overview':case 'overview-count':case 'grid-view':openMap(false);break
      case 'toc':case 'outline-view':openMap(true);break
      case 'notes-view':openMap(false,true);break
      case 'close-map':closeMap();break
      case 'note':case 'page-notes':
        if(margin.visible)closeNote()
        else if(panels.length)showNote(book.at(current)[0])
        else if(book.count)openMap(false,true)
        break
      case 'new-note':showNote();break
      case 'note-prev':margin.cycle(-1);highlightAnchor();saveView();break
      case 'note-next':margin.cycle(1);highlightAnchor();saveView();break
      case 'find-note-page':if(margin.item)locateNote(margin.item);break
      case 'expand-note':
        if(margin.item?.type==='chat')leaf.open(margin.item,current+1)
        else margin.toggleSize()
        break
      case 'read-note':if(margin.item)leaf.open(margin.item,current+1);break
      case 'open-branch':if(margin.item?.branch)void enterBranch(margin.item,'read');break
      case 'remove-note':void margin.erase().then(ok=>{if(ok){held=false;highlightAnchor();sample();markNotes();saveView()}});break
      case 'continue-note':if(margin.item)write(undefined,margin.item);break
      case 'quote-ask':{const item=pick.take();if(item){spread.select(item.page);write(item)}break}
      case 'quote-note':{const item=pick.take();if(item){spread.select(item.page);showNote(undefined,item)}break}
      case 'save':closeNote();break
      case 'ask':closeNote();write(undefined,undefined,true);break
      case 'page-ask':closeNote();if(panels.length)write(undefined,book.create('memo',anchorFor()));break
      case 'ask-margin':
        if(DEMO)writer.change('margin')
        else {hideNative();write(undefined,book.create('memo',anchorFor()))}
        break
      case 'ask-main':writer.change('main');break
      case 'insert-quote':writer.insertQuote();break
      case 'question-prev':layer.step(-1);break
      case 'question-next':layer.step(1);break
      case 'resume':{
        hideNative();sample();centerRail()
        if(margin.visible)margin.refresh()
        if(openedKey){
          const entry=[...stage.querySelectorAll<HTMLElement>('[data-open]')].find(t=>t.dataset.open===openedKey)
          entry?.focus({preventScroll:true});openedKey=''
        }
        break
      }
      case 'exit':leave();break
      case 'older':loadPart(-1);break
      case 'newer':loadPart(1);break
    }
  }
  let suppress=0
  shadow.addEventListener('click',e=>{
    const n=e.target
    if(!(n instanceof Element))return
    const t=n.closest<HTMLElement>('[data-act],[data-paper-act],[data-locator],[data-jump],[data-open],[data-section],[data-memo]')
    if(!t||Date.now()<suppress)return
    if(t.dataset.locator){closeNote();pick.reset();ribbon.toggle(t);return}
    if(t.dataset.paperAct){act(t.dataset.paperAct);return}
    if(t.dataset.memo){
      const n=book.items.get(t.dataset.memo)
      if(n){
        const i=book.page(n)
        if(i!==undefined)go(i)
        showNote(n)
      }
      return
    }
    if(t.dataset.section){
      const key=t.dataset.section,entry=contents.select(key)
      if(entry){
        go(entry.page)
        const title=[...sheet.querySelectorAll<HTMLElement>('.title')].find(x=>x.dataset.key===key)
        if(title){
          sheet.querySelectorAll('.landed').forEach(t=>t.classList.remove('landed'))
          // Replay the location cue even on a repeated jump to the same heading.
          void title.offsetWidth;title.classList.add('landed')
        }
      }
      return
    }
    if(t.dataset.act)act(t.dataset.act)
    if(t.dataset.jump)go(Number(t.dataset.jump)-1)
    if(t.dataset.open){
      if(document.getSelection()?.toString())return
      const dest=margin.destination(t.dataset.open)
      if(dest&&margin.item?.branch&&note.contains(t)){void enterBranch(margin.item,'full',dest);return}
      const b=margin.block(t.dataset.open)??blockMap.get(t.dataset.open);if(b)openBlock(b)
    }
  })
  let gesture:{start:number;y:number;idx:number;pid:number}|null=null
  stage.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary)return
    const t=e.target as Element
    if(!map.hidden||!t.closest('.viewport')||t.closest('.leaf,.sheet'))return
    if(!note.hidden)closeNote()
    gesture={start:e.clientX,y:e.clientY,idx:current,pid:e.pointerId}
  })
  function finish(e:PointerEvent){
    const g=gesture;if(!g||g.pid!==e.pointerId)return
    gesture=null
    if(e.type==='pointercancel')return
    const dx=e.clientX-g.start
    if(Math.abs(dx)>56&&Math.abs(dx)>1.4*Math.abs(e.clientY-g.y)&&!document.getSelection()?.toString()){
      suppress=Date.now()+180;go(g.idx+(dx<0?1:-1))
    }
  }
  stage.addEventListener('pointerup',finish)
  stage.addEventListener('pointercancel',finish)
  let lastWheel=0
  stage.addEventListener('wheel',e=>{
    if(e.ctrlKey||!map.hidden||note.contains(e.target as Node))return
    e.preventDefault()
    if(ribbon.visible)return
    const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
    if(Math.abs(d)>1&&Date.now()-lastWheel>330){lastWheel=Date.now();go(current+Math.sign(d))}
  },{passive:false})
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return
    if(gate.visible){gate.keyboard(e);return}
    if(mode!=='read'){
      layer.keyboard(e)
      return
    }
    if(leaf.active){leaf.keyboard(e);return}
    if((map.hidden||ribbon.visible||shadow.activeElement!==contents.filter)&&note.hidden&&ribbon.keyboard(e))return
    if(e.key==='Escape'&&spread.cancel()){e.preventDefault();e.stopPropagation();return}
    if(e.key==='Tab'){
      const layer=!note.hidden?note:!pick.bar.hidden?pick.bar:phone
      const areas=layer===phone?(map.hidden?[stage]:[map]):[layer]
      const controls=areas.flatMap(area=>[...area.querySelectorAll<HTMLElement>('textarea,input,button:not(:disabled),[tabindex="0"]')]).filter(n=>
        !n.closest('[hidden],[inert]')&&n.tabIndex>=0&&n.getClientRects().length&&(!rail.contains(n)||n.getAttribute('aria-current')==='true'))
      const it=controls.findIndex(n=>n===shadow.activeElement)
      if(controls.length&&(it===-1||(it===0&&e.shiftKey)||(it===controls.length-1&&!e.shiftKey))){
        e.preventDefault();controls[e.shiftKey?controls.length-1:0].focus()
      }
      e.stopPropagation();return
    }
    if(!note.hidden){if(e.key==='Escape')closeNote();e.stopPropagation();return}
    const k=e.key
    if(k==='Escape'){if(!pick.bar.hidden)pick.take();else if(!map.hidden&&contents.filter.value){contents.filter.value='';refreshMap(true)}else if(!map.hidden)closeMap();else leave()}
    else if(!map.hidden){
      if(shadow.activeElement===contents.filter&&k==='Enter'){
        contents.list.querySelector<HTMLElement>('[data-section]')?.click()
      }else if(shadow.activeElement!==contents.filter&&['ArrowLeft','ArrowRight','PageUp','PageDown'].includes(k)){
        act(k==='ArrowLeft'||k==='PageUp'?'prev':'next')
      }else return
    }
    else if(k==='Home')act('home')
    else if(k==='End')act('latest')
    else if(k==='ArrowLeft'||k==='PageUp')act('prev')
    else if(k==='ArrowRight'||k==='PageDown')act('next')
    else if(k==='Enter'&&shadow.activeElement?.hasAttribute('data-open'))(shadow.activeElement as HTMLElement).click()
    else return
    e.preventDefault();e.stopPropagation()
  },{signal,capture:true})
  window.addEventListener('resize',size,{signal})
  document.addEventListener('input',schedule,{signal,capture:true})
  document.addEventListener('load',schedule,{signal,capture:true})
  host.addEventListener(CLOSE,leave,{once:true})
  function watch(){
    if(signal.aborted)return
    if(location.pathname!==route||!thread?.isConnected||pending||pendingPage||pendingTarget||bookmark||book.tracking||(mode==='input'&&!writer.valid)||busy!==streaming())schedule()
    if(mode==='native'&&!layer.valid)schedule()
    streamTimer=window.setTimeout(watch,475)
  }
  stage.tabIndex=-1
  stage.setAttribute('role','dialog')
  stage.setAttribute('aria-label','页读')
  stage.setAttribute('aria-modal','true')
  window.addEventListener('pagehide',()=>book.store.flush(),{signal})
  size()
  if(!resume?.note)saveView()
  void Promise.all([book.load(),readPlace('',()=>{placeUnavailable=true})]).then(([,at])=>{
    if(signal.aborted)return
    bookmark=incoming?undefined:at
    spread.restore(at?.column)
    // A 736px book can also be an old edition. Never infer the algorithm
    // from the height, or treat an inaccessible bookmark as a new book.
    const fresh=!at&&!book.count&&!placeUnavailable&&(!supported()||!bookKey()||book.local)
    layout.edition(at?at.bodyHeight??652:undefined,at?.flow===2||fresh)
    stage.dataset.flow=layout.balanced?'2':'1'
    stage.dataset.height=String(layout.height)
    layout.prime(at?.cards)
    ready=true;sample();watch()
    if(!leaf.active&&!margin.visible)stage.focus({preventScroll:true})
    if(notice)notify(notice)
  })
}
const runtime=globalThis as typeof globalThis & {__folioAutoStart?:{path:string;until:number};__folioWake?:RuntimeReceiver}
// When only the toolbar permission is available, the worker may no longer see
// this tab's URL after the book closes. A request from this same extension
// can reconnect this document for an explicit return to the identical chat.
if(supported()&&chrome.runtime.onMessage&&!runtime.__folioWake){
  runtime.__folioWake=(m,sender,respond)=>{
    if(sender.id!==chrome.runtime.id||m?.scope!=='folio-branch-1'||m.op!=='wake'||
      location.origin!=='https://chatgpt.com'||m.path!==location.pathname||!bookKey()||document.getElementById(ROOT))return
    respond({ok:true})
    void launch()
  }
  chrome.runtime.onMessage.addListener(runtime.__folioWake)
}
const auto=runtime.__folioAutoStart
delete runtime.__folioAutoStart
if(SAFARI)iphone(launch)
else if(!auto||auto.until>=Date.now()&&auto.path===location.pathname&&!document.getElementById(ROOT))void launch()
