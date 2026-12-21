import {el,btn} from './render'
import {mount,type Page} from './pages'
import type {Contents} from './contents'

type Options={
  signal:AbortSignal
  blocked:()=>boolean
  commit:(index:number)=>void
  start:()=>void
  notes?:(index:number)=>number
  active?:(index:number)=>boolean
}
type Grab={id:number;x:number;y:number;t:number;lastX:number;lastT:number;speed:number;moved:boolean}
type Cell={box:HTMLElement;body:HTMLElement;caption:HTMLButtonElement;tools?:HTMLElement}
const clamp=(i:number,low:number,high:number)=>Math.max(low,Math.min(high,i))
const number=(i:number)=>String(i).padStart(2,'0')

// Derive everything in viewport CSS pixels, including pointer distances.
// Chrome zoom affects these units already. Multiplying by DPR again would
// double-count both browser zoom and the Windows display scale.
export function geometry(){
  const gap=clamp(Math.round(innerHeight*.007),3,10)
  const single=Math.min(innerWidth/393,innerHeight/852)
  const columns=clamp(Math.floor((innerWidth+gap)/(393*single*.89+gap)),1,8)
  const zoom=Math.max(.01,Math.min(single,(innerWidth-(columns-1)*gap)/(393*columns)))
  return {zoom,step:393*zoom+gap,columns}
}

// All visible pages render the same passive fragments. A single delegated
// handler resolves the requested original component or page-specific action.
export class Spread{
  private layer=el('div','spread-layer')
  private counter=el('div','spread-counter')
  private cells=new Map<number,Cell>()
  private pages:Page[]=[]
  private index=0
  private layout=geometry()
  private grab?:Grab
  private frame=0
  private animations:Animation[]=[]
  private snap=-1
  private offset=0
  private suppress=0
  private projected=-1
  private shift=0
  private slot?:number
  private label=btn('folio-number','定位书页','page-number','')
  private tools?:HTMLElement
  private size=0
  constructor(private surface:HTMLElement,private phone:HTMLElement,private rail:HTMLElement,
    private toc:Contents,private options:Options){
    this.phone.append(this.label)
    this.label.removeAttribute('data-act')
    this.label.dataset.locator=''
    if(options.notes){
      this.tools=this.controls(true)
      phone.append(this.tools)
    }
    this.counter.setAttribute('aria-hidden','true')
    surface.append(this.layer,this.counter)
    const signal=options.signal
    const belongs=(t:EventTarget|null)=>t instanceof Element&&t.closest('.leaf,.stage')===surface
    this.layer.addEventListener('click',e=>{
      if(!(e.target instanceof Element)||this.grab||this.snap>=0||this.options.blocked()||e.button!==0)return
      const cell=e.target.closest<HTMLElement>('[data-neighbor]')
      if(!cell||cell.closest('[inert]'))return
      if(!e.target.closest('button')&&window.getSelection()?.toString())return
      this.select(Number(cell.dataset.neighbor)-1)
      // Keep bubbling. The original target still owns its action/key even
      // when the reader has now redrawn the focus decoration.
    })
    surface.addEventListener('pointerdown',e=>{
      if(e.button!==2||e.pointerType!=='mouse'||!e.isPrimary||e.buttons!==2||!belongs(e.target)||
        this.options.blocked()||this.pages.length<2||!(e.target instanceof Element)||
        e.target.closest('input,button,textarea,[contenteditable=true],.map,.sheet,.track,.bar,.composer,.navigator,.fork-panel'))return
      if(this.snap>=0)this.finish(this.snap)
      this.suppress=0
      this.grab={id:e.pointerId,x:e.clientX,y:e.clientY,t:e.timeStamp,lastX:e.clientX,lastT:e.timeStamp,speed:0,moved:false}
    })
    surface.addEventListener('pointermove',e=>{
      const g=this.grab
      if(!g||g.id!==e.pointerId)return
      if(!(e.buttons&2)||this.options.blocked()){this.cancel();return}
      const x=e.clientX-g.x,y=e.clientY-g.y
      if(!g.moved){
        if(Math.abs(y)>10&&Math.abs(y)>Math.abs(x)){this.cancel();return}
        if(Math.abs(x)<6||Math.abs(x)<Math.abs(y)*1.15)return
        g.moved=true;this.options.start()
        surface.setPointerCapture(g.id)
        surface.classList.add('sliding')
      }
      e.preventDefault()
      const dt=e.timeStamp-g.lastT
      if(dt>0)g.speed=dt>105?0:g.speed*.42+.58*(e.clientX-g.lastX)/Math.max(dt,6)
      g.lastT=e.timeStamp;g.lastX=e.clientX
      if(!this.frame)this.frame=requestAnimationFrame(()=>{
        this.frame=0
        if(this.grab===g)this.move(g.lastX-g.x)
      })
    })
    surface.addEventListener('pointerup',e=>{
      const g=this.grab
      if(!g||g.id!==e.pointerId||e.button!==2)return
      this.grab=undefined
      if(!g.moved)return
      e.preventDefault()
      this.suppress=performance.now()+450
      cancelAnimationFrame(this.frame);this.frame=0
      if(this.options.blocked()){this.cancel();return}
      const distance=e.clientX-g.x
      this.move(distance)
      const step=this.layout.step
      const speed=e.timeStamp-g.lastT<90?g.speed:0
      const momentum=clamp(speed*95,-step*.36,step*.36)
      let count=Math.round((distance+momentum)/step)
      if(!count&&Math.abs(distance)>=Math.min(110,step*.31))count=Math.sign(distance)
      if(!count&&Math.abs(distance)>38&&e.timeStamp-g.t<165&&Math.abs(speed)>.36)count=Math.sign(distance)
      const target=clamp(this.index-count,0,this.pages.length-1)
      this.settle(target)
    })
    for(const event of ['pointercancel','lostpointercapture'] as const)
      surface.addEventListener(event,e=>{if(this.grab?.id===e.pointerId)this.cancel()})
    surface.addEventListener('contextmenu',e=>{
      if(belongs(e.target)&&(this.grab?.moved||performance.now()<this.suppress)){
        e.preventDefault();e.stopPropagation()
      }
    },{capture:true})
    surface.addEventListener('wheel',e=>{
      if(belongs(e.target)&&this.grab?.moved){e.preventDefault();e.stopImmediatePropagation()}
    },{passive:false,capture:true})
    window.addEventListener('blur',()=>this.cancel(),{signal})
    window.addEventListener('resize',()=>this.resize(),{signal})
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.cancel()},{signal})
    signal.addEventListener('abort',()=>this.clear(),{once:true})
    this.resize()
  }
  resize(){
    this.cancel()
    this.layout=geometry()
    if(this.size!==this.layout.columns)this.slot=undefined
    this.size=this.layout.columns
    this.surface.style.setProperty('--zoom',String(this.layout.zoom))
    this.surface.dataset.columns=String(this.layout.columns)
    this.align()
    this.fill()
  }
  private get shown(){return Math.min(this.pages.length,this.layout.columns)}
  private first(index:number){
    return clamp(index-Math.min(this.shown-1,this.slot??Math.floor((this.shown-1)/2)),0,this.pages.length-this.shown)
  }
  private center(index:number){
    return this.shown?(index-this.first(index)-(this.shown-1)/2)*this.layout.step:0
  }
  private align(){
    this.shift=this.center(this.index)
    this.surface.style.setProperty('--focus-x',this.shift+'px')
    this.surface.dataset.side=this.shift>0?'left':'right'
    this.surface.style.setProperty('--note-room',(innerWidth/2+Math.abs(this.shift)-this.layout.zoom*196.5)+'px')
  }
  update(pages:Page[],index:number){
    if(index!==this.index||!pages.length||this.options.blocked()||this.pages.length!==pages.length)this.cancel()
    this.index=index;this.pages=pages
    this.align()
    if(!this.grab?.moved&&this.snap<0)this.fill()
  }
  select(index:number){
    if(!Number.isInteger(index)||index<0||index>=this.pages.length)return
    const first=this.first(this.index)
    if(index>=first&&index<first+this.shown)this.slot=index-first
    if(index!==this.index)this.options.commit(index)
  }
  recenter(){this.slot=undefined}
  get column(){return this.slot}
  restore(column?:number){
    if(column!==undefined&&Number.isInteger(column)&&column>=0&&column<this.layout.columns)this.slot=column
  }
  mark(index=this.index){
    this.surface.dataset.focus=String(index+1)
    this.phone.classList.toggle('reading-focus',this.index===index)
    for(const [i,c] of this.cells)c.box.classList.toggle('reading-focus',i===index)
  }
  private controls(primary:boolean){
    const tools=el('div','page-tools')
    const button=(action:string,title:string,symbol:string)=>{
      const target=btn(action,title,'paper-action',symbol)
      if(!primary){delete target.dataset.act;target.dataset.paperAct=action}
      tools.append(target)
      return target
    }
    button('note','本页便条','note')
    const ask=button('page-ask','页边追问','ask')
    ask.append(el('span','','追问'))
    return tools
  }
  private badge(tools:HTMLElement,index:number){
    const n=this.options.notes?.(index)||0
    const note=tools.firstElementChild as HTMLButtonElement,ask=tools.lastElementChild as HTMLButtonElement
    const name='第 '+(index+1)+' 页'
    const text=n?name+' · '+n+' 张便条':name+' · 写便条'
    note.title=text;note.setAttribute('aria-label',text)
    note.classList.toggle('marked',n>0);note.classList.toggle('generating',!!this.options.active?.(index))
    note.querySelector('b')?.remove()
    if(n)note.append(el('b','',n<100?String(n):'99+'))
    ask.title=name+' · 独立追问';ask.setAttribute('aria-label',ask.title)
    tools.dataset.owner=String(index+1)
  }
  markers(){
    if(this.tools){
      this.tools.hidden=!this.pages.length
      this.badge(this.tools,this.index)
    }
    for(const [i,cell] of this.cells)if(cell.tools)this.badge(cell.tools,i)
  }
  private number(el:HTMLElement,index:number){
    const text=number(index+1)
    el.parentElement?.style.setProperty('--folio-digits',Math.max(32,Math.ceil(text.length*9+12))+'px')
    if(el.textContent!==text)el.textContent=text
    el.title='第 '+(index+1)+' 页，共 '+this.pages.length+' 页 · 展开缩略图'
    el.setAttribute('aria-label',el.title);el.dataset.locator=String(index+1)
  }
  private make(i:number):Cell{
    const box=el('article','spread-page')
    box.dataset.neighbor=String(i+1)
    const caption=btn('folio-number','定位书页','page-number','')
    delete caption.dataset.act
    const body=el('div','preview-page')
    body.dataset.page=String(i+1)
    const view=el('div','viewport');view.append(body)
    box.append(view,caption)
    const tools=this.options.notes?this.controls(false):undefined
    if(tools)box.append(tools)
    this.layer.append(box)
    return {box,body,caption,tools}
  }
  private fill(offset=0,moving=false){
    const {step}=this.layout
    const first=this.first(this.index)-offset/step
    this.label.hidden=!this.pages.length
    this.number(this.label,this.index)
    this.phone.dataset.paper=String(this.index+1)
    this.mark()
    if(this.tools){this.tools.hidden=!this.pages.length;if(!moving)this.badge(this.tools,this.index)}
    // A single extra page on either side covers the spring and fast flicks.
    const extra=moving?1:0
    const lo=Math.max(0,Math.floor(first)-extra)
    const hi=Math.min(this.pages.length-1,Math.ceil(first)+this.shown-1+extra)
    for(const [i,cell] of this.cells)if(i<lo||i>hi||i===this.index){
      cell.box.remove();this.cells.delete(i)
    }
    for(let i=lo;i<=hi;i++){
      if(i===this.index)continue
      const exists=this.cells.get(i),cell=exists||this.make(i),p=this.pages[i]
      if(!exists)this.cells.set(i,cell)
      const {box,body,caption,tools}=cell
      if(box.dataset.v!==p.id){
        mount(p,body)
        box.dataset.v=p.id
      }
      if(!moving||!exists){
        this.toc.decorate(box,i)
        const next=i>this.index
        box.dataset.dir=next?'next':'prev'
        box.style.left='calc(50% + '+(this.shift+(i-this.index)*step)+'px)'
        this.number(caption,i)
        box.removeAttribute('title')
        box.setAttribute('aria-label','第 '+(i+1)+' 页，共 '+this.pages.length+' 页')
        if(tools)this.badge(tools,i)
      }
    }
  }
  private move(x:number){
    const {step}=this.layout
    const max=this.pages.length-1
    const bound=clamp(x,(this.index-max)*step,this.index*step),over=x-bound
    const offset=bound+over/(3+Math.abs(over)/48)
    const dest=clamp(this.index-offset/step,0,max)
    // Only move compositor layers and the existing miniature rail per frame.
    // Build more previews only when the visible range changes.
    if(this.projected<0||Math.floor(dest)!==Math.floor(this.projected)||Math.ceil(dest)!==Math.ceil(this.projected)){
      this.fill(offset,true)
    }
    const selected=Math.round(dest)
    if(this.projected<0||selected!==Math.round(this.projected)){
      this.counter.textContent=number(selected+1)+' / '+number(max+1)
      for(const [i,{box}] of this.cells)box.classList.toggle('approaching',i===selected)
    }
    this.projected=dest;this.offset=offset
    this.phone.style.translate=this.layer.style.translate=offset+'px 0'
    this.rail.scrollLeft=dest*28
  }
  private settle(target:number){
    const end=(this.first(this.index)-this.first(target))*this.layout.step
    const dist=Math.abs(end-this.offset)
    this.snap=target
    if(dist<1||matchMedia('(prefers-reduced-motion: reduce)').matches){this.finish(target);return}
    const start=this.offset+'px 0'
    const to=end+'px 0'
    const duration=clamp(125+dist*.3,135,260)
    this.counter.textContent=number(target+1)+' / '+number(this.pages.length)
    for(const [i,{box}] of this.cells)box.classList.toggle('approaching',i===target)
    this.animations=[this.phone,this.layer].map(t=>t.animate([{translate:start},{translate:to}],
      {duration,easing:'cubic-bezier(.2,.78,.28,1)',fill:'forwards'}))
    const animation=this.animations[0]
    animation.onfinish=()=>{if(this.animations[0]===animation)this.finish(target)}
  }
  private finish(target:number){
    this.cancel()
    if(!this.options.blocked()&&target!==this.index)this.options.commit(target)
  }
  cancel(){
    const g=this.grab
    if(!g&&this.snap<0&&!this.surface.classList.contains('sliding'))return false
    this.grab=undefined
    if(g?.moved){
      this.suppress=performance.now()+450
      if(this.surface.hasPointerCapture(g.id))this.surface.releasePointerCapture(g.id)
    }
    cancelAnimationFrame(this.frame);this.frame=0
    for(const a of this.animations){a.onfinish=null;a.cancel()}
    this.animations=[];this.snap=-1;this.projected=-1;this.offset=0
    this.surface.classList.remove('sliding')
    this.phone.style.translate=this.layer.style.translate=''
    this.rail.scrollLeft=this.index*28
    for(const {box} of this.cells.values())box.classList.remove('approaching')
    this.fill()
    return true
  }
  clear(){
    this.cancel()
    this.pages=[];this.index=0;this.slot=undefined
    this.layer.replaceChildren();this.cells.clear()
  }
}
