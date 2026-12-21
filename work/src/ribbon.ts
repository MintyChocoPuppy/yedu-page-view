import {btn,el} from './render'

type Hold={
  id:number;start:number;y:number;base:number;from:HTMLElement
  armed:boolean;drag:boolean;travel:boolean
}
type Choices={current:()=>number;choose:(i:number)=>void;populate:(i:number)=>void;signal:AbortSignal}
const holdMs=335
const clamp=(v:number,max:number)=>Math.max(0,Math.min(v,max))

// Source: OpenAI's official standalone Blossom, packaged at build time.
// Keep the supplied clear space. No tab icon lookup, network or SVG markup sink.
function blossom(){
  const ns='http://www.w3.org/2000/svg'
  const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path')
  svg.setAttribute('viewBox',BLOSSOM.viewBox)
  svg.setAttribute('aria-hidden','true');svg.setAttribute('fill','none')
  svg.setAttribute('class','blossom')
  path.setAttribute('d',BLOSSOM.d);path.setAttribute('fill',BLOSSOM.fill)
  svg.append(path)
  return svg
}

// The reading position changes only when the user commits a preview.
// The candidate may travel continuously between two actual page numbers.
export class Ribbon{
  readonly film=el('section','film')
  readonly orb=btn('dock','收起输入框，长按或上滑预览书页','chat-orb','')
  private caption=el('div','film-label')
  private hold?:Hold
  private candidate=0
  private cursor=0
  private timer=0
  private settling=0
  private consumeClick?:HTMLElement
  private step=54
  private range=0
  private zero=0
  private strip=btn('strip','展开或收起缩略图带','ic','strip')
  private painted=new Set<HTMLElement>()
  constructor(private root:HTMLElement,private rail:HTMLElement,nav:HTMLElement,private dock:HTMLElement,private choices:Choices){
    const pages=el('span','dock-peek')
    pages.setAttribute('aria-hidden','true')
    pages.append(el('i'),el('i'),el('i'))
    const actions=el('div','dock-actions')
    actions.append(...dock.childNodes)
    this.orb.append(blossom(),pages)
    this.orb.style.setProperty('--hold',holdMs+'ms')
    this.orb.setAttribute('aria-expanded','true')
    this.orb.setAttribute('aria-keyshortcuts','T')
    this.orb.setAttribute('aria-description','长按或上滑预览，左右移动选页，松开跳转。也可以按 T。')
    this.orb.oncontextmenu=e=>e.preventDefault()
    dock.append(this.orb,actions)
    this.orb.addEventListener('click',e=>{
      e.stopPropagation()
      if(this.consumed(e,this.orb))return
      if(this.visible){this.close();return}
      const closed=dock.classList.toggle('collapsed')
      this.orb.setAttribute('aria-expanded',String(!closed))
      const hint=(closed?'展开':'收起')+'输入框，长按或上滑预览书页'
      this.orb.title=hint;this.orb.setAttribute('aria-label',hint)
      for(const action of actions.querySelectorAll('button'))action.inert=closed
    })
    const top=root.querySelector(':scope>.phone .map-top')
    if(top&&top.lastElementChild){
      top.lastElementChild.before(this.strip)
      this.strip.setAttribute('aria-expanded','false')
      this.strip.onclick=e=>{e.stopPropagation();this.toggle(this.strip)}
    }
    this.film.hidden=true;this.film.setAttribute('aria-label','缩略图与章节定位')
    this.caption.setAttribute('aria-live','polite')
    this.film.append(this.caption,rail,nav);root.append(this.film)
    const wheel=(e:WheelEvent)=>{
      if(!this.visible||e.ctrlKey)return
      e.preventDefault();e.stopPropagation()
      const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
      if(!d)return
      if(this.hold?.armed){clearTimeout(this.timer);cancelAnimationFrame(this.settling)}
      this.show(this.candidate+Math.sign(d)*Math.min(5,Math.ceil(Math.abs(d)/110)))
    }
    this.film.addEventListener('wheel',wheel,{passive:false})
    dock.addEventListener('wheel',wheel,{passive:false})
    rail.addEventListener('click',e=>{
      e.stopPropagation()
      if(this.consumed(e,rail))return
      const t=(e.target as Element).closest<HTMLElement>('[data-jump]')
      if(t)this.accept(Number(t.dataset.jump)-1)
    })
    for(const from of [this.orb,rail]){
      from.addEventListener('pointerdown',e=>this.start(e,from))
      from.addEventListener('pointermove',e=>this.move(e,from))
      from.addEventListener('pointerup',e=>this.finish(e,from))
      for(const event of ['pointercancel','lostpointercapture'] as const)from.addEventListener(event,e=>{
        if(this.hold?.id===e.pointerId)this.close()
      })
    }
    root.addEventListener('pointerdown',e=>{
      if((this.visible||this.hold)&&e.target instanceof Element&&
        !e.target.closest('.film,.chat-orb,[data-locator],[data-act=strip],[data-leaf=strip]'))this.close()
    },{capture:true})
    const signal=choices.signal
    window.addEventListener('resize',()=>{if(this.hold)this.close();else this.sync()},{signal})
    window.addEventListener('blur',()=>this.close(),{signal})
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.close()},{signal})
    signal.addEventListener('abort',()=>this.close(),{once:true})
  }
  get visible(){return !this.film.hidden}
  private consumed(e:MouseEvent,from:HTMLElement){
    const consume=!!e.detail&&this.consumeClick===from
    this.consumeClick=undefined
    return consume
  }
  private start(e:PointerEvent,from:HTMLElement){
    if(!e.isPrimary||e.button!==0||this.hold)return
    this.consumeClick=undefined
    if(!this.rail.childElementCount)return
    e.stopPropagation()
    const h:Hold={id:e.pointerId,start:e.clientX,y:e.clientY,from,base:this.visible?this.candidate:this.choices.current(),drag:false,travel:false,armed:false}
    this.hold=h
    if(from!==this.orb)return
    from.setPointerCapture(h.id)
    from.classList.add('pressing')
    this.timer=window.setTimeout(()=>{
      if(this.hold===h)this.arm(h)
    },holdMs)
  }
  private arm(h:Hold){
    clearTimeout(this.timer)
    h.armed=true;this.orb.classList.remove('pressing')
    if(!this.visible)this.open(h.from)
    if(h.from===this.orb)this.orb.classList.add('held')
  }
  private move(e:PointerEvent,from:HTMLElement){
    const h=this.hold
    if(!h||h.id!==e.pointerId||from!==h.from)return
    const x=e.clientX-h.start,y=h.y-e.clientY,orb=from===this.orb
    if(!h.drag&&Math.abs(x)<(orb?9:6)&&(!orb||y<12))return
    e.preventDefault();e.stopPropagation()
    if(!h.drag){
      if(!h.armed)this.arm(h)
      from.setPointerCapture(h.id)
      h.drag=true;this.rail.classList.add('drag')
    }
    const distance=orb?this.orbDistance(h,x):-x/this.step
    this.show(h.base+distance)
    if(this.candidate!==h.base)h.travel=true
    this.snapOnPause(h)
  }
  private snapOnPause(h:Hold){
    clearTimeout(this.timer);cancelAnimationFrame(this.settling)
    if(this.cursor===this.candidate)return
    this.timer=window.setTimeout(()=>{
      const start=this.cursor,to=this.candidate,at=performance.now()
      const duration=matchMedia('(prefers-reduced-motion: reduce)').matches?0:95
      const tick=(now:number)=>{
        if(this.hold!==h||!this.visible)return
        const k=duration?clamp((now-at)/duration,1):1
        this.show(to+(start-to)*(1-k)**3)
        if(k<1)this.settling=requestAnimationFrame(tick)
      }
      tick(at)
    },86)
  }
  // Preserve fine control close to the pointer. A progressive boost near
  // each edge lets very long books reach their first and last pages.
  private orbDistance(h:Hold,x:number){
    const total=this.rail.childElementCount
    const stride=Math.max(22,Math.min(36,innerWidth/Math.max(12,total)))
    const edge=Math.max(1,(x>0?innerWidth-h.start:h.start)-9)
    const remaining=x>0?total-1-h.base:h.base
    const extra=Math.max(0,remaining-edge/stride)
    const t=clamp((Math.abs(x)/edge-.48)/.52,1)
    return x/stride+Math.sign(x)*extra*t*t
  }
  private finish(e:PointerEvent,from:HTMLElement){
    const h=this.hold
    if(!h||h.id!==e.pointerId||from!==h.from)return
    e.stopPropagation()
    this.clear()
    if(!h.armed)return
    this.consumeClick=from
    if(from!==this.orb||h.travel)this.accept(this.candidate)
    else this.show(this.candidate) // A stationary hold / upward flick pins the strip.
  }
  toggle(from?:HTMLElement){
    if(this.visible)this.close()
    else this.open(from)
  }
  private open(from?:HTMLElement){
    if(!this.rail.childElementCount)return
    const source=from===this.orb?from.getBoundingClientRect():undefined
    this.film.style.setProperty('--lift-x',(source?source.left+source.width/2-innerWidth/2:0)+'px')
    this.film.hidden=false;this.root.classList.add('browsing')
    this.strip.setAttribute('aria-expanded','true')
    this.cursor=this.choices.current()
    this.sync()
  }
  sync(){
    if(!this.visible)return
    const cells=this.rail.children,first=cells[0] as HTMLElement|undefined
    if(!first)return this.close()
    if(cells.length>1)this.step=Math.max(1,(cells[1] as HTMLElement).offsetLeft-first.offsetLeft)
    const w=this.rail.clientWidth
    this.zero=first.offsetLeft-(w-first.offsetWidth)/2
    this.range=Math.ceil(w/this.step/2)+2
    this.show(this.cursor)
  }
  private show(position:number){
    const cells=this.rail.children,n=cells.length
    if(!n)return this.close()
    const x=this.cursor=clamp(position,n-1)
    const i=this.candidate=Math.round(x)
    const t=cells[i] as HTMLElement
    const sizes=[1.46,1.13,.96,.83,.76,.72]
    const next=new Set<HTMLElement>()
    for(let p=Math.max(0,i-this.range);p<=Math.min(n-1,i+this.range);p++){
      const item=cells[p] as HTMLElement
      const d=Math.min(Math.abs(p-x),sizes.length-1)
      const k=Math.floor(d),a=sizes[k]
      const scale=(a+((sizes[k+1]??a)-a)*(d-k)).toFixed(3)
      if(!item.dataset.v)this.choices.populate(p)
      if(item.style.getPropertyValue('--size')!==scale)item.style.setProperty('--size',scale)
      item.toggleAttribute('data-preview',p===i)
      next.add(item)
    }
    for(const v of this.painted)if(!next.has(v)){
      v.removeAttribute('data-preview');v.style.removeProperty('--size')
    }
    this.painted=next
    this.rail.scrollLeft=this.zero+x*this.step
    const title=t.title||'第 '+(i+1)+' 页'
    if(this.caption.textContent!==title)this.caption.textContent=title
    this.film.dataset.preview=String(i+1)
  }
  private clear(){
    clearTimeout(this.timer);cancelAnimationFrame(this.settling)
    const h=this.hold;this.hold=undefined
    this.orb.classList.remove('pressing','held')
    if(h?.from.hasPointerCapture(h.id))h.from.releasePointerCapture(h.id)
    this.rail.classList.remove('drag')
  }
  close(){
    if(this.hold)this.consumeClick=this.hold.from
    this.clear()
    this.film.hidden=true;this.root.classList.remove('browsing');this.strip.setAttribute('aria-expanded','false')
  }
  private accept(i:number){this.close();this.choices.choose(i)}
  keyboard(e:KeyboardEvent){
    if(this.hold?.armed&&['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key)){
      clearTimeout(this.timer);cancelAnimationFrame(this.settling)
    }
    if(this.hold&&e.key==='Escape')this.close()
    else if(e.key.toLowerCase()==='t'&&!e.repeat)this.toggle()
    else if(!this.visible)return false
    else if(e.key==='Escape')this.close()
    else if(e.key==='Enter'&&!(this.root.getRootNode() as ShadowRoot).activeElement?.closest('.navigator'))this.accept(this.candidate)
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight')this.show(this.candidate+(e.key==='ArrowLeft'?-1:1))
    else if(e.key==='Home')this.show(0)
    else if(e.key==='End')this.show(this.rail.childElementCount-1)
    else return false
    e.stopPropagation();e.preventDefault();return true
  }
}
