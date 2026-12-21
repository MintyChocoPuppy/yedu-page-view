import {shape,shapeStamp,forStorage,type Shape} from './archive'
import type {Turn,Block} from './source'
import type {Page} from './pages'

// Page numbers are only hints for a missing turn. A loaded page is always
// resolved from the source fragment, character offset and a short text cue.
export type Anchor={key:string;start:number;seed:string;page:number;quote:string;offset?:number}
export type Span={from:number;to:number;level?:number;open?:boolean;kind?:Block['kind']}
export type Destination={round:number;widget:number;kind?:Block['kind']}
export type Exchange={keys:string[];question:string;answer:string;complete:boolean;paired:boolean;layout?:Shape[];spans?:Span[]}
export type Proof={prompt:string;head:string;text:string;end:string}
export type BranchRef={path:string;origin:string;source:string;proof:Proof;root?:string;updated:number;parentTitle:string;pages:number;chapter:string}
export type Note={id:string;type:'memo'|'chat';anchor:Anchor;created:number;body:string;exchanges:Exchange[];branch?:BranchRef}
export type AskMode='margin'|'main'
export type Intent={mode:AskMode;anchor:Anchor;parent?:string}
const tag='folio-note-1'
const trim=(s:string)=>s.replace(/[\s\u200B-\u200D\uFEFF]+/gu,'').trim()
const limit=(s:string,n:number)=>s.length>n?s.slice(0,n)+'\n…（本地摘录已截短）':s
const id=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)
const valid=(item:any):item is Note=>item&&typeof item.id==='string'&&typeof item.anchor?.key==='string'&&
  typeof item.anchor?.quote==='string'&&typeof item.anchor?.seed==='string'&&typeof item.body==='string'&&
  ['memo','chat'].includes(item.type)&&Array.isArray(item.exchanges)&&item.exchanges.every((e:any)=>
    Array.isArray(e.keys)&&e.keys.every((k:any)=>typeof k==='string')&&typeof e.question==='string'&&typeof e.answer==='string')
export const bookKey=()=>DEMO?'demo-3':location.pathname.match(/\/c\/([^/]+)/)?.[1]||''
export const draftPath=(path:string)=>/\/c\/local-chatgpt(?:%3a|:)[a-z0-9_-]+\/?$/i.test(path)
export const summary=(n:Note)=>n.type==='memo'?n.body:n.exchanges[0]?.question||(n.branch?'独立分支 · 待提问':'页边追问')
// Keep the plain text and offsets for older notes and for lightweight indexing.
export function captureAnswer(pair:Exchange,blocks:Block[]){
  if(!blocks.length)return ''
  const spans:Span[]=[],layout:Shape[]=[]
  let widget=0,budget=260000
  let text=''
  for(const b of blocks){
    if(text.length>=100000)break
    const t=b.source.innerText?.trim()||b.source.textContent?.trim()||b.label||(b.target?'互动组件':'')
    if(!t)continue
    if(budget>0&&layout.length<2400){
      try{
        const row=shape(b,b.target?widget:undefined)
        budget-=JSON.stringify(row).length
        if(budget>=0)layout.push(row)
      }catch{budget=-1}
    }else budget=-1
    if(b.target)widget++
    if(text)text+='\n\n'
    const from=text.length
    text+=t
    if(from<100000&&(b.kind==='title'||b.target))spans.push({from,to:Math.min(text.length,100000),level:b.kind==='title'?b.level||1:undefined,open:!!b.target,kind:b.target?b.kind:undefined})
  }
  if(text){
    if(pair.complete&&pair.answer&&text.length<pair.answer.length&&pair.answer.startsWith(text)&&pair.layout)return pair.answer
    pair.spans=spans
    if(layout.length&&text.length<=100000&&budget>=0)pair.layout=layout
    else delete pair.layout
  }
  return limit(text,100000)
}
const demoKey='folio.demo.v3.'
class Store{
  private timers=new Map<string,number>()
  private unsaved=new Map<string,Note>()
  enabled=false
  private book=bookKey()
  constructor(private status:(text:string)=>void){}
  private call(op:'list'|'save'|'remove',key?:string,note?:Note){
    if(!this.book)return Promise.reject(Error())
    if(note?.exchanges.length)note={...note,exchanges:forStorage(note.exchanges)}
    if(DEMO){
      if(op==='list'){
        const items=Object.keys(localStorage).filter(k=>k.startsWith(demoKey)).map(k=>{
          try{return JSON.parse(localStorage.getItem(k)||'null')}catch{return null}
        })
        return Promise.resolve({ok:true,items})
      }
      if(op==='save')localStorage.setItem(demoKey+key,JSON.stringify(note))
      else {localStorage.removeItem(demoKey+key);localStorage.removeItem('folio.place.'+key)}
      return Promise.resolve({ok:true,items:[]})
    }
    return chrome.runtime.sendMessage({scope:tag,op,id:key,book:this.book,item:note})
  }
  async read(){
    if(!this.book)return []
    try{
      const reply=await this.call('list')
      if(!reply?.ok||!Array.isArray(reply.items))return []
      this.enabled=true
      return reply.items.filter(valid)
    }catch{return []}
  }
  updateBook(){
    if(!this.book&&bookKey()){
      this.book=bookKey()
      void this.read().then(()=>this.flush())
    }
  }
  private commit(k:string){
    clearTimeout(this.timers.get(k));this.timers.delete(k)
    const item=this.unsaved.get(k)
    if(!item||!this.enabled)return
    this.unsaved.delete(k)
    try{
      this.call('save',k,item).then(result=>{if(!result?.ok)this.fail()},()=>this.fail())
    }catch{this.fail()}
  }
  private fail(){
    this.enabled=false;this.status('本机保存未完成，请先保留需要的内容')
  }
  save(note:Note,immediate=false){
    this.unsaved.set(note.id,note)
    if(immediate){this.commit(note.id);return}
    if(!this.timers.has(note.id))this.timers.set(note.id,window.setTimeout(()=>this.commit(note.id),420))
  }
  flush(){for(const key of this.unsaved.keys())this.commit(key)}
  async remove(note:Note){
    clearTimeout(this.timers.get(note.id));this.timers.delete(note.id);this.unsaved.delete(note.id)
    if(!this.book)return true
    try{
      const r=await this.call('remove',note.id)
      if(r?.ok)return true
    }catch{}
    if(!this.enabled)return true
    this.status('本机便条未能移除，请重试')
    return false
  }
}

type Pending={intent:Intent;known:Set<string>;question:string;at:number}
type Following={item:Note;pair:Exchange;known:Set<string>;at:number;last:number;streamSeen:boolean}
export class Notebook{
  readonly items=new Map<string,Note>()
  readonly live=new Map<string,Turn>()
  readonly store:Store
  private pending?:Pending
  private running?:Following
  private links=new Map<string,Note>()
  private mismatched=new Set<string>()
  private pages:Page[]=[]
  private byPage=new Map<number,Note[]>()
  private positions=new Map<string,number>()
  private revision=0
  constructor(private notify:(msg:string)=>void){this.store=new Store(notify)}
  async load(){
    for(const item of await this.store.read()){
      this.items.set(item.id,item)
      if(!item.branch)for(const e of item.exchanges)for(const k of e.keys)this.links.set(k,item)
    }
    this.reindex()
  }
  private reindex(){
    this.revision++
    this.byPage.clear();this.positions.clear()
    if(!this.items.size)return
    const keys=new Map<string,{page:number;start:number;body:string}[]>()
    for(const [index,p] of this.pages.entries())for(const f of p.parts){
      if(!keys.has(f.key))keys.set(f.key,[])
      keys.get(f.key)!.push({page:index,start:f.start,body:f.node.querySelector('.body')?.textContent?.trim()||''})
    }
    for(const note of this.ordered()){
      const a=note.anchor
      const options=keys.get(a.key)||[]
      const first=options.filter(p=>p.start<=a.start).at(-1)??options[0]
      let which:number|undefined=first?.page
      if(a.seed&&(!first||!first.body.includes(a.seed))){
        // Reordered blocks may move after a website change. Accept a unique
        // text match, never blindly bind an unmounted note to an old number.
        const possible=new Set<number>()
        for(const rows of keys.values())for(const r of rows)if(r.body.includes(a.seed))possible.add(r.page)
        if(possible.size===1)which=[...possible][0]
        else if(first&&a.seed.length>12&&!a.key.includes('mounted:'))which=first.page
        else if(a.key.includes('mounted:'))which=undefined
      }
      if(which===undefined)continue
      if(!this.byPage.has(which))this.byPage.set(which,[])
      this.byPage.get(which)!.push(note);this.positions.set(note.id,which)
    }
  }
  index(pages:Page[]){
    const changed=this.pages.length!==pages.length||pages.some((p,i)=>this.pages[i]?.id!==p.id)
    this.pages=pages
    if(changed)this.reindex()
  }
  get version(){return this.revision}
  get count(){return this.items.size}
  get tracking(){return !!(this.pending||this.running)}
  get hasPending(){return !!this.pending}
  get active(){return this.running?.item}
  get local(){return this.store.enabled}
  replaceBranch(n:Note){
    if(!n.branch||!valid(n))return
    const old=this.items.get(n.id)
    if(old&&(!old.branch||old.branch.updated>n.branch.updated))return
    if(old)Object.assign(old,n)
    else this.items.set(n.id,n)
    this.reindex()
    return old||n
  }
  async syncBranches(){
    const items=await this.store.read()
    if(!this.store.enabled)return
    for(const n of items)if(n.branch)this.replaceBranch(n)
    for(const n of this.items.values())if(n.branch&&!items.some(v=>v.id===n.id))this.items.delete(n.id)
    this.reindex()
  }
  ordered(){return [...this.items.values()].sort((a,b)=>b.created-a.created)}
  at(page:number){return this.byPage.get(page)??[]}
  page(note:Note){return this.positions.get(note.id)}
  hidden(key:string){return this.links.has(key)&&!this.mismatched.has(key)}
  owner(key:string){return this.hidden(key)?this.links.get(key):undefined}
  create(type:Note['type'],anchor:Anchor):Note{
    return {type,id:id(),anchor:{...anchor},created:Date.now(),body:'',exchanges:[]}
  }
  record(item:Note,flush=false){
    const first=!this.items.has(item.id)
    this.items.set(item.id,item)
    this.store.save(item,flush)
    if(first)this.reindex()
    else this.revision++
  }
  async erase(item:Note){
    if(this.running?.item===item||!await this.store.remove(item))return false
    if(!item.branch)for(const pair of item.exchanges)for(const key of pair.keys)this.links.delete(key)
    this.items.delete(item.id);this.reindex();return true
  }
  start(intent:Intent,known:string[],question:string){
    if(this.running||!trim(question))return
    if(this.pending&&this.pending.question===question&&Date.now()-this.pending.at<500)return
    this.pending={intent,known:new Set(known),question,at:Date.now()}
  }
  cancel(){this.pending=undefined}
  private bind(item:Note,pair:Exchange,t:Turn){
    this.mismatched.delete(t.key)
    if(!pair.keys.includes(t.key))pair.keys.push(t.key)
    this.links.set(t.key,item)
    this.live.set(t.key,t)
  }
  blocks(pair:Exchange){
    const unique=new Set<HTMLElement>(),blocks:Block[]=[]
    for(const key of pair.keys){
      const t=this.live.get(key)
      if(!t||this.mismatched.has(key))continue
      for(const b of t.reply)if(!unique.has(b.source)){blocks.push(b);unique.add(b.source)}
    }
    return blocks
  }
  private backup(pair:Exchange){
    const blocks=this.blocks(pair).filter(b=>b.source.isConnected)
    if(!blocks.length)return ''
    return captureAnswer(pair,blocks)
  }
  private restore(turns:Turn[],streaming:boolean){
    if(!this.links.size)return
    for(const [i,t] of turns.entries()){
      const item=this.links.get(t.key)
      if(!item)continue
      const pair=item.exchanges.find(x=>x.keys.includes(t.key))
      if(!pair)continue
      // A recycled row number must never hide an unrelated question.
      if(t.prompt!==undefined&&trim(limit(t.prompt,15000))!==trim(pair.question)){
        for(const k of pair.keys){this.live.delete(k);this.mismatched.add(k)}
        continue
      }
      if(t.prompt!==undefined)for(const k of pair.keys)this.mismatched.delete(k)
      if(this.mismatched.has(t.key))continue
      this.live.set(t.key,t)
      if(pair===this.running?.pair)continue
      if(pair.complete){
        if(!pair.layout&&!streaming){
          const copy={...pair}
          const text=captureAnswer(copy,this.blocks(pair).filter(b=>b.source.isConnected))
          if(copy.layout&&trim(text)===trim(pair.answer)){
            pair.layout=copy.layout;pair.spans=copy.spans;pair.answer=text;this.record(item)
          }
        }
        continue
      }
      // Reopening the reader during a reply must restore the original link.
      // A separate assistant turn is associated only if directly adjacent to
      // the verified user message and no other exchange owns it.
      const adjacent=turns[i+1]
      if(!pair.paired&&t.prompt!==undefined&&adjacent&&adjacent.prompt===undefined&&
        !this.links.has(adjacent.key)&&!pair.answer&&pair.keys.length===1){
        this.bind(item,pair,adjacent);this.record(item)
      }
      const text=this.backup(pair)
      if(text&&(text!==pair.answer||!streaming)){
        pair.answer=text
        if(!streaming)pair.complete=true
        this.record(item,!streaming)
      }
    }
  }
  // Only an explicit user submission from our open original editor arms this
  // matcher. UI clicks, draft changes and background regenerations never do.
  receive(turns:Turn[],streaming:boolean){
    let confirmed:Intent|undefined,created:Note|undefined,done=false
    const now=Date.now(),p=this.pending
    this.restore(turns,streaming)
    if(p){
      const sent=trim(p.question)
      const actual=turns.filter(t=>!p.known.has(t.key)&&t.prompt!==undefined&&trim(t.prompt)===sent).at(-1)
      if(actual){
        confirmed=p.intent;this.pending=undefined
        if(confirmed.mode==='margin'){
          const existing=confirmed.parent&&this.items.get(confirmed.parent)
          const item=existing&&existing.type==='chat'?existing:this.create('chat',confirmed.anchor)
          const pair:Exchange={question:limit(actual.prompt||p.question,15000),answer:'',keys:[],complete:false,paired:actual.combined}
          item.exchanges.push(pair)
          this.bind(item,pair,actual)
          this.running={item,pair,known:p.known,at:now,last:now,streamSeen:streaming}
          created=item
          this.record(item,true)
        }
      }else if(now-p.at>15000){
        this.pending=undefined
        this.notify('尚未匹配到这轮消息，未改变正文归属')
      }
    }
    const run=this.running
    if(run){
      const {item,pair}=run
      if(streaming)run.streamSeen=true
      let userIndex=turns.findIndex(t=>pair.keys.includes(t.key)&&t.prompt!==undefined)
      // Some sites substitute the accepted prompt id for an optimistic turn
      // key while the reply is streaming. Keep only the current incarnation.
      if(userIndex<0){
        const fresh=turns.findIndex(t=>!run.known.has(t.key)&&t.prompt!==undefined&&trim(t.prompt)===trim(pair.question)&&!this.links.has(t.key))
        if(fresh>=0){
          userIndex=fresh
          for(const k of pair.keys)if(this.live.get(k)?.prompt!==undefined)this.live.delete(k)
          this.bind(item,pair,turns[fresh]);pair.paired=turns[fresh].combined
          this.record(item)
        }
      }
      const user=turns[userIndex]
      if(user?.combined)pair.paired=true
      const next=user?turns[userIndex+1]:undefined
      if(!pair.paired&&next&&next.prompt===undefined&&!run.known.has(next.key)&&!this.links.has(next.key)){
        for(const k of pair.keys)if(this.live.get(k)?.prompt===undefined)this.live.delete(k)
        this.bind(item,pair,next);this.record(item)
      }
      const prior=shapeStamp(pair),text=this.backup(pair)
      if(text&&(text!==pair.answer||prior!==shapeStamp(pair))){run.last=now;pair.answer=text;this.record(item)}
      if(!streaming&&((!!pair.answer&&now-run.last>(run.streamSeen?500:1600))||
        (run.streamSeen&&now-run.last>4000)||now-run.at>45000)){
        pair.complete=!!pair.answer
        this.running=undefined;done=true;this.record(item,true)
      }
    }
    return {confirmed,created,done}
  }
}
