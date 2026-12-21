import {Contents} from './contents'
import {NativeLayer} from './layer'
import css from './reader.css'
import {el,icon,btn} from './render'
import {Layout,Page,mount} from './pages'
import {composer,findRoot,streaming,readTurns,Block,Turn} from './source'

const ROOT='folio-root',CLOSE='folio-close'
function boot(){
  const existing=document.getElementById(ROOT)
  if(existing){existing.dispatchEvent(new Event(CLOSE));return}
  const host=el('div');host.id=ROOT;host.dataset.version=VERSION
  const shadow=host.attachShadow({mode:'open'})
  const style=el('style','',css)
  const stage=el('section','stage'),phone=el('div','phone')
  const head=el('div','bar'),heading=el('div','heading')
  const name=el('b'),status=el('small')
  heading.append(name,status)
  head.append(btn('exit','退出阅读，返回对话'),heading,btn('overview','全部书页'))
  const viewport=el('div','viewport'),sheet=el('article','folio-page')
  viewport.append(sheet)
  const rail=el('div','track');rail.setAttribute('aria-label','拖动缩略图翻页')
  const contents=new Contents()
  const nav=el('nav','navigator')
  const first=btn('home','当前已读内容的第一页'),prev=btn('prev','上一页'),next=btn('next','下一页'),last=btn('latest','回到末页并跟随新内容')
  const count=btn('overview-count','查看全部书页','summary','')
  nav.append(first,prev,contents.tab,count,next,last)
  const footer=el('div','composer')
  const ask=btn('ask',DEMO?'尝试模拟追问':'回原对话继续提问','ask','ask')
  const arrow=el('span');arrow.append(icon('chevron'))
  ask.append(DEMO?'模拟追问，试试边聊边翻':'回到 ChatGPT 继续提问',arrow)
  const memo=btn('note','本页便条，仅本次打开期间保留')
  footer.append(memo,ask)
  const bench=el('div','measure')
  const map=el('section','map'),grid=el('div','collection')
  const mapTop=el('div','map-top'),sectionCount=el('b')
  const more=el('div','more')
  const older=btn('older','载入上一段对话','flat',''),newer=btn('newer','载入下一段对话','flat','')
  older.append('← 载入上一段');newer.append('载入下一段 →')
  more.append(older,newer)
  mapTop.append(contents.header,sectionCount,btn('close-map','关闭总览','ic','exit'))
  map.append(mapTop,more,contents.directory,grid);map.hidden=true
  const note=el('aside','sheet'),noteTop=el('div','sheet-top'),noteTitle=el('b'),noteText=el('textarea'),done=btn('save','收起便条','flat','')
  noteText.maxLength=6000;noteText.placeholder='记下这一页的疑问或理解…'
  done.append('完成');noteTop.append(noteTitle,done)
  note.append(noteTop,noteText,el('small','','便条只在本次阅读中保留，退出后清空。'));note.hidden=true
  const toast=el('div','notice');toast.hidden=true;toast.setAttribute('role','status')
  phone.append(head,viewport,nav,rail,footer,map,note,toast)
  stage.append(phone);shadow.append(style,bench,stage);document.body.append(host)
  const layer=new NativeLayer(shadow,stage,()=>act('resume'))
  const life=new AbortController(),signal=life.signal
  const layout=new Layout(bench),memos=new Map<string,string>()
  let current=0,following=false,busy=false,dirty=0,toastId=0,streamTimer=0,route=location.pathname
  let panels:Page[]=[],previousPage='',mode:'read'|'native'|'input'='read',wasStreaming=false
  let thread:HTMLElement|null=null,readingStarted=false
  let noteKey='',virtual=false,slideLock=false
  let blockMap=new Map<string,Block>()
  let frames:{turn:Turn;offset:number;bottom:number}[]=[]
  let pending: {dir:number;keys:Set<string>;time:number}|null=null
  let pendingTarget:{key:string;time:number}|null=null
  const number=(n:number)=>String(n).padStart(2,'0')
  const ref=(i:number)=>{const p=panels[i]?.parts[0];return p?p.key+'@'+p.start:''}
  function notify(text:string){
    toast.textContent=text;toast.hidden=false;clearTimeout(toastId)
    toastId=window.setTimeout(()=>toast.hidden=true,2400)
  }
  function size(){
    const gap=innerWidth<520?0:18
    host.style.setProperty('--zoom',String(Math.min(innerWidth/393,(innerHeight-gap)/852,1.28)))
  }
  function leave(){
    life.abort();changes.disconnect();layer.close();layout.clear()
    for(const id of [dirty,toastId,streamTimer])clearTimeout(id)
    frames=[];panels=[];blockMap.clear();memos.clear()
    host.remove()
    if(DEMO&&!document.getElementById('folio-reopen')){
      const entry=el('button','','重新打开页读');entry.id='folio-reopen'
      entry.style.cssText='position:fixed;z-index:99;top:10px;right:14px;padding:8px 15px;border:none;border-radius:22px;background:#ddcfff;color:#241938;font:600 14px system-ui;cursor:pointer'
      entry.onclick=()=>{entry.remove();boot()}
      document.body.append(entry)
    }
  }
  function centerRail(){
    if(!rail.children.length)return
    rail.scrollLeft=28*current
  }
  function updateThumbs(dest:HTMLElement,large=false){
    while(dest.children.length>panels.length)dest.lastElementChild!.remove()
    for(let i=0;i<panels.length;i++){
      let t=dest.children[i] as HTMLButtonElement|undefined
      if(!t){t=el('button','thumb');t.dataset.jump=''+(i+1);t.setAttribute('aria-label','第 '+(i+1)+' 页');dest.append(t)}
      const page=panels[i]
      contents.decorate(t,i)
      const id=page.id+(large&&memos.has(ref(i))?'-note':'')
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
          label.append(el('b','',number(i+1)),el('span','',memos.has(ref(i))?'便条':t.title.split('  ·  ')[1]||''))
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
      if(p.id!==previousPage)mount(p,sheet)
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
    const live=busy?'生成中 · 第 '+Math.max(1,panels.length)+' 页':(DEMO?'离线演示':virtual?'已载入片段 · 总览可续读':'对话阅读')
    status.textContent=busy&&!following?'回看中  ·  '+live:live
    status.classList.toggle('live',busy)
    count.replaceChildren(el('b','',p?number(current+1):'00'),el('span','',' / '+number(panels.length)))
    count.classList.toggle('live',busy&&!following)
    prev.disabled=current===0&&!virtual
    next.disabled=current+1>=panels.length&&!virtual
    memo.classList.toggle('marked',memos.has(ref(current)))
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
    if(!map.hidden)refreshMap(align||slideLock)
    if(align&&!slideLock)centerRail()
  }
  function closeNote(){
    if(!note.hidden){
      if(noteKey&&noteText.value.trim())memos.set(noteKey,noteText.value)
      else memos.delete(noteKey)
      memo.classList.toggle('marked',memos.has(ref(current)));note.hidden=true
    }
  }
  function closeMap(){
    const open=!map.hidden
    if(open){map.hidden=true;grid.replaceChildren();contents.clear();viewport.inert=false;footer.inert=false}
    contents.tab.setAttribute('aria-expanded','false')
    if(open)stage.focus({preventScroll:true})
  }
  function refreshMap(align:boolean){
    const outline=grid.hidden
    sectionCount.textContent=outline?contents.count+' 个标题':panels.length+' 页'
    if(outline)return contents.render(current,align)
    updateThumbs(grid,true)
    const active=grid.children[current] as HTMLElement|undefined
    if(align)active?.scrollIntoView({block:'center',behavior:'instant' as ScrollBehavior})
    return active
  }
  function openMap(outline:boolean){
    closeNote();following=false;map.hidden=false;grid.hidden=outline
    viewport.inert=true;footer.inert=true
    contents.switchView(outline)
    contents.tab.setAttribute('aria-expanded',String(outline))
    const row=refreshMap(true)
    ;(row||contents.book).focus({preventScroll:true})
  }
  function go(index:number,follow=false,align=true,keepMap=false){
    closeNote();if(!keepMap)closeMap();following=follow
    if(index<0||index>=panels.length){
      if(virtual&&panels.length){loadPart(index<0?-1:1);return}
      index=Math.max(0,Math.min(panels.length-1,index))
    }
    current=index;paint(false,align)
  }
  function loadPart(dir:number){
    if(!virtual||!thread||pending||!frames.length)return
    const end=dir>0?frames[frames.length-1].bottom:frames[0].offset
    if((dir>0&&end>=thread.scrollHeight-220)||(dir<0&&end<=150)){
      notify(dir>0?'已到对话末尾':'已到对话开头');return
    }
    pending={dir,keys:new Set(frames.map(f=>f.turn.key)),time:Date.now()}
    following=false;closeMap()
    thread.scrollTo({top:Math.max(0,end+(dir>0?80:-thread.clientHeight-80)),behavior:'instant' as ScrollBehavior})
    notify(dir>0?'正在载入下一段…':'正在载入上一段…');schedule()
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
    if(signal.aborted)return
    if(location.pathname!==route){
      // A new chat receives its permanent URL when the first message is sent.
      if(!route.includes('/c/')&&location.pathname.includes('/c/'))route=location.pathname
      else {leave();return}
    }
    if(mode==='native'){
      if(layer.valid)return
      hideNative();notify('原组件已被网页更新，已返回书页')
    }
    const root=findRoot()
    const active=streaming()
    if(root!==thread){
      changes.disconnect();thread=root
      if(root)changes.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-checked','aria-pressed','aria-valuenow','data-state','data-is-streaming','src','hidden']})
    }
    const turns=root?readTurns(root):[]
    const justStarted=active&&!wasStreaming
    busy=active;wasStreaming=active
    if(!root||!turns.length){
      if(!readingStarted)paint()
      return
    }
    const anchor=panels[current]?.parts[0]
    merge(turns,root)
    const blocks=frames.flatMap(f=>f.turn.blocks)
    blockMap=new Map(blocks.map(b=>[b.key,b]))
    if(mode==='input'&&(justStarted||(!virtual&&turns.some(t=>!inputAt.has(t.key)&&t.blocks.some(b=>b.kind==='user'))))){
      hideNative();following=true
    }else if(mode!=='read')return
    panels=layout.build(blocks);contents.build(panels)
    const idx=(key:string,start=0)=>panels.findIndex(p=>p.parts.some(s=>s.key===key&&s.start===start))
    if(!readingStarted){
      following=busy
      const line=root.getBoundingClientRect().top+Math.min(160,root.clientHeight*.2)
      const firstHere=blocks.find(b=>b.source.getBoundingClientRect().bottom>=line)
      current=DEMO?0:firstHere?Math.max(0,idx(firstHere.key)):0
      readingStarted=true
    }
    if(following)current=panels.length-1
    else if(anchor){const found=idx(anchor.key,anchor.start);if(found!==-1)current=found}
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
    paint(true)
  }
  function schedule(){
    if(!dirty&&!signal.aborted)dirty=window.setTimeout(sample,120)
  }
  const changes=new MutationObserver(schedule)
  let inputAt=new Set<string>(),openedKey=''
  function write(){
    closeNote();closeMap();following=false;mode='input'
    inputAt=new Set(frames.map(f=>f.turn.key))
    stage.hidden=true;layer.writing(current+1);composer()?.focus()
  }
  function hideNative(){
    mode='read';layer.close();stage.hidden=false
    const f=document.activeElement
    if(f instanceof HTMLElement&&f!==host)f.blur()
    stage.focus({preventScroll:true})
  }
  function openBlock(b:Block){
    if(mode!=='read')return
    following=false;closeNote();closeMap()
    if(b.source.isConnected){
      if(!layer.open(b,current+1)){
        notify('此控件暂时无法在书页上展开');return
      }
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
      case 'close-map':closeMap();break
      case 'note':
        if(!panels.length)break
        following=false;note.hidden=false;noteKey=ref(current);noteText.value=memos.get(noteKey)||''
        noteTitle.textContent='第 '+(current+1)+' 页便条';noteText.focus();break
      case 'save':closeNote();break
      case 'ask':write();break
      case 'question-prev':layer.step(-1);break
      case 'question-next':layer.step(1);break
      case 'resume':{
        hideNative();sample();centerRail()
        if(openedKey){
          const entry=[...sheet.querySelectorAll<HTMLElement>('[data-open]')].find(t=>t.dataset.open===openedKey)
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
    const t=n.closest<HTMLElement>('[data-act],[data-jump],[data-open],[data-section]')
    if(!t||Date.now()<suppress)return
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
      const b=blockMap.get(t.dataset.open);if(b)openBlock(b)
    }
  })
  let gesture:{start:number;y:number;idx:number;rail:boolean;pid:number}|null=null
  stage.addEventListener('pointerdown',e=>{
    if(e.button!==0||!e.isPrimary||!note.hidden)return
    const t=e.target as Element
    if(!t.closest('.viewport,.track')||(!map.hidden&&!t.closest('.track')))return
    gesture={start:e.clientX,y:e.clientY,idx:current,rail:!!t.closest('.track'),pid:e.pointerId}
  })
  stage.addEventListener('pointermove',e=>{
    if(!gesture||gesture.pid!==e.pointerId||!gesture.rail)return
    const delta=e.clientX-gesture.start
    if(!slideLock&&Math.abs(delta)>5){slideLock=true;rail.setPointerCapture(e.pointerId);rail.classList.add('drag')}
    if(!slideLock)return
    const x=28*gesture.idx-delta/Math.max(.1,rail.getBoundingClientRect().width/393)
    rail.scrollLeft=x
    const target=Math.max(0,Math.min(panels.length-1,Math.round(x/28)))
    if(target!==current)go(target,false,false,true)
  })
  function finish(e:PointerEvent){
    const g=gesture;if(!g||g.pid!==e.pointerId)return
    gesture=null
    if(slideLock){
      slideLock=false;rail.classList.remove('drag');suppress=Date.now()+160;centerRail();return
    }
    if(e.type==='pointercancel')return
    const dx=e.clientX-g.start
    if(!g.rail&&Math.abs(dx)>56&&Math.abs(dx)>1.4*Math.abs(e.clientY-g.y)&&!document.getSelection()?.toString()){
      suppress=Date.now()+180;go(g.idx+(dx<0?1:-1))
    }
  }
  stage.addEventListener('pointerup',finish)
  stage.addEventListener('pointercancel',finish)
  let lastWheel=0
  stage.addEventListener('wheel',e=>{
    if(!note.hidden||e.ctrlKey||(!map.hidden&&!(e.target as Element).closest('.track')))return
    e.preventDefault()
    const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
    if(Math.abs(d)<2)return
    if((e.target as Element).closest('.track')){
      rail.scrollLeft+=Math.sign(d)*Math.max(28,Math.min(168,Math.abs(d)*.75))
      go(Math.round(rail.scrollLeft/28),false,true,true)
    }else if(Date.now()-lastWheel>330){lastWheel=Date.now();go(current+Math.sign(d))}
  },{passive:false})
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return
    if(mode!=='read'){
      if(mode==='native')layer.keyboard(e)
      return
    }
    if(e.key==='Tab'){
      const layer=!note.hidden?note:phone
      const controls=[...layer.querySelectorAll<HTMLElement>('textarea,input,button:not(:disabled),[tabindex="0"]')].filter(n=>
        !n.closest('[hidden],[inert]')&&(!rail.contains(n)||n.getAttribute('aria-current')==='true'))
      const it=controls.findIndex(n=>n===shadow.activeElement)
      if(controls.length&&(it===-1||(it===0&&e.shiftKey)||(it===controls.length-1&&!e.shiftKey))){
        e.preventDefault();controls[e.shiftKey?controls.length-1:0].focus()
      }
      e.stopPropagation();return
    }
    if(!note.hidden){if(e.key==='Escape')closeNote();e.stopPropagation();return}
    const k=e.key
    if(k==='Escape'){if(!map.hidden&&contents.filter.value){contents.filter.value='';refreshMap(true)}else if(!map.hidden)closeMap();else leave()}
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
    if(location.pathname!==route||!thread?.isConnected||pending||pendingTarget||mode==='input'||busy!==streaming())schedule()
    if(mode==='native'&&!layer.valid)schedule()
    streamTimer=window.setTimeout(watch,475)
  }
  stage.tabIndex=-1
  stage.setAttribute('role','dialog')
  stage.setAttribute('aria-label','页读')
  stage.setAttribute('aria-modal','true')
  size();sample();watch();stage.focus({preventScroll:true})
}
boot()
