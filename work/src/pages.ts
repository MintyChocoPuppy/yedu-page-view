import {makeBlock, markAsOpen, stamp} from './render'
import type {Block} from './source'

export const CAP=652, GAP=14
export type Fragment={key:string,node:HTMLElement,height:number,start:number,version:number}
export type Page={parts:Fragment[],used:number,id:string}
type Cached={stamp:string,parts:Fragment[]}
const clone=(node:HTMLElement)=>node.cloneNode(true) as HTMLElement
// Measurement is independent of viewport zoom. Use a shadow-tree layout box at
// the fixed line width even while the page rail or the native controls are open.
export class Layout{
  private cache=new Map<string,Cached>()
  private version=0
  constructor(private bench:HTMLElement){}
  private height(node:HTMLElement){
    this.bench.replaceChildren(node)
    return node.offsetHeight+1
  }
  private cut(block:Block,node:HTMLElement,old:Cached|undefined):Fragment[]{
    const version=++this.version
    const part=(n:HTMLElement,height:number,start=0):Fragment=>({node:n,key:block.key,version,start,height})
    const total=this.height(node)
    if(node.hasAttribute('data-open')&&(!['text','user','list','quote','title'].includes(block.kind)||node.querySelector('img,video,canvas,iframe'))){
      // A revealed answer cannot push later pages down. The full, variable-height
      // card is always available on the original surface, including feedback.
      const reserve=block.kind==='question'?268:0
      const fixed=old?.parts[0].height??Math.min(CAP,Math.max(total,reserve))
      const h=Math.min(CAP,fixed)
      node.style.height=h+'px'
      if(total>h+1)node.classList.add('crop')
      return [part(node,h)]
    }
    if(total<=CAP)return [part(node,total)]
    const body=node.querySelector<HTMLElement>('.body')!
    const text=body.textContent||''
    if(!text.trim()||body.querySelector('img,video,svg,table,.range')){
      markAsOpen(node,block);node.classList.add('crop');node.style.height=CAP+'px'
      return [part(node,CAP)]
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
        const h=this.height(f)
        if(h<=CAP){chosen=part(f,h,offsets[start]);best=mid;lo=mid+1}else hi=mid-1
      }
      if(!chosen){
        markAsOpen(node,block);node.classList.add('crop');node.style.height=CAP+'px'
        return [part(node,CAP)]
      }
      result.push(chosen);start=best
    }
    return result
  }
  build(blocks:Block[]):Page[]{
    const items:Fragment[]=[],seen=new Set<string>()
    for(const block of blocks){
      const key=block.key
      seen.add(key)
      const fingerprint=stamp(block)
      let entry=this.cache.get(key)
      if(!entry||entry.stamp!==fingerprint){
        const parts=this.cut(block,makeBlock(block),entry)
        entry={stamp:fingerprint,parts};this.cache.set(key,entry)
      }
      items.push(...entry.parts)
    }
    this.bench.replaceChildren()
    for(const k of this.cache.keys())if(!seen.has(k))this.cache.delete(k)
    const pages:Page[]=[]
    let group:Fragment[]=[],h=0
    function finish(){
      if(!group.length)return
      pages.push({parts:group,used:h,id:group.map(p=>p.version+'-'+p.start).join('_')})
      group=[];h=0
    }
    for(let i=0;i<items.length;i++){
      const p=items[i],q=items[i+1]
      const pair=q&&p.node.classList.contains('title')&&p.height+GAP+q.height<=CAP
      if(group.length&&(h+GAP+p.height+(pair?GAP+q.height:0)>CAP||
        (p.node.classList.contains('user')&&p.start===0)))finish()
      h+=p.height+(group.length?GAP:0);group.push(p)
    }
    finish()
    return pages
  }
  clear(){this.cache.clear();this.bench.replaceChildren()}
}
export function mount(page:Page,box:HTMLElement,preview=false){
  box.replaceChildren(...page.parts.map(p=>{
    const n=clone(p.node);n.style.height=p.height+'px'
    if(preview){n.removeAttribute('tabindex');n.removeAttribute('role');n.removeAttribute('title');n.removeAttribute('data-open');n.removeAttribute('data-origin')}
    return n
  }))
}
