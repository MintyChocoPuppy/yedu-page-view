import {btn,el} from './render'

type Hold={id:number;start:number;y:number;base:number;from:HTMLElement;drag:boolean}
type Choices={current:()=>number;choose:(i:number)=>void;populate:(i:number)=>void;signal:AbortSignal}

// One rail for both locating pages and previewing a destination. Until release
// the main spread, the reading position and the note anchor remain unchanged.
export class Ribbon{
  readonly film=el('section','film')
  readonly orb=btn('dock','收起输入框，长按预览书页','chat-orb','')
  private caption=el('div','film-label')
  private hold?:Hold
  private candidate=0
  private timer=0
  private suppress=0
  private step=55
  private strip=btn('strip','展开或收起缩略图带','ic','strip')
  private source?:HTMLElement
  private painted=new Set<HTMLElement>()
  constructor(private root:HTMLElement,private rail:HTMLElement,nav:HTMLElement,private dock:HTMLElement,private choices:Choices){
    const icon=document.createElementNS('http://www.w3.org/2000/svg','svg')
    icon.setAttribute('viewBox','0 0 32 32');icon.setAttribute('aria-hidden','true')
    for(let i=0;i<6;i++){
      const arm=document.createElementNS(icon.namespaceURI,'path')
      arm.setAttribute('d','M 10.5 19.18 V 10.1 L 18.52 5.47 A 7.35 7.35 0 0 1 29.4 13.3')
      arm.setAttribute('transform','rotate('+i*60+' 16 16)');icon.append(arm)
    }
    this.orb.append(icon)
    // Prefer the current site's own tab icon. A local mark remains usable
    // offline, or if the page doesn't offer a public same-origin favicon.
    if(!DEMO&&location.origin==='https://chatgpt.com'){
      const link=[...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')].find(n=>{
        try{
          const path=new URL(n.href)
          return path.origin===location.origin&&!path.search&&!path.hash&&!n.media.includes('dark')&&
            /^\/(?:cdn\/assets\/)?favicon[-\w]*\.(?:ico|svg|png)$/i.test(path.pathname)
        }catch{return false}
      })
      if(link){
        const img=el('img');img.alt='';img.draggable=false
        img.referrerPolicy='no-referrer'
        img.onload=()=>{if(img.naturalWidth>0)this.orb.replaceChildren(img)}
        img.src=link.href
      }
    }
    this.orb.setAttribute('aria-expanded','true')
    this.orb.oncontextmenu=e=>e.preventDefault()
    dock.prepend(this.orb)
    this.orb.addEventListener('click',e=>{
      e.stopPropagation()
      if(e.detail&&performance.now()<this.suppress)return
      if(!this.film.hidden){this.close();return}
      const closed=dock.classList.toggle('collapsed')
      this.orb.setAttribute('aria-expanded',String(!closed))
      const hint=(closed?'展开':'收起')+'输入框，长按或上滑预览书页'
      this.orb.title=hint;this.orb.setAttribute('aria-label',hint)
      for(const action of dock.querySelectorAll<HTMLElement>('button'))if(action!==this.orb)action.inert=closed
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
    this.film.addEventListener('wheel',e=>{
      if(e.ctrlKey)return
      e.preventDefault();e.stopPropagation()
      const d=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY
      if(d)this.show(this.candidate+Math.sign(d)*Math.min(5,Math.ceil(Math.abs(d)/110)))
    },{passive:false})
    rail.addEventListener('click',e=>{
      e.stopPropagation()
      if(e.detail&&performance.now()<this.suppress)return
      const t=(e.target as Element).closest<HTMLElement>('[data-jump]')
      if(t)this.accept(Number(t.dataset.jump)-1)
    })
    for(const from of [this.orb,rail]){
      from.addEventListener('pointerdown',e=>{
        if(!e.isPrimary||e.button!==0||this.hold||!rail.childElementCount)return
        e.stopPropagation()
        const h=this.hold={id:e.pointerId,start:e.clientX,y:e.clientY,from,base:this.visible?this.candidate:choices.current(),drag:false}
        if(from===this.orb){
          from.setPointerCapture(h.id)
          this.timer=window.setTimeout(()=>{
            if(this.hold===h){this.open(this.orb);this.suppress=performance.now()+600}
          },335)
        }
      })
      from.addEventListener('pointermove',e=>{
        const h=this.hold
        if(!h||h.id!==e.pointerId||from!==h.from)return
        const x=e.clientX-h.start,y=h.y-e.clientY,orb=from===this.orb
        if(!h.drag&&Math.abs(x)<6&&(!orb||y<9))return
        e.preventDefault();e.stopPropagation()
        if(!h.drag){
          clearTimeout(this.timer)
          from.setPointerCapture(h.id)
          if(!this.visible)this.open(from)
          h.drag=true;rail.classList.add('drag')
        }
        const per=orb?Math.max(12,Math.min(36,innerWidth/Math.max(12,rail.childElementCount))):this.step
        this.show(h.base+Math.round(x*(orb?1:-1)/per))
      })
      from.addEventListener('pointerup',e=>{
        const h=this.hold
        if(!h||h.id!==e.pointerId)return
        e.stopPropagation()
        this.clear()
        if(h.drag||this.visible&&from===this.orb&&this.source===from){
          this.suppress=performance.now()+300
          if(h.drag)this.accept(this.candidate)
          else this.source=undefined
        }
      })
      for(const event of ['pointercancel','lostpointercapture'] as const)from.addEventListener(event,e=>{
        if(this.hold?.id===e.pointerId)this.close()
      })
    }
    root.addEventListener('pointerdown',e=>{
      if(this.visible&&e.target instanceof Element&&!e.target.closest('.film,.chat-orb,[data-locator],[data-act=strip],[data-leaf=strip]'))this.close()
    },{capture:true})
    const signal=choices.signal
    window.addEventListener('resize',()=>{if(this.visible)this.show(this.candidate)},{signal})
    window.addEventListener('blur',()=>this.close(),{signal})
    signal.addEventListener('abort',()=>this.close(),{once:true})
  }
  get visible(){return !this.film.hidden}
  toggle(from?:HTMLElement){
    if(this.visible)this.close()
    else this.open(from)
  }
  private open(from?:HTMLElement){
    if(!this.rail.childElementCount)return
    this.source=from;this.film.hidden=false;this.root.classList.add('browsing');this.strip.setAttribute('aria-expanded','true')
    this.show(this.choices.current())
  }
  sync(){if(this.visible)this.show(this.candidate)}
  private show(i:number){
    const cells=this.rail.children,n=cells.length
    if(!n)return this.close()
    i=this.candidate=Math.min(n-1,Math.max(0,i))
    const t=cells[i] as HTMLElement
    if(!t.dataset.v)this.choices.populate(i)
    const stride=n>1?(cells[1] as HTMLElement).offsetLeft-(cells[0] as HTMLElement).offsetLeft:55
    if(stride>0)this.step=stride
    const range=Math.ceil(innerWidth/this.step/2)+2
    for(const v of this.painted){v.removeAttribute('data-preview');v.style.removeProperty('--size')}
    this.painted.clear()
    for(let p=Math.max(0,i-range);p<=Math.min(n-1,i+range);p++){
      const item=cells[p] as HTMLElement
      const d=Math.abs(p-i)
      if(!item.dataset.v)this.choices.populate(p)
      item.style.setProperty('--size',String([1.48,1.14,.98,.84,.76][d]??.72))
      if(!d)item.dataset.preview=''
      this.painted.add(item)
    }
    this.rail.scrollLeft=t.offsetLeft-(this.rail.clientWidth-t.offsetWidth)/2
    this.caption.textContent=t.title||'第 '+(i+1)+' 页'
    this.film.dataset.preview=String(i+1)
  }
  private clear(){
    clearTimeout(this.timer)
    const h=this.hold;this.hold=undefined
    if(h?.from.hasPointerCapture(h.id))h.from.releasePointerCapture(h.id)
    this.rail.classList.remove('drag')
  }
  close(){
    this.clear();this.source=undefined
    this.film.hidden=true;this.root.classList.remove('browsing');this.strip.setAttribute('aria-expanded','false')
  }
  private accept(i:number){this.close();this.choices.choose(i)}
  keyboard(e:KeyboardEvent){
    if(this.hold&&e.key==='Escape'){this.suppress=performance.now()+900;this.close()}
    else if(e.key.toLowerCase()==='t'&&!e.repeat)this.toggle()
    else if(!this.visible)return false
    else if(e.key==='Escape')this.close()
    else if(e.key==='Enter'&&!(this.root.getRootNode() as ShadowRoot).activeElement?.closest('.navigator'))this.accept(this.candidate)
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight')this.show(this.candidate+(e.key==='ArrowLeft'?-1:1))
    else if(e.key==='Home'||e.key==='End')this.show(e.key==='Home'?0:this.rail.childElementCount-1)
    else return false
    e.stopPropagation();e.preventDefault();return true
  }
}
