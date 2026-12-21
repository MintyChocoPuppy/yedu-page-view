import {shapeStamp,forStorage} from './archive'
import type {Block,Turn} from './source'
import {captureAnswer,draftPath,type Note,type Exchange} from './notes'
import {clean,matchesTurn,request} from './fork'

const promptText=(s:string)=>s.length>15000?s.slice(0,15000)+'\n…（本地摘录已截短）':s

// A branch contains a copy of the original assignment. Only exchanges strictly
// after the fork point belong on the note's pages. Conservative matching avoids
// sweeping inherited turns into the note when a virtualized row is recycled.
export class Transcript{
  private mounted=new Map<Exchange,Block[]>()
  private pending?:{text:string;known:Set<string>;started:number}
  private lastKnown=new Set<string>()
  private timer=0
  private saving=false
  private dirty=false
  private disposed=false
  private failures=0
  private lastChange=0
  active=false
  savingFailed=false
  origin?:Turn
  constructor(readonly note:Note,private update:()=>void,private parent:()=>number|undefined){}
  blocks=(pair:Exchange)=>this.mounted.get(pair)||[]
  arm(text:string){
    if(!clean(text))return
    this.pending={text:clean(promptText(text)),known:new Set(this.lastKnown),started:Date.now()}
  }
  get waiting(){return !!this.pending}
  private changed(){
    this.dirty=true
    this.lastChange=Date.now()
    if(!this.timer)this.timer=window.setTimeout(()=>this.flush(),430)
  }
  flush(){
    clearTimeout(this.timer);this.timer=0
    if(this.saving||!this.dirty||draftPath(this.note.branch!.path))return
    this.dirty=false;this.saving=true
    void request('saveReply',{id:this.note.id,exchanges:forStorage(this.note.exchanges),parentTab:this.parent()}).then(result=>{
      this.saving=false
      if(result.ok){this.failures=0;this.savingFailed=false;this.note.branch!.updated=result.updated}
      else{
        this.savingFailed=true
        if(++this.failures<=2&&!this.disposed){this.dirty=true;this.timer=window.setTimeout(()=>this.flush(),1100)}
      }
      if(!this.disposed)this.update()
      if(this.dirty&&!this.timer)this.flush()
    })
  }
  dispose(){this.disposed=true;this.flush();this.mounted.clear()}
  read(turns:Turn[],streaming:boolean){
    const b=this.note.branch!,pairs=this.note.exchanges
    const now=Date.now()
    const end=turns.findIndex(t=>t.key===b.root&&matchesTurn(t,b.proof,b.root))
    const matches=end<0?turns.filter(t=>matchesTurn(t,b.proof,b.root)):[turns[end]]
    const at=end>=0?end:matches.length===1?turns.indexOf(matches[0]):-1
    if(at>=0)this.origin=turns[at]
    let first=at+1,submitted=false
    const pending=this.pending
    const isNew=(t:Turn)=>!!pending&&!pending.known.has(t.key)&&t.prompt!==undefined&&clean(promptText(t.prompt))===pending.text
    const hasPair=(t:Turn)=>pairs.findIndex(e=>e.keys.includes(t.key)&&
      (t.prompt===undefined||clean(promptText(t.prompt))===clean(e.question)))
    if(at<0)first=turns.findIndex(t=>hasPair(t)>=0||isNew(t))
    this.lastKnown=new Set(turns.map(t=>t.key))
    if(this.pending&&now-this.pending.started>22000)this.pending=undefined
    if(first<0){this.active=streaming;return {submitted,changed:false}}
    let modified=false
    const rows=turns.slice(first)
    let next=at>=0?0:-1
    for(let i=0;i<rows.length;i++){
      const user=rows[i],text=promptText(user.prompt||'')
      if(!clean(text)){
        const match=hasPair(user)
        if(user.prompt===undefined&&match>=0&&user.reply.length){
          const current=pairs[match]
          this.mounted.set(current,user.reply)
          const prior=shapeStamp(current),answer=captureAnswer(current,user.reply)
          const complete=!!answer&&!streaming
          if(answer&&(answer!==current.answer||complete!==current.complete||prior!==shapeStamp(current))){current.answer=answer;current.complete=complete;modified=true}
          next=match+1
        }
        continue
      }
      let existing=hasPair(user)
      if(existing<0&&next>=0&&pairs[next]&&clean(pairs[next].question)===clean(text))existing=next
      if(existing<0&&!isNew(user)&&next<0)continue
      if(existing<0&&next>=0&&next<pairs.length)break
      if(existing<0){
        existing=pairs.length
        pairs.push({keys:[],question:text,complete:false,paired:user.combined,answer:''})
        modified=true
      }
      const pair=pairs[existing]
      next=existing+1
      if(isNew(user)){submitted=true;this.pending=undefined}
      if(!pair.keys.includes(user.key)){pair.keys.push(user.key);modified=true}
      const parts=[...user.reply]
      while(i+1<rows.length&&rows[i+1].prompt===undefined){
        const response=rows[++i]
        if(!pair.keys.includes(response.key)){pair.keys.push(response.key);modified=true}
        parts.push(...response.reply)
      }
      if(parts.length){
        this.mounted.set(pair,parts)
        const old=shapeStamp(pair)
        const answer=captureAnswer(pair,parts)
        const complete=!!answer&&(!streaming||i<rows.length-1)
        if(answer&&(answer!==pair.answer||complete!==pair.complete||shapeStamp(pair)!==old)){
          pair.answer=answer;pair.complete=complete;modified=true
        }
      }
    }
    const wasActive=this.active
    this.active=streaming
    if(modified)this.changed()
    if(submitted||!this.active&&wasActive||modified&&!streaming&&now-this.lastChange<100)this.flush()
    return {submitted,changed:modified}
  }
}
