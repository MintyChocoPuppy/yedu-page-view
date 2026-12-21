import {btn,el} from './render'
import {readTurns,findRoot,sourceLink,type Turn} from './source'
import type {Note,Proof} from './notes'

export const channel='folio-branch-1'
export const supported=()=>!DEMO&&typeof chrome!=='undefined'&&!!chrome.runtime?.id
export const request=async(op:string,params:Record<string,unknown>={})=>{
  try{
    if(!supported())throw Error()
    return await chrome.runtime.sendMessage({scope:channel,path:location.pathname,op,...params})
  }catch{return {ok:false} as {ok:boolean;[key:string]:any}}
}
export function listen(signal:AbortSignal,handler:(m:any)=>any){
  if(!supported()||!chrome.runtime.onMessage)return
  const handle:RuntimeReceiver=(m,sender,send)=>{
    if(signal.aborted||m?.scope!==channel||sender.id!==chrome.runtime.id||m.path!==location.pathname)return
    if(m.op==='ping'){send({ok:true});return}
    Promise.resolve(handler(m)).then(send,()=>send({ok:false}))
    return true
  }
  chrome.runtime.onMessage.addListener(handle)
  signal.addEventListener('abort',()=>{try{chrome.runtime.onMessage?.removeListener(handle)}catch{}})
}

export const clean=(s:string)=>s.replace(/[\s\u200B-\u200D\uFEFF]+/gu,'').trim()
// Compact checksums of visible text help identify a copied answer even if
// the website has assigned entirely different message IDs to the new chat.
export function cue(value:string){
  if(!value)return ''
  let hash=2166136261
  for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619)
  return value.length.toString(36)+'-'+(hash>>>0).toString(36)
}
export function proof(t:Turn):Proof{
  const fields=t.reply.filter(b=>['title','text','list','quote','math'].includes(b.kind)).map(b=>clean(b.source.textContent||'')).filter(Boolean)
  const content=fields.join('')||clean(t.reply.map(b=>b.source.textContent||b.label||'').join(''))
  return {prompt:cue(clean(t.prompt||'')),head:cue(content.slice(0,70)),text:cue(content.slice(0,250)),end:cue(content.slice(-90))}
}
export function matchesTurn(t:Turn,p:Proof,key?:string){
  if(!t.reply.length)return false
  const q=proof(t)
  if(p.prompt&&q.prompt&&p.prompt!==q.prompt)return false
  const prompt=!!p.prompt&&p.prompt===q.prompt
  const same=!!key&&!key.startsWith('mounted:')&&key===t.key
  const head=!!p.head&&p.head===q.head
  const text=!!p.text&&p.text===q.text
  const end=!!p.end&&p.end===q.end
  return (prompt||same)?(head||text||end):(head&&text&&end)
}
export async function checkCandidate(info:any,signal:AbortSignal){
  const path=location.pathname,until=Date.now()+19000,started=Date.now()
  do{
    if(signal.aborted||location.pathname!==path)return
    const root=findRoot()
    if(root){
      const turns=readTurns(root)
      const marked=turns.filter(t=>sourceLink(t.node))
      const found=(marked.length?marked:turns).filter(t=>matchesTurn(t,info.proof,info.source))
      const origin=found.length===1?sourceLink(found[0].node)?.pathname.split('/c/').pop()?.replace(/\/$/,''):undefined
      // The original thread stays mounted briefly after pushState. Never put
      // its editor in the branch overlay, even if all of its text matches.
      const verified=origin?origin===info.origin:
        !info.same&&!info.manual&&!marked.length&&Date.now()-started>300
      if(found.length===1&&verified&&(info.manual||turns.at(-1)===found[0])){
        const answer=await request('accept',{id:info.id,root:found[0].key,origin})
        if(answer.ok&&answer.view==='room')return answer
        break
      }
      if(info.manual&&turns.length&&Date.now()-started>2300)break
    }
    await new Promise(resolve=>setTimeout(resolve,240))
  }while(Date.now()<until)
}

// Native SPA links preserve per-chat drafts and do not need site permissions.
// Never follow links in generated content or assemble hidden application routes.
export function navLink(path:string,origin?:Turn){
  const links=origin?[sourceLink(origin.node)]:[...document.querySelectorAll<HTMLAnchorElement>(
    'nav a[href*="/c/"],aside a[href*="/c/"],[data-testid*=history] a[href*="/c/"],a[data-discover][href*="/c/"]'
  )].filter(a=>!a.closest('.thread-scroll-container,[data-virtualized-turn],.markdown,[data-message-author-role],#folio-root'))
  return links.find((a):a is HTMLAnchorElement=>!!a&&a.origin===location.origin&&a.pathname===path&&
    !a.hash&&!a.search&&!a.download&&(!a.target||a.target==='_self')&&!a.closest('[inert]')&&a.isConnected)
}

// The background is serialized only from the reader's passive book page,
// sent directly between extension contexts and never written to IndexedDB.
export type Paper={number:number;total:number;chapter:string;name:string;nodes:Part[];near:[number,Part[]][]}
type Part=string|[string,[string,string][],Part[]]
const tags=new Set('div span b i em strong cite sub sup mark small u del s kbd br hr blockquote pre code ol ul li dl dt dd p table thead tbody tfoot tr th td caption figure figcaption h1 h2 h3 h4 h5 h6 img svg g path rect circle ellipse text tspan polyline polygon line'.split(' '))
const svgTags=new Set('svg g path rect circle ellipse text tspan polyline polygon line'.split(' '))
const attrs=/^(class|alt|dir|rowspan|colspan|start|data-(k|level|diagram|edge|align|justify|fill|weight|sized|tone|connector|open)|d|x|y|dx|dy|cx|cy|r|rx|ry|viewBox|width|height|points|transform|stroke-width|fill|stroke|opacity|font-size|text-anchor|x1|y1|x2|y2)$/
const inline=/^(height|width|aspect-ratio|background-color|color|--columns)$/
function encode(n:Node,mini:boolean):Part{
  if(n.nodeType===3)return n.textContent||''
  if(!(n instanceof Element)||!tags.has(n.localName))return ''
  const a:[string,string][]=[]
  for(const attr of n.attributes)if(attrs.test(attr.name))a.push([attr.name,attr.value])
  if(n instanceof HTMLElement)for(const k of n.style)if(inline.test(k))a.push(['~'+k,n.style.getPropertyValue(k)])
  if(!mini&&n instanceof HTMLImageElement&&n.src.length<350000&&n.src.startsWith('data:image/'))a.push(['src',n.src])
  return [n.localName,a,[...n.childNodes].map(c=>encode(c,mini))]
}
function decode(part:Part):Node{
  if(typeof part==='string')return document.createTextNode(part)
  const [name,properties,children]=part
  if(!tags.has(name))return document.createTextNode('')
  const n=svgTags.has(name)?document.createElementNS('http://www.w3.org/2000/svg',name):document.createElement(name)
  for(const [k,v] of properties){
    if(k==='src'&&name==='img'&&/^data:image\/(png|jpeg|webp|avif|gif|svg\+xml)[;,]/i.test(v)){n.setAttribute(k,v);continue}
    if(/[<>\\]|url\s*\(|var\s*\(/i.test(v))continue
    if(k.startsWith('~')&&inline.test(k.slice(1)))n.style.setProperty(k.slice(1),v)
    else if(attrs.test(k))n.setAttribute(k,v)
  }
  for(const child of children)n.append(decode(child))
  return n
}
export function paper(sheet:HTMLElement,rail:HTMLElement,name:string,chapter:string):Paper{
  const number=Number(sheet.dataset.page)||1
  const nodes=[...sheet.children].map(n=>encode(n,false))
  const near:Paper['near']=[]
  for(let i=Math.max(0,number-9);i<Math.min(number+8,rail.childElementCount);i++){
    const mini=rail.children[i].querySelector('.mini-page')
    if(mini&&i!==number-1)near.push([i,[...mini.children].map(n=>encode(n,true))])
  }
  const view={number,total:rail.childElementCount,chapter,name,nodes,near}
  if(JSON.stringify(view).length>1350000)view.near=[]
  if(JSON.stringify(view).length>1350000)view.nodes=[...sheet.children].map(n=>encode(n,true))
  return view
}
export function restorePaper(p:Paper,sheet:HTMLElement,rail:HTMLElement){
  sheet.replaceChildren(...p.nodes.map(decode));sheet.dataset.page=String(p.number)
  rail.replaceChildren()
  const near=new Map(p.near)
  for(let i=0;i<Math.min(p.total,10000);i++){
    const t=el('div','thumb')
    const active=i===p.number-1
    t.setAttribute('aria-current',String(active))
    const items=active?p.nodes:near.get(i)
    if(items){
      const mini=el('div','mini-page');mini.inert=true
      mini.append(...items.map(decode));t.append(mini)
    }
    rail.append(t)
  }
  rail.scrollLeft=(p.number-1)*28
}

const enabled=(b:HTMLElement)=>!b.matches(':disabled,[aria-disabled=true],[data-disabled],[hidden]')&&!!b.getClientRects().length
export function menuFor(t:Turn){
  const buttons=[...t.node.querySelectorAll<HTMLElement>('button[aria-haspopup=menu],[role=button][aria-haspopup=menu],[data-testid=more-action-button]')]
  const candidates=buttons.filter(b=>enabled(b)&&!b.closest('[data-d-component=card],[data-user-message-bubble],[data-message-author-role=user],form')&&
    (/^(更多操作|更多选项|更多動作|更多操作選項|More actions|More options|More)$/i.test(b.getAttribute('aria-label')?.trim()||'')||b.dataset.testid==='more-action-button'))
  const tool=candidates.filter(b=>b.closest('[data-markdown-copy],[data-message-actions],[data-turn-actions],[data-testid*=message-actions]'))
  return tool.length===1?tool[0]:candidates.length===1?candidates[0]:undefined
}
const label=(e:HTMLElement)=>clean(e.innerText||e.textContent||e.getAttribute('aria-label')||'')
const nativeItem=/^(在新聊天中创建分支|在新对话中创建分支|在新聊天中建立分支|在新對話中建立分支|在新聊天中建立分支對話|Branchinnewchat|Branchinanewchat)$/i
const subMenu=/^(打开新分支|開啟新分支|Opennewbranch)$/i
async function nextMenu(button:HTMLElement,signal:AbortSignal){
  const end=Date.now()+2100
  while(Date.now()<end&&!signal.aborted){
    const menus=[...document.querySelectorAll<HTMLElement>('[role=menu]')].filter(m=>m.getClientRects().length&&m.getAttribute('data-state')!=='closed')
    const related=menus.filter(m=>(!!button.id&&m.getAttribute('aria-labelledby')===button.id)||
      (!!m.id&&button.getAttribute('aria-controls')===m.id))
    if(related.length===1)return related[0]
    if(menus.length===1&&!button.id&&button.getAttribute('aria-expanded')==='true')return menus[0]
    await new Promise(r=>setTimeout(r,45))
  }
}
async function chooseItem(trigger:HTMLElement,signal:AbortSignal){
  if(trigger.getAttribute('aria-expanded')!=='true'){
    // Radix opens on pointerdown. Other releases open on click.
    const mouse={bubbles:true,cancelable:true,composed:true,button:0,pointerId:1,pointerType:'mouse',isPrimary:true}
    trigger.dispatchEvent(new PointerEvent('pointerdown',{...mouse,buttons:1}))
    trigger.dispatchEvent(new PointerEvent('pointerup',{...mouse,buttons:0}))
    await new Promise(r=>setTimeout(r,50))
    if(trigger.isConnected&&!signal.aborted&&trigger.getAttribute('aria-expanded')!=='true'&&!document.querySelector('[role=menu][data-state=open]'))trigger.click()
  }
  let menu=await nextMenu(trigger,signal)
  for(let step=0;menu&&step<2;step++){
    const nodes=[...menu.querySelectorAll<HTMLElement>('[role=menuitem],button')].filter(el=>enabled(el)&&el.closest('[role=menu]')===menu)
    const matches=nodes.filter(n=>nativeItem.test(label(n)))
    if(matches.length===1)return matches[0]
    const opener=nodes.filter(n=>subMenu.test(label(n))&&n.getAttribute('aria-haspopup')==='menu')
    if(step||opener.length!==1)break
    opener[0].click();menu=await nextMenu(opener[0],signal)
  }
  return undefined
}

type Proposal={item:Note;turn:Turn;preview:Paper}
export class ForkGate{
  private wrap=el('section','fork-shade')
  private panel=el('div','fork-panel')
  private title=el('b')
  private detail=el('p')
  private text=el('div','fork-quote')
  private action=btn('create-branch','创建独立分支','fork-confirm','')
  private attach=btn('attach-branch','关联已有分支','flat','')
  private main=btn('fork-main','改为继续正文','flat','')
  private cancel=btn('cancel-branch','取消并回到当前页','flat','')
  private settings=btn('fork-options','分支衔接设置','flat','')
  private mode=el('small')
  private item?:Proposal
  private controller?:AbortController
  private waiting=0
  private timer=0
  private previous?:HTMLElement
  constructor(private stage:HTMLElement,private resume:()=>void,private done:(text:string)=>void){
    this.panel.setAttribute('role','dialog');this.panel.setAttribute('aria-modal','true')
    this.panel.setAttribute('aria-label','创建独立分支')
    const top=el('div','fork-top'),bottom=el('div','fork-footer')
    const mark=el('span','','页边追问')
    this.settings.append('衔接设置')
    this.attach.append('关联已有分支')
    this.main.append('继续正文');this.cancel.append('返回书页')
    top.append(mark,this.settings)
    bottom.append(this.cancel,this.attach,this.main)
    this.panel.append(top,this.title,this.text,this.detail,this.mode,this.action,bottom)
    this.wrap.append(this.panel)
    this.wrap.addEventListener('click',e=>{
      if(e.target===this.wrap&&!this.waiting)this.close()
    })
    this.action.onclick=e=>{if(e.isTrusted)void this.create().catch(()=>this.error('未能打开这条回答的分支。请稍后重试。'))}
    this.attach.onclick=e=>{if(e.isTrusted)void this.create(true).catch(()=>this.error('没有接入分支，原对话未改动。'))}
    this.main.onclick=()=>{this.close();this.resume()}
    this.cancel.onclick=()=>this.close()
    this.settings.onclick=e=>{if(e.isTrusted)void request('settings')}
  }
  get visible(){return !!this.item}
  get pending(){return this.item?.item.id}
  get inFlight(){return !!this.waiting}
  async status(){
    const access=await request('permission')
    if(!this.item||this.waiting)return
    this.mode.textContent=access.auto?'已开启自动衔接，分支加载后将恢复原页。':'当前标签页会自动衔接。若另开标签页，请在新页点页读或按 Alt + Shift + B。'
  }
  open(p:Proposal){
    if(this.item)return
    this.item=p
    this.previous=(this.stage.getRootNode() as ShadowRoot).activeElement as HTMLElement||undefined
    this.stage.inert=true
    this.stage.after(this.wrap)
    this.title.textContent='在第 '+p.preview.number+' 页旁提问'
    this.text.hidden=!p.item.anchor.quote
    this.text.textContent=p.item.anchor.quote
    this.detail.textContent='从本页所属的完整回答创建新聊天。首次发送后保存便条，正文和草稿保持不变。'
    this.mode.textContent=''
    this.action.textContent='创建独立分支';this.action.disabled=false;this.main.hidden=false
    this.attach.hidden=false
    this.cancel.textContent='返回书页'
    this.settings.disabled=false
    this.action.focus({preventScroll:true});void this.status()
  }
  keyboard(e:KeyboardEvent){
    if(e.key==='Escape'){this.close();e.preventDefault();e.stopPropagation()}
    else if(e.key==='Tab'){
      const items=[...this.panel.querySelectorAll<HTMLButtonElement>('button:not(:disabled):not([hidden])')]
      const current=items.findIndex(n=>n===(this.panel.getRootNode() as ShadowRoot).activeElement)
      items[(current+items.length+(e.shiftKey?-1:1))%items.length]?.focus({preventScroll:true})
      e.preventDefault();e.stopPropagation()
    }
  }
  private async create(manual=false){
    const p=this.item
    if(!p||this.action.disabled||this.waiting)return
    const trigger=menuFor(p.turn)
    if(!p.turn.node.isConnected||(!trigger&&!manual)){this.detail.textContent='网页尚未提供这条回答的分支入口。请等回答完成，或重新载入原回答。';return}
    this.action.disabled=true;this.main.hidden=true;this.attach.hidden=true
    this.controller=new AbortController()
    const signal=this.controller.signal,id=p.item.id,origin=location.pathname
    const abandon=()=>signal.aborted||!this.item||location.pathname!==origin
    const ready=await request('prepare',{item:p.item,preview:p.preview,manual})
    if(abandon()){if(ready.ok)void request('cancel',{id});return}
    if(!ready.ok){this.error(ready.reason==='pending'?'还有一张便条尚未接入。请先完成或取消上一次连接。':'未能建立本地关联，已保留正文。');return}
    if(manual){this.waitForBranch(p,true);return}
    if(!trigger){this.error('此回答没有分支入口。');return}
    const item=await chooseItem(trigger,signal)
    if(abandon())return
    if(!item){this.dismiss(trigger);this.error('这条回答的菜单中没有可用的「在新聊天中创建分支」。');return}
    const armed=await request('armed',{id})
    if(abandon())return
    if(!armed.ok||armed.expired||!item.isConnected||!trigger.isConnected||!enabled(item)||!nativeItem.test(label(item))||!p.turn.node.contains(trigger)){
      this.dismiss(trigger);this.error('网页更新了菜单，请再次确认来源。');return
    }
    this.waitForBranch(p,false)
    // Selecting the exact native menu command is the only creation action.
    // Nothing in this extension clicks a send or submit button.
    item.click()
  }
  private waitForBranch(p:Proposal,manual:boolean){
    const origin=location.pathname,id=p.item.id
    const abandon=()=>this.item!==p||!this.waiting||location.pathname!==origin
    this.waiting=Date.now()
    this.detail.textContent=manual?'在同一窗口的另一个标签页打开已有分支，然后点页读或按 Alt + Shift + B。只接入从这条回答分出的聊天。':
      '正在核对分支来源。核对完成后，原生输入框会在当前书页上方打开。'
    if(manual)this.mode.textContent='这一步不会创建聊天。若分支已开启页读，请先关闭再打开。'
    this.title.textContent='正在等待分支接入'
    this.action.textContent=manual?'等待已有分支…':'等待新分支…'
    this.settings.disabled=true
    this.cancel.textContent='取消连接'
    const watch=async()=>{
      if(abandon())return
      const state=await request('wait',{id})
      if(abandon())return
      if(state.expired||Date.now()-this.waiting>145000){
        this.close(false);this.done('分支连接已结束，未向正文发送问题');return
      }
      this.timer=window.setTimeout(watch,1800)
    }
    this.timer=window.setTimeout(watch,1600)
  }
  private dismiss(trigger:HTMLElement){
    if(trigger.getAttribute('aria-expanded')==='true'){
      const target=document.activeElement||trigger
      target.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))
    }
  }
  private error(msg:string){
    if(this.item)void request('cancel',{id:this.item.item.id})
    this.detail.textContent=msg;this.main.hidden=false;this.attach.hidden=false;this.action.disabled=false;this.action.textContent='重新检查'
  }
  close(cancel=true){
    const p=this.item
    if(!p)return
    this.controller?.abort();this.controller=undefined
    if(cancel)void request('cancel',{id:p.item.id})
    this.item=undefined;this.waiting=0;clearTimeout(this.timer)
    this.wrap.remove();this.stage.inert=false;this.text.replaceChildren()
    this.previous?.focus({preventScroll:true});this.previous=undefined
  }
}
