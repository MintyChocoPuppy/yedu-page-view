import {btn,el,icon} from './render'
import {quizBoxes,type Block} from './source'

const labels:Partial<Record<Block['kind'],string>>={
  card:'互动组件',question:'原题',quiz:'整组练习',table:'完整表格',media:'原图与媒体',
  code:'代码',math:'公式',action:'原操作',diagram:'完整图解'
}
const clickable='button:enabled,input:enabled,select:enabled,textarea:enabled,a[href],iframe,[tabindex],[contenteditable=true]'
const liveSelector='[data-folio-live][popover]:popover-open'
const px=(n:number)=>n+'px'
type Writing={editor:HTMLElement;tabs:HTMLElement;info:HTMLElement}
function surface(node:HTMLElement){
  for(let n:HTMLElement|null=node;n;n=n.parentElement){
    const bg=getComputedStyle(n).backgroundColor
    if(bg.startsWith('rgb(')||bg.startsWith('color(')&&!bg.includes('/'))return bg
  }
  return getComputedStyle(node).colorScheme==='dark'?'#212121':'white'
}

// The popover itself is the original connected node. No clone, reparenting,
// synthetic pointer forwarding, or transfers of private application state.
// The sheet belongs to this document only, and is removed on all exit paths.
export class NativeLayer{
  readonly shade=el('div','native-shade')
  readonly resume=btn('resume','返回书页','resume','resume')
  private panel=el('section','native-frame')
  private bar=el('div','native-bar')
  private title=el('span','native-kind')
  private steps=el('div','native-steps')
  private prev=btn('question-prev','上一题','ic','prev')
  private next=btn('question-next','下一题','ic','next')
  private counter=el('span','native-counter')
  private state?:{
    target:HTMLElement;gap:HTMLElement;sheet:CSSStyleSheet;listener:AbortController
    resize:ResizeObserver; originalScroll:number; questions:HTMLElement[]; index:number
    origin:Element|null;commandTop?:number;marked?:HTMLElement
    scroller:HTMLElement|null;top:number;width:number;height:number;writing?:Writing
  }
  constructor(private shadow:ShadowRoot,private stage:HTMLElement,private onReturn:()=>void){
    this.shade.hidden=this.resume.hidden=true
    this.panel.setAttribute('role','group');this.panel.setAttribute('aria-label','互动操作')
    this.counter.setAttribute('aria-live','polite')
    this.steps.append(this.prev,this.counter,this.next)
    this.bar.append(this.resume,this.title,this.steps)
    this.panel.append(this.bar)
    this.shade.append(this.panel)
    shadow.append(this.shade)
    this.shade.addEventListener('click',e=>{if(e.target===this.shade&&this.state)this.onReturn()})
    this.shade.addEventListener('wheel',e=>{if(!e.ctrlKey)e.preventDefault()},{passive:false})
  }
  private caption(page:number){
    const label='返回第 '+page+' 页'
    this.resume.hidden=false;this.resume.title=label;this.resume.setAttribute('aria-label',label)
    this.resume.replaceChildren(icon('resume'),label)
  }
  get valid(){
    const s=this.state
    return !!s&&s.target.isConnected&&s.target.matches(':popover-open')&&s.target.parentElement===s.origin
  }
  open(block:Block,page:number,writing?:Writing){
    if(this.state)return false
    const target=block.target??block.source
    if(!target.isConnected||typeof target.showPopover!=='function'||target.hasAttribute('popover')||
      target.matches('dialog,html,body')||target.closest('[inert],dialog[open]'))return false
    const style=getComputedStyle(target),rect=target.getBoundingClientRect()
    const gap=el('div')
    gap.setAttribute('aria-hidden','true');gap.setAttribute('data-folio-gap','');gap.inert=true
    Object.assign(gap.style,{
      pointerEvents:'none',boxSizing:'border-box',visibility:'hidden',overflow:'hidden',overflowAnchor:'none',
      display:style.display==='inline'?'inline-block':'block',margin:style.margin,
      width:px(rect.width||target.offsetWidth),height:px(rect.height||target.offsetHeight),
      flex:style.flex,alignSelf:style.alignSelf,gridArea:style.gridArea
    })
    const sheet=new CSSStyleSheet()
    const listener=new AbortController(),signal=listener.signal
    const resize=new ResizeObserver(()=>this.position())
    const questions=block.quiz?.questions??[]
    const scroller=target.closest<HTMLElement>('.thread-scroll-container,[data-conversation-thread],[data-testid="conversation-thread"]')
    this.state={target,gap,sheet,listener,resize,origin:target.parentElement,writing,
      scroller,top:scroller?.scrollTop??0,width:innerWidth,height:innerHeight,
      originalScroll:target.scrollTop,questions,index:Math.max(0,block.quiz?.index??0)}
    try{
      const backing=surface(target)
      const isReplaced=target.matches('img,video,canvas,iframe')
      const desired=writing?620:Math.max(560,Math.min(736,Math.ceil(rect.width)))
      const rules:Record<string,string>={
        'box-sizing':'border-box',position:'fixed',inset:'auto',top:'calc(50% + 24px)',left:'50%',
        transform:'translate(-50%,-50%)',translate:'none',rotate:'none',scale:'none',
        'transform-origin':'center',margin:'0',transition:'none',animation:'none',
        display:['contents','inline','table','none'].includes(style.display)?'block':style.display,
        width:'min('+desired+'px, calc(100vw - 28px))','max-width':'none','min-width':'0',
        height:target.matches('iframe')?px(Math.max(280,rect.height)):'auto',
        'max-height':'min(73dvh, calc(100dvh - 76px))','min-height':'0',
        'overflow-x':'auto','overflow-y':'auto','overscroll-behavior':'contain','scroll-behavior':'auto',
        'scrollbar-width':'thin','pointer-events':'auto',visibility:'visible',opacity:'1',
        'content-visibility':'visible','clip-path':'none','border-radius':'0 0 19px 19px',
        color:style.color,'background-color':style.backgroundColor,'box-shadow':'none',
        'object-fit':isReplaced?'contain':style.objectFit
      }
      for(const side of ['top','right','bottom','left']){
        rules['border-'+side]=style.getPropertyValue('border-'+side)||'0'
        rules['padding-'+side]=style.getPropertyValue('padding-'+side)
      }
      if(!isReplaced&&['top','right','bottom','left'].every(x=>rules['padding-'+x]==='0px')){
        rules['padding']='14px'
      }
      if(writing)Object.assign(rules,{
        top:'auto',bottom:'clamp(12px, 2.5dvh, 32px)',transform:'translateX(-50%)',
        'max-height':'min(60dvh, calc(100dvh - 152px))',
        'overflow-x':'visible','overflow-y':'visible'
      })
      sheet.replaceSync(liveSelector+'{}'+liveSelector+'::backdrop{background:transparent!important;pointer-events:none!important}'+
        liveSelector+' [data-folio-question]{outline:2px solid #a987e4!important;outline-offset:-2px!important;border-radius:12px}'+
        (writing?liveSelector+' :is([contenteditable="true"],textarea){max-height:min(32dvh,260px)!important;overflow-y:auto!important}'+
        'body>:is([data-radix-popper-content-wrapper],[role=menu],[role=listbox],[role=dialog]),body>div:has(>[data-radix-popper-content-wrapper]){z-index:2147483647!important}':''))
      const rule=(sheet.cssRules[0] as CSSStyleRule).style
      for(const [k,v] of Object.entries(rules))rule.setProperty(k,v,'important')
      document.adoptedStyleSheets.push(sheet)
      this.bar.prepend(this.resume);this.caption(page)
      this.title.textContent=block.diagram==='flow'?'完整流程图':labels[block.kind]||'原文'
      this.title.hidden=questions.length>0||!!writing
      this.steps.hidden=!questions.length
      this.panel.classList.toggle('writing',!!writing)
      if(writing){
        this.bar.append(writing.tabs);this.panel.append(writing.info)
        this.panel.setAttribute('aria-label','向 ChatGPT 提问')
      }else this.panel.setAttribute('aria-label','互动操作')
      this.panel.style.backgroundColor=backing
      // Keep the ChatGPT scroll row the same size while its child is in the top layer.
      if(rect.height>0&&style.position!=='absolute'&&style.position!=='fixed')target.before(gap)
      target.setAttribute('data-folio-live','')
      target.setAttribute('popover','manual')
      target.showPopover()
      if(!this.valid)throw new Error('Popover was cancelled')
      this.shade.hidden=false
      this.stage.inert=true
      const note=writing&&!this.stage.querySelector('.leaf')&&this.stage.querySelector<HTMLElement>(':scope>.branch-sheet')
      if(note){note.classList.add('composing');resize.observe(note)}
      this.shade.classList.toggle('by-note',!!note)
      this.position()
      resize.observe(target)
      window.addEventListener('resize',()=>this.position(),{signal})
      if(SAFARI&&writing&&window.visualViewport){
        const adjust=()=>{
          const v=window.visualViewport!
          if(!this.state||v.scale!==1)return
          const inset=Math.max(0,innerHeight-v.height-v.offsetTop)
          rule.setProperty('bottom',px(Math.round(inset+Math.min(56,Math.max(12,v.height*.07)))),'important')
          rule.setProperty('max-height',px(Math.max(70,v.height-145)),'important')
          ;(sheet.cssRules[3] as CSSStyleRule)?.style?.setProperty('max-height',px(Math.max(48,Math.min(210,v.height-192))),'important')
          this.position()
        }
        window.visualViewport.addEventListener('resize',adjust,{signal})
        window.visualViewport.addEventListener('scroll',adjust,{signal})
        adjust()
      }
      target.addEventListener('scroll',()=>this.scrolled(),{signal,passive:true})
      target.addEventListener('toggle',()=>{if(!this.valid&&this.state)this.onReturn()},{signal})
      ;(writing?.editor||this.resume).focus({preventScroll:true})
      if(questions.length&&block.quiz!.index>=0)this.seek(block.quiz!.index)
      else{
        target.scrollTop=block.kind==='action'||(questions.length&&block.kind==='text')?target.scrollHeight:0
        this.scrolled()
      }
      return true
    }catch{
      this.close()
      return false
    }
  }
  private position(){
    if(!this.valid)return
    const s=this.state!
    const note=this.stage.querySelector<HTMLElement>(':scope>.branch-sheet.composing')
    if(note){
      const rect=note.getBoundingClientRect()
      const rule=(s.sheet.cssRules[0] as CSSStyleRule).style
      const visible=window.visualViewport
      const inset=SAFARI&&visible?.scale===1?Math.max(0,innerHeight-visible.height-visible.offsetTop):0
      rule.setProperty('width',px(rect.width-4),'important')
      rule.setProperty('left',px(rect.left+rect.width/2),'important')
      rule.setProperty('bottom',px(Math.ceil(Math.max(inset+9,innerHeight-rect.bottom+2))),'important')
    }
    const r=s.target.getBoundingClientRect()
    if(note)note.style.setProperty('--writer',px(Math.ceil(r.height+98)))
    const header=s.writing?96:48
    Object.assign(this.panel.style,{left:px(r.left),top:px(r.top-header),width:px(r.width),height:px(r.height+header)})
    if(s.width!==innerWidth||s.height!==innerHeight){
      s.width=innerWidth;s.height=innerHeight
      if(s.questions.length)this.seek(s.index)
    }
  }
  private boxes(){
    const s=this.state!
    if(s.questions.some(q=>!s.target.contains(q)))s.questions=quizBoxes(s.target)
    return s.questions
  }
  private indicate(index:number){
    const s=this.state!,count=s.questions.length
    if(s.marked!==s.questions[index]){s.marked?.removeAttribute('data-folio-question');s.marked=undefined}
    if(!count){this.steps.hidden=true;this.title.hidden=false;return}
    s.index=Math.max(0,Math.min(index,count-1))
    if(!s.marked){
      s.marked=s.questions[s.index]
      s.marked.setAttribute('data-folio-question',String(s.index+1))
    }
    this.prev.disabled=s.index===0;this.next.disabled=s.index===count-1
    this.counter.textContent=(s.index+1)+' / '+count
    this.counter.setAttribute('aria-label','第 '+(s.index+1)+' 题，共 '+count+' 题')
  }
  private scrolled(){
    const s=this.state
    if(!s?.questions.length)return
    if(s.width!==innerWidth||s.height!==innerHeight){this.position();return}
    const list=this.boxes()
    // On a tall display, the last two targets can have exactly the same
    // scrollTop. Never let a scroll event override an explicit question jump.
    if(s.commandTop!==undefined&&Math.abs(s.target.scrollTop-s.commandTop)<1.1){
      this.indicate(s.index);return
    }
    s.commandTop=undefined
    const r=s.target.getBoundingClientRect()
    let which=0
    for(let i=0;i<list.length;i++){
      if(list[i].getBoundingClientRect().top<=r.top+Math.min(90,r.height*.2))which=i
    }
    if(s.target.scrollHeight-s.target.scrollTop-s.target.clientHeight<2&&s.target.scrollTop>0)which=list.length-1
    this.indicate(which)
  }
  private seek(index:number){
    const s=this.state!
    const q=this.boxes()[index]
    if(!q)return
    const offset=q.getBoundingClientRect().top-s.target.getBoundingClientRect().top-12
    s.target.scrollTop+=offset
    s.commandTop=s.target.scrollTop
    this.indicate(index)
  }
  step(delta:number){if(this.state)this.seek(this.state.index+delta)}
  keyboard(e:KeyboardEvent){
    const s=this.state
    if(!s||!this.valid)return
    // Nested native dialogs or popovers keep their own Escape and focus behavior.
    if(document.querySelector('dialog[open],[aria-modal="true"]:not([hidden]),:popover-open:not([data-folio-live])')||
      (s.writing&&(s.target.querySelector('[aria-expanded=true][aria-controls][aria-haspopup]')||
        [...document.querySelectorAll('[role=menu]:not([hidden]),[role=listbox]:not([hidden])')].some(n=>n.getClientRects().length))))return
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.onReturn();return}
    if(e.key!=='Tab')return
    const all=[...this.panel.querySelectorAll<HTMLElement>('button'),...s.target.querySelectorAll<HTMLElement>(clickable)]
    if(s.target.matches(clickable))all.push(s.target)
    const enabled=all.filter(n=>n.tabIndex>=0&&!n.matches(':disabled')&&!n.closest('[hidden],[inert]')&&n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden')
    if(!enabled.length)return
    const current=this.shadow.activeElement||document.activeElement
    const i=enabled.findIndex(n=>n===current)
    e.preventDefault();e.stopPropagation()
    enabled[i<0?(e.shiftKey?enabled.length-1:0):(i+(e.shiftKey?-1:1)+enabled.length)%enabled.length].focus()
  }
  close(){
    const s=this.state
    this.state=undefined
    if(s){
      s.listener.abort();s.resize.disconnect()
      const {target,sheet,gap,scroller}=s
      s.marked?.removeAttribute('data-folio-question')
      if(s.writing){
        s.writing.tabs.remove();s.writing.info.remove()
        const note=this.stage.querySelector<HTMLElement>(':scope>.branch-sheet.composing')
        if(note){note.classList.remove('composing');note.style.removeProperty('--writer')}
      }
      if(target.hasAttribute('data-folio-live')){
        if(target.isConnected&&target.matches(':popover-open')){try{target.hidePopover()}catch{}}
        if(target.getAttribute('popover')==='manual')target.removeAttribute('popover')
        target.removeAttribute('data-folio-live')
      }
      gap.remove()
      const index=document.adoptedStyleSheets.indexOf(sheet)
      if(index>=0)document.adoptedStyleSheets.splice(index,1)
      if(target.isConnected)target.scrollTop=s.originalScroll
      if(scroller?.isConnected&&Math.abs(scroller.scrollTop-s.top)<4&&scroller.scrollTop!==s.top)scroller.scrollTop=s.top
    }
    this.shade.hidden=this.resume.hidden=true
    this.stage.inert=false
  }
}
