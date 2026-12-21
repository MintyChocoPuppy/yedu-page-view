import {recover,legacyText} from './archive'
import {Contents} from './contents'
import {Layout,mount,type Page} from './pages'
import type {Block} from './source'
import {btn,el,stamp} from './render'
import {summary,type Note,type Exchange,type Destination} from './notes'
import {position,locate,readPlace,writePlace,type Place} from './place'
import {Ribbon} from './ribbon'
import {Spread} from './spread'

type ReadingTools={
  blocks:(e:Exchange)=>Block[]
  show:(b:Block,index:number)=>void
  reconnect:(n:Note,destination?:Destination)=>void
  ask:(n:Note)=>void
  exit:()=>void
  pending:(n:Note)=>boolean
  view:()=>void
  flush:()=>void
  signal:AbortSignal
}
const number=(n:number)=>String(n).padStart(2,'0')
const cropTitle=(text:string)=>{
  const clean=text.replace(/\s+/g,' ').trim()
  return clean.length<=55?clean:clean.slice(0,54)+'…'
}

// A note owns its page model, cache, directory and scroll state. The parent
// page stays mounted and cannot receive flip events while this view is open.
export class LeafReader{
  readonly root=el('section','leaf')
  private phone=el('section','phone')
  private body=el('article','folio-page')
  private measure=el('div','measure')
  private layout=new Layout(this.measure)
  private toc=new Contents()
  private bar=el('div','track')
  private position=btn('leaf-grid','便条全部书页','summary','')
  private name=el('b')
  private subtitle=el('small')
  private map=el('section','map')
  private count=el('b')
  private grid=el('div','collection')
  private input=btn('leaf-ask','继续本条追问','leaf-ask','')
  private back=btn('leaf-back','返回便条','ic','resume')
  private previous=btn('leaf-prev','便条上一页','ic','prev')
  private next=btn('leaf-next','便条下一页','ic','next')
  private pages:Page[]=[]
  private pos=0
  private current?:Note
  private signature=''
  private models=new Map<string,Block>()
  private saved=new Map<string,Destination>()
  private returnTo?:HTMLElement
  private excluded:HTMLElement[]=[]
  private places=new Map<string,Place>()
  private generation=0
  private restoring=false
  private lastPosition=''
  private following=false
  private wheel=0
  private ribbon:Ribbon
  private spread:Spread
  constructor(private stage:HTMLElement,private tools:ReadingTools){
    const header=el('div','bar'),heading=el('div','heading'),foot=el('div','composer fixed-dock')
    const nav=el('nav','navigator'),view=el('div','viewport')
    this.root.setAttribute('role','dialog');this.root.setAttribute('aria-label','便条分页阅读')
    this.bar.setAttribute('aria-label','便条缩略图带')
    this.input.append('继续追问')
    heading.append(this.name,this.subtitle)
    this.toc.tab.append(heading)
    header.append(this.back,this.toc.tab,btn('leaf-grid','全部便条书页','ic','overview'))
    nav.append(btn('home','便条首页'),this.previous,this.position,this.next,btn('latest','便条末页'))
    view.append(this.body)
    const done=btn('leaf-close','收起分页便条','flat','')
    done.append('收起便条')
    foot.append(done,this.input)
    const head=el('div','map-top')
    head.append(this.toc.header,this.count,btn('close-map','关闭便条目录','ic','exit'))
    this.map.append(head,this.toc.directory,this.grid);this.map.hidden=true
    this.phone.append(view,this.map)
    this.root.append(this.measure,this.phone,header,foot)
    this.ribbon=new Ribbon(this.root,this.bar,nav,foot,{
      current:()=>this.pos,choose:i=>{this.spread.recenter();this.jump(i,!this.map.hidden)},
      populate:i=>this.thumbs(this.bar,false,i),signal:tools.signal
    })
    this.spread=new Spread(this.root,this.phone,this.bar,this.toc,{
      signal:tools.signal,blocked:()=>!this.current||!this.map.hidden||this.stage.inert,
      start:()=>{this.following=false;this.ribbon.close()},commit:index=>this.jump(index)
    })
    // Keep selectors and keyboard routing separate from those of the main book.
    for(const item of this.root.querySelectorAll<HTMLElement>('[data-act]')){
      item.dataset.leaf=item.dataset.act!.replace(/^leaf-/,'');delete item.dataset.act
    }
    this.root.addEventListener('click',e=>{
      e.stopPropagation()
      if(Date.now()<this.locked||!(e.target instanceof Element))return
      const n=e.target.closest<HTMLElement>('[data-leaf],[data-section],[data-open],[data-jump],[data-locator]')
      if(!n)return
      if(n.dataset.locator){this.ribbon.toggle(n);return}
      if(n.dataset.leaf)this.act(n.dataset.leaf)
      if(n.dataset.section){
        const item=this.toc.select(n.dataset.section)
        if(item){
          this.jump(item.page)
          const found=[...this.body.querySelectorAll<HTMLElement>('.title')].find(q=>q.dataset.key===item.key)
          found?.classList.add('landed')
        }
      }
      if(n.dataset.jump)this.jump(Number(n.dataset.jump)-1)
      if(n.dataset.open&&this.current){
        const b=this.models.get(n.dataset.open)
        if(b?.source.isConnected){this.layout.pin(b,this.models);this.tools.show(b,this.pos+1)}
        else if(this.current.branch)this.tools.reconnect(this.current,this.saved.get(n.dataset.open))
      }
    })
    this.gestures()
  }
  get active(){return this.current}
  openWidget(target:Destination){
    const pair=this.current?.exchanges[target.round]
    if(!pair||!this.root.isConnected)return false
    const live=this.tools.blocks(pair).filter(b=>b.target)
    const b=live[target.widget]
    // If a web update changed the structure, stop at the note rather than
    // opening an adjacent exercise. The student can still choose it directly.
    if(!b?.source.isConnected||!b.target?.isConnected||target.kind&&target.kind!==b.kind||
       pair.spans&&live.length!==pair.spans.filter(s=>s.open).length)return false
    const key=[...this.models].find(([,block])=>block===b)?.[0]
    const page=this.pages.findIndex(p=>p.parts.some(f=>f.key===key))
    if(page<0)return false
    this.jump(page)
    this.body.querySelector<HTMLElement>('[data-open="'+key+'"]')?.focus({preventScroll:true})
    this.layout.pin(b,this.models)
    this.tools.show(b,page+1)
    return true
  }
  private locked=0
  private gestures(){
    let down:{id:number;x:number;y:number;at:number}|null=null
    this.root.addEventListener('pointerdown',e=>{
      e.stopPropagation()
      const t=e.target as Element
      if(e.button!==0||!e.isPrimary||!t.closest('.viewport')||!this.map.hidden)return
      down={id:e.pointerId,x:e.clientX,y:e.clientY,at:this.pos}
    })
    const finish=(e:PointerEvent)=>{
      e.stopPropagation()
      if(!down||down.id!==e.pointerId)return
      const {x,y,at}=down;down=null
      if(e.type==='pointerup'&&Math.abs(e.clientX-x)>55&&Math.abs(e.clientX-x)>1.4*Math.abs(e.clientY-y)&&!window.getSelection()?.toString()){
        this.locked=Date.now()+165;this.jump(at+(e.clientX<x?1:-1))
      }
    }
    this.root.addEventListener('pointerup',finish);this.root.addEventListener('pointercancel',finish)
    this.root.addEventListener('wheel',e=>{
      e.stopPropagation()
      if(e.ctrlKey||this.map.contains(e.target as Node))return
      e.preventDefault()
      if(this.ribbon.visible)return
      const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
      if(Math.abs(d)>1&&Date.now()-this.wheel>240){this.wheel=Date.now();this.jump(this.pos+Math.sign(d),true)}
    },{passive:false})
  }
  private build(n:Note,turns:Block[][]){
    const blocks:Block[]=[]
    this.models.clear();this.saved.clear()
    let serial=0
    const plain=(text:string,level?:number,destination?:Destination)=>{
      if(!text.trim())return
      const source=el(level?'h2':'p','',text),key='leaf:'+serial++
      const block:Block={source,key,kind:level?'title':'text',level}
      if(destination&&n.branch){block.target=source;this.saved.set(key,destination)}
      blocks.push(block)
    }
    if(!n.exchanges.length){
      plain(n.branch?'分支便条':'我的便条',1)
      if(n.anchor.quote)plain(n.anchor.quote)
      plain(n.branch?'已连接独立对话。点击下方「继续追问」开始讨论。':n.body||'这张便条还没有写入内容。')
    }
    for(const [i,pair] of n.exchanges.entries()){
      const q=pair.question.trim(),head=cropTitle(q)||'第 '+(i+1)+' 轮追问'
      plain(head,1)
      if(q.replace(/\s+/g,' ')!==head)plain(q)
      const live=turns[i]
      if(live.length&&live.every(b=>b.source.isConnected)){
        for(const b of live){
          const key='leaf:'+serial++
          this.models.set(key,b)
          blocks.push({...b,key,startsPrompt:false,level:b.kind==='title'?Math.min(6,(b.level||1)+1):undefined})
        }
      }else if(pair.answer){
        const rows=recover(pair,i,!!n.branch)
        if(rows){
          for(const {block,destination} of rows){
            const key='leaf:'+serial++
            if(destination)this.saved.set(key,destination)
            blocks.push({...block,key,level:block.kind==='title'?Math.min(6,(block.level||1)+1):undefined})
          }
          continue
        }
        let start=0,widget=0
        const output=(s:string)=>{for(const p of s.split(/\n{2,}/))plain(p)}
        for(const span of pair.spans||[]){
          if(span.from<start||span.to>pair.answer.length||span.to<=span.from)continue
          output(pair.answer.slice(start,span.from))
          plain(span.kind==='code'?pair.answer.slice(span.from,span.to):legacyText(pair.answer.slice(span.from,span.to)),span.level?Math.min(6,span.level+1):undefined,
            span.open?{round:i,widget:widget++,kind:span.kind}:undefined)
          start=span.to
        }
        output(pair.answer.slice(start))
      }else plain(this.tools.pending(n)?'正在生成回复…':'本机还没有这轮回复。')
    }
    return blocks
  }
  open(n:Note,originPage:number){
    if(this.active)this.close()
    this.current=n
    this.tools.flush()
    this.tools.view()
    const token=++this.generation
    this.restoring=true
    this.lastPosition=''
    this.returnTo=(this.stage.getRootNode() as ShadowRoot).activeElement as HTMLElement||undefined
    this.excluded=[...this.stage.children].filter((v):v is HTMLElement=>v instanceof HTMLElement&&!v.inert)
    for(const v of this.excluded)v.inert=true
    this.stage.append(this.root)
    this.root.dataset.originPage=String(originPage)
    this.root.dataset.kind=n.branch?'branch':n.type
    this.following=this.tools.pending(n)
    this.input.hidden=n.type==='memo'
    this.signature=''
    this.spread.restore(this.places.get(n.id)?.column)
    this.layout.edition(this.places.get(n.id)?.bodyHeight)
    this.root.dataset.height=String(this.layout.height)
    this.pos=this.places.get(n.id)?.page||0
    this.refresh();this.back.focus({preventScroll:true})
    void readPlace(n.id).then(stored=>{
      if(this.generation!==token||this.current!==n||this.tools.signal.aborted)return
      this.restoring=false
      const at=stored||this.places.get(n.id)
      if(at&&this.layout.height!==(at.bodyHeight??652)){
        this.layout.clear();this.layout.edition(at.bodyHeight??652)
        this.root.dataset.height=String(this.layout.height)
        this.signature='';this.refresh()
      }
      if(!at||this.following){this.remember();return}
      this.places.set(n.id,at)
      const page=locate(this.pages,at,true)
      this.spread.restore(at.column)
      if(page>=0){this.pos=page;this.draw()}
    })
  }
  private remember(){
    const n=this.current
    if(!n||this.restoring||this.tools.signal.aborted)return
    const at=position(this.pages,this.pos)
    if(!at)return
    at.bodyHeight=this.layout.height;at.column=this.spread.column
    if(JSON.stringify(at)===this.lastPosition)return
    this.places.set(n.id,at)
    this.lastPosition=JSON.stringify(at)
    writePlace(at,n.id)
  }
  refresh(){
    const n=this.current
    if(!n)return
    const live=n.exchanges.map(e=>this.tools.blocks(e))
    const pending=this.tools.pending(n)
    this.input.disabled=pending
    const signature=JSON.stringify([n.body,n.exchanges.map((e,i)=>[e.question,e.answer,e.spans,e.layout,live[i].map(b=>[stamp(b),b.source.isConnected])]),pending])
    if(signature===this.signature)return
    this.signature=signature
    const anchor=this.pages[this.pos]?.parts[0]
    const blocks=this.build(n,live)
    this.pages=this.layout.build(blocks)
    this.toc.build(this.pages)
    if(this.following)this.pos=this.pages.length-1
    else if(anchor){
      const i=this.pages.findIndex(p=>p.parts.some(f=>f.key===anchor.key&&f.start===anchor.start))
      if(i>=0)this.pos=i
    }
    this.name.textContent=n.type==='memo'?'我的便条':cropTitle(summary(n))
    this.draw()
  }
  private draw(align=true){
    const n=this.current
    if(!n)return
    const size=this.pages.length
    this.pos=Math.max(0,Math.min(this.pos,size-1))
    const p=this.pages[this.pos]
    if(!p)return
    this.toc.update(this.pos)
    if(this.body.dataset.v!==p.id){
      mount(p,this.body);this.body.dataset.v=p.id
      for(const el of this.body.querySelectorAll<HTMLElement>('[data-open]'))if(this.saved.has(el.dataset.open!)){
        el.title='在分支中打开原组件'
        const caption=el.querySelector('.open-label')
        if(caption)caption.textContent=el.title
      }
    }
    this.body.dataset.page=String(this.pos+1)
    this.body.setAttribute('aria-label','便条第 '+(this.pos+1)+' 页，共 '+size+' 页')
    this.subtitle.textContent='正文第 '+this.root.dataset.originPage+' 页 · '+(this.tools.pending(n)?'生成中':n.branch?'分支便条':n.type==='chat'?'问答便条':'手写便条')
    this.position.replaceChildren(el('b','',number(this.pos+1)),el('span','',' / '+number(size)))
    this.previous.disabled=!this.pos
    this.next.disabled=this.pos===size-1
    this.thumbs(this.bar,false)
    if(align)this.ribbon.sync()
    if(!this.map.hidden)this.refreshMap()
    this.spread.update(this.pages,this.pos)
    if(this.following)this.remember()
  }
  private thumbs(dest:HTMLElement,large:boolean,center=this.pos){
    while(dest.childElementCount>this.pages.length)dest.lastElementChild!.remove()
    this.pages.forEach((p,i)=>{
      let t=dest.children[i] as HTMLButtonElement|undefined
      if(!t){t=el('button','thumb');t.type='button';t.dataset.jump=String(i+1);dest.append(t)}
      this.toc.decorate(t,i)
      if(t.dataset.v!==p.id&&(large||Math.abs(i-center)<=20)){
        t.dataset.v=p.id;t.replaceChildren()
        const mini=el('div','mini-page');mini.inert=true;mount(p,mini,true);t.append(mini)
        if(large)t.append(el('span','thumb-caption','第 '+(i+1)+' 页'))
      }
      t.setAttribute('aria-current',String(i===this.pos))
      t.tabIndex=large||i===this.pos?0:-1
    })
  }
  private refreshMap(){
    if(this.grid.hidden){
      this.count.textContent=this.toc.count+' 标题';this.toc.render(this.pos,true)
    }else{
      this.count.textContent=this.pages.length+' 页';this.thumbs(this.grid,true)
      this.grid.children[this.pos]?.scrollIntoView({block:'center',behavior:'instant' as ScrollBehavior})
    }
  }
  private showMap(outline:boolean){
    this.ribbon.close();this.root.dataset.map='';this.map.hidden=false;this.grid.hidden=outline;this.toc.switchView(outline)
    this.toc.tab.setAttribute('aria-expanded',String(outline))
    this.body.inert=true;this.input.inert=true;this.refreshMap()
    ;(outline?this.toc.filter:this.toc.tiles).focus({preventScroll:true})
  }
  private hideMap(){
    this.ribbon.close();delete this.root.dataset.map;this.map.hidden=true;this.toc.clear();this.grid.replaceChildren()
    this.body.inert=false;this.input.inert=false;this.toc.tab.setAttribute('aria-expanded','false')
  }
  private jump(i:number,keep=false,align=true,follow=false){
    this.generation++;this.restoring=false
    this.ribbon.close();if(!keep)this.hideMap()
    this.pos=i;this.following=follow;this.draw(align);this.remember()
  }
  private act(name:string){
    if(!this.current)return
    switch(name){
      case 'prev':this.jump(this.pos-1,true);break
      case 'next':this.jump(this.pos+1,true);break
      case 'home':this.jump(0);break
      case 'latest':this.jump(this.pages.length-1,false,true,true);break
      case 'grid':case 'grid-view':this.showMap(false);break
      case 'toc':case 'outline-view':this.showMap(true);break
      case 'close-map':this.hideMap();this.back.focus({preventScroll:true});break
      case 'back':this.close();break
      case 'close':this.close();this.tools.exit();break
      case 'ask':this.following=true;this.tools.ask(this.current);break
    }
  }
  keyboard(e:KeyboardEvent){
    if(!this.active)return
    const k=e.key,focus=(this.root.getRootNode() as ShadowRoot).activeElement
    const editing=focus===this.toc.filter
    if((!editing||this.ribbon.visible)&&this.ribbon.keyboard(e))return
    if(k==='Escape'){
      if(!this.spread.cancel()){if(!this.map.hidden)this.act('close-map');else this.close()}
    }else if(k==='Tab'){
      const controls=[...this.root.querySelectorAll<HTMLElement>('button:not(:disabled),input,[tabindex="0"]')]
        .filter(n=>!n.closest('[hidden],[inert]')&&n.tabIndex>=0&&n.getClientRects().length)
      const index=controls.indexOf(focus as HTMLElement)
      if(controls.length)controls[(index+(e.shiftKey?-1:1)+controls.length)%controls.length].focus({preventScroll:true})
    }else if(editing){
      if(k==='Enter')this.toc.list.querySelector<HTMLElement>('[data-section]')?.click()
      else return
    }else if(k==='PageDown'||k==='ArrowRight')this.act('next')
    else if(k==='PageUp'||k==='ArrowLeft')this.act('prev')
    else if(k==='Home'||k==='End')this.act(k==='Home'?'home':'latest')
    else if(k==='Enter'&&focus?.hasAttribute('data-open'))(focus as HTMLElement).click()
    else return
    e.preventDefault();e.stopPropagation()
  }
  close(){
    if(!this.current)return
    this.generation++;this.restoring=false
    this.current=undefined;this.pages=[];this.signature=''
    this.ribbon.close();this.spread.clear()
    this.tools.view()
    this.hideMap();this.root.remove()
    this.bar.replaceChildren();this.body.replaceChildren();delete this.body.dataset.v
    this.layout.clear();this.models.clear();this.saved.clear();this.toc.build([])
    for(const v of this.excluded)v.inert=false
    this.excluded=[];this.returnTo?.focus({preventScroll:true});this.returnTo=undefined
  }
}
