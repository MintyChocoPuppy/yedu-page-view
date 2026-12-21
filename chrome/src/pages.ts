import {makeBlock, markAsOpen, stamp} from './render'
import {cue} from './fork'
import type {Block} from './source'

export const CAP=736, GAP=14
export type Fragment={key:string,node:HTMLElement,height:number,start:number,version:number}
export type Page={parts:Fragment[],used:number,id:string,gap?:number}
export type CardHeight=[string,number]
type Cached={stamp:string,kind:Block['kind'],parts:Fragment[],pinned?:boolean,variant?:{limit:number,parts:Fragment[]}}
const clone=(node:HTMLElement)=>node.cloneNode(true) as HTMLElement
const measured=(parts:Fragment[],gap=GAP)=>parts.reduce((sum,p)=>sum+p.height,0)+gap*Math.max(0,parts.length-1)
function regroup(parts:Fragment[],gap=GAP):Page{
  return {parts,used:measured(parts,gap),gap,id:'flow'+gap+'_'+parts.map(p=>p.version+'-'+p.start+'-'+p.height).join('_')}
}

// A bounded adjustment at a *finished* chapter or answer boundary. This is
// linear in the number of fragments. No DOM measurements / font shrinking.
// A short overrun first borrows 2-4 px from each gap. If the material really
// needs a second page, choose a better break between existing blocks.
function balanceEnds(pages:Page[],blocks:Block[],limit:number,streaming:boolean){
  if(pages.length<2)return pages
  const source=new Map(blocks.map(b=>[b.key,b]))
  const kind=(f:Fragment)=>source.get(f.key)!
  const boundary=(f:Fragment)=>{
    const b=kind(f)
    return !f.start&&(!!b.startsPrompt||b.kind==='user'||b.kind==='title'&&b.level===1)
  }
  const result:Page[]=[]
  for(let i=0;i<pages.length;i++){
    const a=result.at(-1),b=pages[i],next=pages[i+1]
    if(!a||b.used>limit*.30||boundary(b.parts[0])||
       (next?!boundary(next.parts[0]):streaming)||
       b.parts[0].start||a.parts.at(-1)!.key===b.parts[0].key){
      result.push(b);continue
    }
    const all=a.parts.concat(b.parts)
    const gap=[GAP,12,10].find(g=>measured(all,g)<=limit)
    if(gap!==undefined){
      result[result.length-1]=regroup(all,gap)
      continue
    }
    let best=-1,cost=Math.abs(a.used-b.used)-40
    let moved=0
    for(let j=a.parts.length-1;j>0;j--){
      const first=a.parts[j],prev=a.parts[j-1]
      const before=kind(prev),after=kind(first)
      if(boundary(first))break
      moved+=first.height+GAP
      const left=a.used-moved,right=b.used+moved
      if(right>limit||left<limit*.32)break
      if(first.start||first.key===prev.key||['title','quiz','user'].includes(before.kind))continue
      if(['question','action'].includes(after.kind)||after.quiz||before.quiz)continue
      // Keep a short instruction next to the object it introduces.
      if(['diagram','card','media','table','math'].includes(after.kind)&&before.kind==='text'&&prev.height<=100)continue
      const diff=Math.abs(left-right)
      if(diff<cost){cost=diff;best=j}
    }
    if(best<0){result.push(b);continue}
    result[result.length-1]=regroup(a.parts.slice(0,best))
    result.push(regroup(a.parts.slice(best).concat(b.parts)))
  }
  return result
}

// Keep closing punctuation with the previous grapheme, even if a DOM range
// crosses an emphasized run. Do not insert spaces or alter source offsets.
function safeBreak(text:string,offsets:number[],start:number,stop:number){
  const closing=/^[，。、！？：；）］】》〉」』”’…％,.!?:;%\)\]\}]/u
  const opening=/[（［【《〈「『“‘\(\[\{]$/u
  let at=stop
  while(at>start+1){
    const here=text.slice(offsets[at],offsets[at+1])
    const previous=text.slice(offsets[at-1],offsets[at])
    if(!closing.test(here)&&!opening.test(previous))break
    at--
  }
  return at
}

// Measurement is independent of viewport zoom. Use a shadow-tree layout box at
// the fixed line width even while the page rail or the native controls are open.
export class Layout{
  private limit=CAP
  get height(){return this.limit}
  private smart=false
  get balanced(){return this.smart}
  edition(height?:number,balanced=false){
    if(this.cache.size)return
    this.limit=height===652?652:CAP
    this.smart=this.limit===CAP&&balanced
  }
  private cache=new Map<string,Cached>()
  private heights=new Map<string,number>()
  private provisional=new Set<string>()
  private version=0
  constructor(private bench:HTMLElement){}
  // During a reload reserve the previous card footprint without retaining
  // any HTML or images. A changed/shorter card can shrink once hydrated.
  prime(rows?:CardHeight[]){
    if(!Array.isArray(rows))return
    for(const row of rows.slice(0,192))if(Array.isArray(row)&&typeof row[0]==='string'&&
      Number.isInteger(row[1])&&row[1]>0&&row[1]<=this.limit)this.heights.set(row[0],row[1])
  }
  footprints():CardHeight[]{
    const rows:CardHeight[]=[]
    for(const [key,entry] of this.cache){
      if(entry.kind==='card')rows.push([cue(key),entry.parts[0].height])
      if(rows.length===192)break
    }
    return rows
  }
  release(){
    this.heights.clear()
    let dirty=false
    for(const key of this.provisional){
      const entry=this.cache.get(key)
      if(entry&&!entry.pinned){this.cache.delete(key);dirty=true}
    }
    this.provisional.clear()
    return dirty
  }
  // The initial HTML can be a short skeleton that grows as the widget
  // hydrates. Reserve the size only once a real interaction starts. All
  // fragments of the same native quiz share that interaction.
  pin(block:Block,models:Map<string,Block>){
    const target=block.target??block.source
    for(const [key,b] of models)if((b.target??b.source)===target){
      const item=this.cache.get(key)
      if(item)item.pinned=true
    }
  }
  private measureHeight(node:HTMLElement){
    this.bench.replaceChildren(node)
    return node.offsetHeight+1
  }
  private cut(block:Block,node:HTMLElement,old:Cached|undefined,limit=this.limit):Fragment[]{
    const version=++this.version
    const part=(n:HTMLElement,height:number,start=0):Fragment=>({node:n,key:block.key,version,start,height})
    if(this.smart&&['text','list','quote','title'].includes(block.kind))node.classList.add('flow-prose')
    const total=this.measureHeight(node)
    if(node.hasAttribute('data-open')&&(block.quiz||!['text','user','list','quote','title'].includes(block.kind)||node.querySelector('img,video,canvas,iframe'))){
      // A revealed answer cannot push later pages down. The full, variable-height
      // card is always available on the original surface, including feedback.
      const reserve=block.kind==='question'?268:block.kind==='card'?this.heights.get(cue(block.key))||0:0
      if(block.kind==='card'&&limit===this.limit){
        if(reserve>total)this.provisional.add(block.key)
        else this.provisional.delete(block.key)
      }
      const fixed=(old?.pinned&&old.kind===block.kind?old.parts[0].height:undefined)??Math.min(this.limit,Math.max(total,reserve))
      const h=Math.min(limit,fixed)
      node.style.height=h+'px'
      if(total>h+1)node.classList.add('crop')
      return [part(node,h)]
    }
    if(total<=limit)return [part(node,total)]
    const body=node.querySelector<HTMLElement>('.body')!
    const text=body.textContent||''
    if(!text.trim()||body.querySelector('img,video,svg,table,.range')){
      markAsOpen(node,block);node.classList.add('crop');node.style.height=limit+'px'
      return [part(node,limit)]
    }
    // Use exact DOM ranges, keeping inline emphasis and Unicode graphemes.
    const ends:number[]=[]
    const walker=document.createTreeWalker(body,NodeFilter.SHOW_TEXT)
    const leaves:Text[]=[]
    let leaf:Node|null,chars=0
    while((leaf=walker.nextNode()))if(leaf.textContent?.length){chars+=leaf.textContent.length;leaves.push(leaf as Text);ends.push(chars)}
    const boundary=(n:number,begin:boolean):[Node,number]=>{
      let i=0
      while(i<ends.length-1&&(begin?ends[i]<=n:ends[i]<n))i++
      return [leaves[i],n-(ends[i-1]||0)]
    }
    const offsets=[...new Intl.Segmenter('zh',{granularity:'grapheme'}).segment(text)].map(x=>x.index)
    offsets.push(text.length)
    const result:Fragment[]=[]
    let start=0
    while(start<offsets.length-1){
      let lo=start+1,hi=Math.min(offsets.length-1,start+2100),best=start
      let chosen:Fragment|undefined
      while(lo<=hi){
        const mid=Math.floor((lo+hi)/2)
        const r=document.createRange()
        if(!start)r.setStart(body,0);else r.setStart(...boundary(offsets[start],true))
        if(mid===offsets.length-1)r.setEnd(body,body.childNodes.length);else r.setEnd(...boundary(offsets[mid],true))
        const f=clone(node)
        f.querySelector('.body')!.replaceChildren(r.cloneContents())
        const h=this.measureHeight(f)
        if(h<=(start?this.limit:limit)){chosen=part(f,h,offsets[start]);best=mid;lo=mid+1}else hi=mid-1
      }
      if(!chosen){
        markAsOpen(node,block);node.classList.add('crop');node.style.height=limit+'px'
        return [part(node,limit)]
      }
      // Don't leave a couple of trailing characters alone on the next page.
      // Prefer a nearby punctuation mark when it doesn't waste much space.
      const endsAt=offsets.length-1
      if(best<endsAt&&(this.smart||best-start>45)){
        let stop=best
        if(best-start>45){
          const carry=this.smart?26:18
          if(endsAt-stop<carry)stop=endsAt-carry
          for(let i=stop;i>Math.max(start+22,stop-18);i--){
            if(/[。！？；，、,.!?;\s）”]/u.test(text.slice(offsets[i-1],offsets[i]))){stop=i;break}
          }
        }
        if(this.smart&&block.kind!=='code')stop=safeBreak(text,offsets,start,stop)
        if(stop!==best){
          const r=document.createRange()
          if(!start)r.setStart(body,0);else r.setStart(...boundary(offsets[start],true))
          r.setEnd(...boundary(offsets[stop],true))
          const f=clone(node);f.querySelector('.body')!.replaceChildren(r.cloneContents())
          const h=this.measureHeight(f)
          if(h<=(start?this.limit:limit)){chosen=part(f,h,offsets[start]);best=stop}
        }
      }
      result.push(chosen);start=best
    }
    return result
  }
  build(blocks:Block[],streaming=false):Page[]{
    const seen=new Set<string>()
    const entries=blocks.map(block=>{
      const key=block.key
      seen.add(key)
      const fingerprint=stamp(block)
      let entry=this.cache.get(key)
      if(!entry||entry.stamp!==fingerprint){
        const parts=this.cut(block,makeBlock(block),entry)
        const pinned=entry?.kind===block.kind&&entry.pinned
        entry={stamp:fingerprint,parts,kind:block.kind,pinned};this.cache.set(key,entry)
      }
      return entry
    })
    for(const k of this.cache.keys())if(!seen.has(k))this.cache.delete(k)
    const pages:Page[]=[]
    let group:Fragment[]=[],h=0
    function finish(){
      if(!group.length)return
      pages.push({parts:group,used:h,id:group.map(p=>p.version+'-'+p.start+'-'+p.height).join('_')})
      group=[];h=0
    }
    const add=(p:Fragment)=>{
      if(group.length&&h+GAP+p.height>this.limit)finish()
      h+=p.height+(group.length?GAP:0);group.push(p)
    }
    const lead=(i:number)=>['title','quiz'].includes(blocks[i]?.kind)&&entries[i].parts.length===1
    // A run of headings stays with the first paragraph, diagram or question.
    // Only the first fragment uses the shorter available height under its title.
    for(let i=0;i<blocks.length;i++){
      const b=blocks[i]
      if(group.length&&(b.startsPrompt||b.kind==='user'&&!group.at(-1)?.node.classList.contains('user')))finish()
      if(!lead(i)){for(const f of entries[i].parts)add(f);continue}
      let j=i,head=0
      while(j<blocks.length&&lead(j)){
        if(j>i&&blocks[j].startsPrompt)break
        const n=entries[j].parts[0].height
        if(j!==i&&head+GAP+n>this.limit-110)break
        head+=(head?GAP:0)+n;j++
      }
      const hasBody=j<blocks.length&&!lead(j)&&!blocks[j].startsPrompt&&blocks[j].kind!=='user'
      const body=hasBody?entries[j].parts[0].height:0
      const height=head+(hasBody?GAP+body:0)
      const onlyPrompt=group.length>0&&group.every(f=>f.node.classList.contains('user'))
      const major=b.level===1&&!onlyPrompt
      const section=b.level===2&&h>=this.limit*.58
      if(group.length&&(major||section||h+GAP+height>this.limit))finish()
      for(let k=i;k<j;k++)add(entries[k].parts[0])
      if(hasBody){
        const entry=entries[j],room=this.limit-h-GAP
        let parts=entry.parts
        if(room>=90&&body>room){
          if(!entry.variant||entry.variant.limit!==room){
            entry.variant={limit:room,parts:this.cut(blocks[j],makeBlock(blocks[j]),entry,room)}
          }
          parts=entry.variant.parts
        }
        for(const f of parts)add(f)
        j++
      }
      i=j-1
    }
    finish()
    this.bench.replaceChildren()
    return this.smart?balanceEnds(pages,blocks,this.limit,streaming):pages
  }
  clear(){this.cache.clear();this.heights.clear();this.provisional.clear();this.bench.replaceChildren()}
}
export function mount(page:Page,box:HTMLElement,preview=false){
  box.replaceChildren(...page.parts.map((p,i)=>{
    const n=clone(p.node);n.style.height=p.height+'px'
    if(i&&page.gap&&page.gap<GAP)n.classList.add(page.gap===12?'flow-gap-12':'flow-gap-10')
    if(preview){n.removeAttribute('tabindex');n.removeAttribute('role');n.removeAttribute('title');n.removeAttribute('data-open');n.removeAttribute('data-origin')}
    return n
  }))
}
