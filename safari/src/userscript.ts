// Injected only by the iPhone Userscripts build. This is a local transport
// for the reader's own requests. It does not expose anything on window.
import type {Note} from './notes'
declare const GM:{
  getValue:(key:string,def?:any)=>Promise<any>
  setValue:(key:string,value:any)=>Promise<void>
  deleteValue:(key:string)=>Promise<void>
  listValues:()=>Promise<string[]>
  getTab?:()=>Promise<any>
  saveTab?:(values:any)=>Promise<void>
}
const ns='folio.ios.v1.'
const session='folio_iphone_safari'
const bookOf=(path:string)=>/^\/(?:g\/[^/?#]+\/)?c\/((?:local-chatgpt(?:%3a|:))?[a-z0-9_-]{1,180})\/?$/i.exec(path)?.[1]||''
const draft=(book:string)=>/^local-chatgpt(?:%3a|:)/i.test(book)
const ok={ok:true},no={ok:false}
const read=(k:string)=>GM.getValue(ns+k,null)
const put=async(k:string,v:any)=>{
  if(v===undefined||v===null)return GM.deleteValue(ns+k)
  await GM.setValue(ns+k,JSON.parse(JSON.stringify(v)))
}
async function tab(){
  try{return await GM.getTab?.()||{}}catch{return {}}
}
const listeners=new Set<RuntimeReceiver>()
const emit=(op:string,args:object)=>{for(const receive of listeners)receive({scope:'folio-branch-1',path:location.pathname,op,...args},{id:session},()=>{})}
let pendingPaper:any,transient:Note|undefined
const noteKey=(book:string,id:string)=>'n.'+book+'.'+id
const live=(r:any)=>r&&r.until>Date.now()?r:undefined
async function byBranch(book:string):Promise<Note|undefined>{
  if(draft(book))return transient&&bookOf(transient.branch!.path)===book?transient:undefined
  const link=await read('b.'+book)
  if(!link)return
  const n=await read(noteKey(link.book,link.id))
  if(n?.branch&&bookOf(n.branch.path)===book&&bookOf(n.branch.origin)===link.book)return n
}
async function saveBranch(n:Note,book:string){
  const parent=bookOf(n.branch!.origin)
  if(!parent||parent===book||draft(parent)||bookOf(n.branch!.path)!==book)throw Error('route')
  if(draft(book)){transient=n;return}
  const old=await read('b.'+book)
  if(old&&(old.id!==n.id||old.book!==parent))throw Error('already linked')
  await put(noteKey(parent,n.id),n)
  await put('b.'+book,{book:parent,id:n.id})
}
async function move(m:any,n:Note,path:string){
  if(!bookOf(path)||path===location.pathname)return no
  if(!m.here){
    const input=document.querySelector<HTMLElement>('form [contenteditable=true],form textarea,#prompt-textarea')
    if((input instanceof HTMLTextAreaElement?input.value:input?.textContent)?.trim()||
      document.querySelector('[data-testid=stop-button],[data-is-streaming=true],[data-talvt-turn-state=in_progress]'))return no
  }
  await put('travel',{path,id:n.id,main:!!m.main,show:m.show,target:m.target,until:Date.now()+40000})
  pendingPaper=m.preview
  if(m.here)return {ok:true,here:true}
  // Safari doesn't offer a userscript an API for focusing another tab.
  // Follow only the exact previously verified chat path in this tab.
  location.assign(location.origin+path)
  return ok
}
async function process(m:any){
  const path=location.pathname,book=bookOf(path)
  if(!book||location.origin!=='https://chatgpt.com'||top!==window)return no
  const id=m.id||''
  if(id&&!/^[a-zA-Z0-9-]{8,90}$/.test(id))return no
  if(m.scope==='folio-note-1'){
    if(m.book!==book||draft(book))return no
    if(m.op==='list'){
      const prefix=ns+noteKey(book,'')
      const keys=(await GM.listValues()).filter(k=>k.startsWith(prefix))
      const items=(await Promise.all(keys.map(k=>GM.getValue(k)))).filter(n=>n&&(!n.branch||n.branch.origin===path))
      return {ok:true,items}
    }
    if(!id)return no
    const key=noteKey(book,id),old=await read(key)
    if(m.op==='save'&&m.item?.id===id&&!old?.branch&&!m.item.branch){
      await put(key,m.item);return ok
    }
    if(m.op==='remove'){
      await put(key,null)
      if(old?.branch)await put('b.'+bookOf(old.branch.path),null)
      await put('p.'+id,null)
      return ok
    }
    return no
  }
  if(m.scope!=='folio-branch-1'||m.path!==path)return no
  switch(m.op){
    case 'mobileEntry':{
      const data=m.reload?(await tab())[session]:null
      const dest=live(await read('travel'))
      return {ok:true,start:!!(data?.path===path&&data.view||dest?.path===path)}
    }
    case 'context':{
      const data=(await tab())[session]
      const resume=data?.path===path?data.view:undefined
      const dest=live(await read('travel'))
      const ticket=dest?.path===path?dest:undefined
      if(ticket)await put('travel',null)
      const n=await byBranch(book)
      if(n)return {ok:true,view:'room',item:n,show:ticket?.show||(resume?.full?'full':'read'),target:ticket?.target,preview:ticket?pendingPaper:undefined}
      if(ticket)return {ok:true,view:'home',main:ticket.main,select:ticket.id}
      const wait=live(await read('wait'))
      if(wait?.ready&&wait.parent!==book)return {ok:true,view:'candidate',id:wait.item.id,proof:wait.item.branch.proof,
        source:wait.item.branch.source,origin:wait.parent,manual:true,same:true}
      return {ok:true,view:'home',resume}
    }
    case 'place':{
      if(draft(book))return no
      const key='p.'+(id||'book.'+book)
      if(m.place){await put(key,m.place);return ok}
      return {ok:true,place:await read(key)}
    }
    case 'view':{
      if(!GM.saveTab||draft(book))return no
      const t=await tab()
      if(m.view)t[session]={path,view:m.view}
      else delete t[session]
      await GM.saveTab(t)
      return ok
    }
    case 'permission':return {ok:true,auto:false}
    case 'prepare':{
      const n=m.item
      if(!n?.branch||n.branch.origin!==path||n.branch.path||draft(book)||await byBranch(book))return no
      if(live(await read('wait')))return {ok:false,reason:'pending'}
      pendingPaper=m.preview
      await put('wait',{item:n,parent:book,manual:!!m.manual,ready:!!m.manual,until:Date.now()+135000})
      return ok
    }
    case 'armed':case 'cancel':case 'wait':{
      const w=live(await read('wait'))
      if(!w||w.parent!==book||w.item.id!==id){
        if(m.op==='wait'){
          const n=await read(noteKey(book,id))
          if(n?.branch)emit('bound',{item:n})
          else if(live(await read('draft'))?.id===id)emit('draft',{item:{id}})
        }
        return {...ok,expired:true}
      }
      if(m.op==='cancel')await put('wait',null)
      if(m.op==='armed')await put('wait',{...w,ready:true})
      return ok
    }
    case 'accept':{
      const w=live(await read('wait'))
      // No browser tab ids: require both native parent link and reply proof.
      if(!w?.ready||w.item.id!==id||w.parent!==m.origin||book===w.parent||!m.root||await byBranch(book))return no
      const item=w.item
      Object.assign(item.branch,{path,updated:Date.now(),root:m.root})
      await saveBranch(item,book)
      if(draft(book))await put('draft',{id,until:w.until})
      await put('wait',null)
      return {ok:true,view:'room',item,preview:pendingPaper,show:w.manual?'read':'ask'}
    }
    case 'promote':{
      if(!transient?.branch||transient.id!==m.item?.id||draft(book)||bookOf(transient.branch.origin)===book)return no
      const updated=Date.now()
      await saveBranch({...transient,branch:{...transient.branch,path,updated},exchanges:[]},book)
      transient=undefined;await put('draft',null);return {ok:true,updated}
    }
    case 'saveReply':{
      const n=await byBranch(book)
      if(!n?.branch||n.id!==id||draft(book)||!Array.isArray(m.exchanges)||
        n.exchanges.some((e,i)=>e.question!==m.exchanges[i]?.question))return no
      const updated=Math.max(Date.now(),n.branch.updated+1)
      n.exchanges=m.exchanges;n.branch.updated=updated
      await put(noteKey(bookOf(n.branch.origin),id),n)
      return {ok:true,updated}
    }
    case 'return':{
      const n=await byBranch(book)
      if(!n?.branch||n.id!==id)return no
      return move(m,n,n.branch.origin)
    }
    case 'reopen':{
      const n=await read(noteKey(book,id))
      if(n?.branch?.origin!==path||!bookOf(n.branch.path))return no
      return move(m,n,n.branch.path)
    }
  }
  return no
}
let queue:Promise<unknown>=Promise.resolve()
const sendMessage=(m:unknown)=>{
  const task=queue.then(()=>process(m)).catch(()=>no)
  queue=task
  return task
}
export const chrome={runtime:{id:session,sendMessage,onMessage:{
  addListener:(fn:RuntimeReceiver)=>listeners.add(fn),removeListener:(fn:RuntimeReceiver)=>listeners.delete(fn)
}}}
