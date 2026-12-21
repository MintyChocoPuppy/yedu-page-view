import {FloatingNote} from './floating'
import {renderArchive,shapeStamp} from './archive'
import css from './reader.css'
import {btn,el,makeBlock,stamp} from './render'
import {findRoot,readTurns,streaming,composer,type Block} from './source'
import {listen,request,restorePaper,navLink,matchesTurn,type Paper} from './fork'
import {Layout,mount} from './pages'
import {NativeLayer} from './layer'
import {Composer} from './compose'
import {LeafReader} from './leaf'
import {rememberView} from './place'
import {geometry} from './spread'
import {Transcript} from './transcript'
import {draftPath,type Note,type Destination} from './notes'

export function openRoom(data:{item:Note;preview?:Paper;show:string;target?:Destination;parentTab?:number},
  launch:(transfer:{host:HTMLElement;signal:AbortSignal;previous?:HTMLElement;dispose:()=>void})=>Promise<void>){
  const n=data.item,ref=n.branch!
  let path=location.pathname
  if(!ref||path===ref.origin||!ref.path||ref.path.split('/c/').pop()!==path.split('/c/').pop())return
  const host=el('div');host.id='folio-root';host.dataset.version=VERSION;host.dataset.view='branch'
  const shadow=host.attachShadow({mode:'open'}),stage=el('section','stage room')
  const phone=el('div','phone backdrop-book'),bar=el('div','bar'),heading=el('div','heading')
  const title=el('b','',ref.parentTitle||'原书页'),sub=el('small','','正文 · 第 '+(n.anchor.page+1)+' 页')
  heading.append(title,sub)
  bar.append(btn('branch-home','返回原书页','ic','resume'),heading,btn('room-exit','查看原生分支聊天','ic','exit'))
  const screen=el('div','viewport'),sheet=el('article','folio-page')
  screen.append(sheet)
  const rail=el('div','track'),peers=el('div','spread-layer backdrop-neighbors')
  const number=el('span','page-number')
  peers.inert=true
  phone.append(screen,number);phone.classList.add('reading-focus')
  const panel=el('aside','sheet margin branch-sheet')
  panel.dataset.type='chat';panel.dataset.noteId=n.id;panel.setAttribute('aria-label','独立分支便条')
  const head=el('div','sheet-top'),label=el('b','','独立分支')
  const expand=btn('expand-note','便条分页阅读','ic','open'),close=btn('branch-home','返回原书页','flat','')
  close.append('返回正文');head.append(label,expand,close)
  const quote=el('blockquote','note-quote',n.anchor.quote);quote.hidden=!n.anchor.quote
  const replies=el('div','note-reply'),status=el('small','note-state')
  const foot=el('div','note-actions')
  const read=btn('read-note','独立分页、目录和缩略图','flat','book'),ask=btn('continue-note','继续追问','note-continue','ask')
  read.append('分页阅读');ask.append('继续追问');foot.append(read,ask)
  panel.append(head,quote,replies,status,foot)
  stage.tabIndex=-1;stage.setAttribute('role','dialog');stage.setAttribute('aria-label','书页与独立分支')
  const notice=el('div','notice room-notice');notice.hidden=true
  const bench=el('div','measure')
  stage.append(phone,peers,bar,panel,notice)
  const floating=new FloatingNote(panel,head,()=>{void goHome()})
  shadow.append(el('style','',css),stage,bench);document.body.append(host)
  const life=new AbortController(),signal=life.signal
  let parentTab=data.parentTab
  const history=new Transcript(n,()=>{if(!signal.aborted)updateStatus()},()=>parentTab)
  const layer=new NativeLayer(shadow,stage,()=>resume())
  const writer=new Composer(layer,(_,text)=>{history.arm(text);schedule()},true)
  const live=new Map<string,Block>()
  const leaf:LeafReader=new LeafReader(stage,{
    blocks:history.blocks,show:openNative,
    reconnect:()=>tell('原组件尚未载入，可从右上角查看原生分支。'),
    ask:()=>write(false),exit:()=>{void goHome()},pending:()=>history.active,
    signal,flush:()=>history.flush(),view:()=>saveView()
  })
  function saveView(full=!!leaf.active){
    if(!signal.aborted&&location.pathname===path)rememberView({note:n.id,full})
  }
  let preview=data.preview,mode:'read'|'input'|'native'='read'
  let pageNo=preview?.number||n.anchor.page+1,toast=0,timer=0,poll=0
  let prior='',follow=true,lastRoot:HTMLElement|undefined,initial=data.show,readyUntil=Date.now()+18000
  let originContent=false,everReady=false,returning=false,backFocus:HTMLElement|undefined
  let returnUntil=0,transferring=false
  let promoting=false,retryAt=0,changedAt=0
  let target:Destination|undefined,locateUntil=0
  const draftMetadata=()=>({...n,branch:{...ref},exchanges:[]})
  function tell(text:string){
    notice.textContent=text;notice.hidden=false;clearTimeout(toast)
    toast=window.setTimeout(()=>notice.hidden=true,3400)
  }
  function size(){
    const {zoom,columns,step}=geometry()
    host.style.setProperty('--zoom',String(zoom))
    const total=preview?Math.min(10000,preview.total):1
    const shown=Math.min(total,columns)
    const first=preview?Math.max(0,Math.min(total-shown,pageNo-1-(preview.slot??Math.floor((shown-1)/2)))):0
    const shift=preview?(pageNo-1-first-(shown-1)/2)*step:0
    const room=innerWidth/2+Math.abs(shift)-196.5*zoom
    stage.style.setProperty('--focus-x',shift+'px')
    stage.style.setProperty('--note-room',room+'px')
    stage.dataset.side=shift>0?'left':'right'
    stage.dataset.columns=String(columns);stage.dataset.height=String(preview?.height??736)
    floating.resize(room)
    peers.replaceChildren()
    for(let i=first;i<first+shown&&preview;i++){
      if(i===pageNo-1)continue
      const mini=rail.children[i]?.firstElementChild
      if(!mini)continue
      const cell=el('article','spread-page'),body=mini.cloneNode(true) as HTMLElement
      cell.style.left='calc(50% + '+(shift+(i-pageNo+1)*step)+'px)'
      body.className='preview-page'
      const view=el('div','viewport');view.append(body)
      cell.append(view,el('span','page-number',String(i+1).padStart(2,'0')))
      cell.dataset.neighbor=String(i+1)
      peers.append(cell)
    }
  }
  function paper(){
    if(preview){
      pageNo=preview.number
      title.textContent=preview.name
      restorePaper(preview,sheet,rail);originContent=true
    }else if(!originContent&&history.origin){
      const turn=history.origin
      // A directly reopened branch can reconstruct a paper from the inherited
      // answer. Never put the inherited response into the branch note itself.
      const layout=new Layout(bench),pages=layout.build(turn.blocks)
      const pos=n.anchor.key.slice(n.anchor.key.lastIndexOf(':')+1)
      const candidates=pages.filter(p=>p.parts.some(f=>f.key.endsWith(':'+pos)&&f.start<=n.anchor.start))
      const match=candidates.find(p=>n.anchor.seed&&p.parts.some(f=>f.node.textContent?.includes(n.anchor.seed)))||
        pages.find(p=>n.anchor.seed&&p.parts.some(f=>f.node.textContent?.includes(n.anchor.seed)))||candidates.at(-1)
      if(match){mount(match,sheet);originContent=true}
      layout.clear()
    }
    if(!originContent){
      const message=el('div','empty')
      message.append(el('b','','第 '+pageNo+' 页'),el('p','',n.anchor.quote||n.anchor.seed||ref.chapter),el('small','','原书页暂未载入'))
      sheet.replaceChildren(message)
    }
    sheet.dataset.page=String(pageNo);sheet.setAttribute('aria-label','原书第 '+pageNo+' 页')
    number.textContent=String(pageNo).padStart(2,'0');size()
    sub.textContent='正文 · 第 '+pageNo+' 页'
  }
  function updateStatus(){
    label.textContent='第 '+pageNo+' 页 · 追问'
    status.hidden=!draftPath(path)&&!history.savingFailed&&!history.active&&!history.waiting
    status.textContent=draftPath(path)?'首次发送后保存便条。发送前请勿刷新或关闭此页。':
      history.savingFailed?'本机保存失败，可在原生分支中继续查看。':
      history.active?'分支回复生成中，正文页码不变。':
      history.waiting?'等待分支确认新问题…':'独立聊天 · 正文消息保持不变'
    panel.classList.toggle('generating',history.active)
    ask.textContent=history.active?'查看输入框':'继续追问'
  }
  function render(){
    updateStatus()
    const sets=n.exchanges.map(e=>history.blocks(e))
    const signature=JSON.stringify(n.exchanges.map((e,i)=>[e.question,e.answer,shapeStamp(e),sets[i].map(b=>[stamp(b),b.source.isConnected])]))+history.active
    if(prior===signature)return
    prior=signature
    const top=replies.scrollTop,frag=document.createDocumentFragment()
    live.clear()
    if(!n.exchanges.length){
      const empty=el('div','room-empty')
      empty.append(el('b','','从这里展开追问'),el('p','','分支已继承原回答及之前的对话。这里只显示之后的新问答。'))
      frag.append(empty)
    }
    for(const [i,pair] of n.exchanges.entries()){
      const q=el('p','note-question',pair.question),a=el('div','note-answer')
      const parts=sets[i]
      if(parts.length&&parts.every(b=>b.source.isConnected)){
        for(const b of parts){live.set(b.key,b);a.append(makeBlock(b))}
      }else{
        const structured=renderArchive(a,n,i,history.active?'正在生成回复…':'原回复尚未载入。')
        if(!structured&&pair.answer)a.append(el('small','fallback-hint','本机文字副本 · 互动需载入原件'))
      }
      frag.append(q,a)
    }
    replies.replaceChildren(frag);replies.scrollTop=follow?replies.scrollHeight:top
    if(leaf.active)leaf.refresh()
  }
  function resume(){
    if(mode==='read')return
    writer.close();layer.close();mode='read'
    if(backFocus?.isConnected)backFocus.focus({preventScroll:true})
    else stage.focus({preventScroll:true})
    backFocus=undefined;schedule()
  }
  function write(first:boolean){
    if(mode!=='read'||path!==location.pathname||signal.aborted)return
    const anchor={...n.anchor,quote:first?n.anchor.quote:''}
    const excerpt=[...sheet.querySelectorAll<HTMLElement>('.piece:not(.crop)>.body')].map(t=>t.innerText.trim()).join('\n')
    backFocus=shadow.activeElement as HTMLElement||undefined
    if(!writer.open({mode:'margin',anchor,parent:n.id},pageNo,excerpt,history.active)){
      tell('分支输入框尚未载入，请稍后重试。');return
    }
    mode='input'
    ;(shadow.querySelector('.resume') as HTMLElement).setAttribute('aria-label','返回分支便条')
  }
  function openNative(block:Block,index:number){
    if(mode!=='read'||!block.source.isConnected)return
    backFocus=shadow.activeElement as HTMLElement||undefined
    if(layer.open(block,index)){mode='native';return}
    tell('该原件暂时无法展开，可在分支聊天中查看。')
  }
  function locateWidget(){
    if(!target)return
    if(!leaf.active||mode!=='read'){target=undefined;return}
    if(leaf.openWidget(target)){target=undefined;return}
    if(Date.now()>=locateUntil){
      target=undefined;tell('该互动原件暂未载入，请先阅读便条文字。')
    }
  }
  function activate(show:string,next?:Paper,at?:Destination){
    if(mode!=='read')resume()
    if(next){preview=next;floating.reset();paper()}
    target=undefined
    if(show==='full'){
      if(!leaf.active)leaf.open(n,pageNo)
      if(at){target=at;locateUntil=Date.now()+5000;locateWidget()}
      return
    }
    if(leaf.active)leaf.close()
    if(show==='ask')write(n.exchanges.length===0)
    else close.focus({preventScroll:true})
  }
  async function goHome(main=false){
    if(returning||promoting||path!==location.pathname)return
    returning=true
    if(mode!=='read')resume()
    if(leaf.active)leaf.close()
    history.flush()
    const editor=composer()
    const unsent=draftPath(path)&&!!(editor instanceof HTMLTextAreaElement?editor.value:editor?.textContent)?.trim()
    const link=!unsent&&!history.active&&!history.waiting&&history.origin?navLink(ref.origin,history.origin):undefined
    const r=await request('return',{id:n.id,main,here:!!link,parentTab,temp:draftPath(path)?draftMetadata():undefined})
    returning=false
    if(signal.aborted||location.pathname!==path)return
    if(r.here&&link?.isConnected&&link.pathname===ref.origin&&link.origin===location.origin){
      returnUntil=Date.now()+11500
      link.click()
      window.setTimeout(()=>{if(!signal.aborted&&location.pathname===path&&!transferring&&Date.now()>=returnUntil)tell('未能返回原页，请在历史记录中打开正文。')},11700)
      return
    }
    if(!r.ok)tell('原书页暂时无法打开。分支内容仍可在本页使用。')
    else if(r.waiting)tell('原书页已打开，请在对应标签页点一次页读。')
  }
  function leave(){
    if(signal.aborted)return
    if(!transferring&&location.pathname===path)rememberView()
    life.abort();observer.disconnect();history.dispose()
    writer.close();layer.close();leaf.close()
    for(const id of [timer,poll,toast])clearTimeout(id)
    host.remove()
  }
  async function promote(next:string){
    if(promoting||Date.now()<retryAt)return
    if(!changedAt)changedAt=Date.now()
    const root=findRoot()
    const mounted=root?readTurns(root):[]
    const match=mounted.some(t=>matchesTurn(t,ref.proof,ref.root))
    const submitting=history.waiting||n.exchanges.length>0
    if(!match&&!(submitting&&root&&root===lastRoot)){
      if(Date.now()-changedAt>12000)leave()
      return
    }
    promoting=true
    const result=await request('promote',{item:draftMetadata(),parentTab})
    promoting=false
    if(signal.aborted||location.pathname!==next)return
    if(!result?.ok){
      retryAt=Date.now()+550
      if(Date.now()-changedAt>12000){tell('暂时未保存关联，请在原书页关联已有分支。');retryAt=Date.now()+4500}
      return
    }
    path=ref.path=next;ref.updated=result.updated
    saveView();history.flush();updateStatus();schedule()
  }
  function sample(){
    timer=0
    if(signal.aborted||transferring)return
    if(path!==location.pathname){
      if(returnUntil>Date.now()&&location.pathname===ref.origin){
        transferring=true
        void launch({host,previous:lastRoot,dispose:leave,signal});return
      }
      if(draftPath(path)&&!draftPath(location.pathname)&&location.pathname!==ref.origin&&
         /^\/(?:g\/[^/?#]+\/)?c\/[a-z0-9_-]+\/?$/i.test(location.pathname)){
        void promote(location.pathname);return
      }
      leave();return
    }
    if(mode==='native'){if(layer.valid)return;resume()}
    if(mode==='input'&&!writer.valid)resume()
    const root=findRoot()
    if(root&&lastRoot!==root){
      lastRoot=root;observer.disconnect()
      observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-checked','aria-pressed','aria-valuenow','data-state','data-is-streaming','data-talvt-turn-state','data-d-component','viewBox','width','height','src','hidden']})
    }
    const sending=streaming()
    const changes=history.read(root?readTurns(root):[],sending)
    if(!originContent&&history.origin)paper()
    if(mode==='input'){
      if(changes.submitted){resume();follow=true}
      else writer.busy(sending)
    }
    render()
    const editor=composer()
    if(editor)everReady=true
    if(initial&&(initial==='full'&&n.exchanges.length||editor&&root&&(history.origin||n.exchanges.length)||Date.now()>readyUntil)){
      const action=initial;initial=''
      activate(action,undefined,data.target)
    }
    if(target)locateWidget()
  }
  function schedule(){
    if(!timer&&!signal.aborted)timer=window.setTimeout(sample,140)
  }
  const observer=new MutationObserver(schedule)
  function tick(){
    if(signal.aborted)return
    if(path!==location.pathname||initial||target||!lastRoot?.isConnected||history.active||history.waiting||!everReady||mode!=='read'&&!layer.valid||history.active!==streaming())schedule()
    poll=window.setTimeout(tick,560)
  }
  const back=()=>{void goHome()}
  shadow.addEventListener('click',e=>{
    if(!(e.target instanceof Element))return
    const el=e.target.closest<HTMLElement>('[data-act],[data-open]')
    if(!el)return
    switch(el.dataset.act){
      case 'room-exit':leave();break
      case 'branch-home':back();break
      case 'ask-main':void goHome(true);break
      case 'continue-note':case 'branch-ask':write(n.exchanges.length===0);break
      case 'ask-margin':writer.change('margin');break
      case 'insert-quote':writer.insertQuote();break
      case 'expand-note':case 'read-note':leaf.open(n,pageNo);break
      case 'resume':resume();break
      case 'question-prev':layer.step(-1);break
      case 'question-next':layer.step(1);break
    }
    const key=el.dataset.open
    if(!key||mode!=='read'||window.getSelection()?.toString())return
    if(replies.contains(el)){
      const b=live.get(key);if(b)openNative(b,pageNo)
      return
    }
    if(sheet.contains(el)){
      const origin=history.origin,blocks=origin?.blocks
      const actual=blocks?.find(b=>b.key===key)||
        (origin&&(key.startsWith(ref.source+':')||key.startsWith(origin.key+':'))?blocks?.find(b=>b.key.endsWith(key.slice(key.lastIndexOf(':')))):undefined)
      const text=el.querySelector('.body')?.textContent?.replace(/\s/g,'').slice(0,10)
      if(actual?.source.isConnected&&actual.target&&(!text||actual.source.textContent?.replace(/\s/g,'').includes(text)))openNative(actual,pageNo)
      else tell('该原件在正文中。点「返回正文」可在原书页操作。')
    }
  })
  window.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return
    if(mode!=='read'){layer.keyboard(e);return}
    if(leaf.active){leaf.keyboard(e);return}
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();back()}
    if(e.key==='Tab'){
      const items=[...stage.querySelectorAll<HTMLElement>('button:not(:disabled),[tabindex="0"]')].filter(n=>n.getClientRects().length&&!n.closest('[inert],[hidden]'))
      const i=items.findIndex(el=>el===shadow.activeElement)
      if(items.length){e.preventDefault();e.stopPropagation();items[(i+items.length+(e.shiftKey?-1:1))%items.length].focus()}
    }
    if(e.key==='Enter'&&shadow.activeElement?.hasAttribute('data-open')){e.preventDefault();(shadow.activeElement as HTMLElement).click()}
  },{capture:true,signal})
  listen(signal,m=>{
    if(m.op!=='activate'||m.id!==n.id||location.pathname!==path)return {ok:false}
    if(Number.isSafeInteger(m.parentTab))parentTab=m.parentTab
    if(initial){initial=m.show;data.target=m.target;if(m.preview){preview=m.preview;paper()};schedule();return {ok:true}}
    activate(m.show,m.preview,m.target);return {ok:true}
  })
  replies.addEventListener('scroll',()=>{follow=replies.scrollHeight-replies.scrollTop-replies.clientHeight<45})
  stage.addEventListener('wheel',e=>{if(!e.ctrlKey&&!panel.contains(e.target as Node))e.preventDefault()},{passive:false})
  window.addEventListener('resize',size,{signal})
  window.addEventListener('pagehide',()=>history.flush(),{signal})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)history.flush();else schedule()},{signal})
  host.addEventListener('folio-close',leave,{once:true})
  saveView(data.show==='full');size();paper();sample();tick()
}
