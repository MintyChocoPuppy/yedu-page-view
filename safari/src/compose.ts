import {btn,el} from './render'
import {composer,composerForm} from './source'
import type {NativeLayer} from './layer'
import type {Intent,AskMode} from './notes'
import {draftPath} from './notes'

const textarea=(el:HTMLElement):el is HTMLTextAreaElement|HTMLInputElement=>
  el instanceof HTMLTextAreaElement||el instanceof HTMLInputElement
const content=(el:HTMLElement)=>textarea(el)?el.value:el.innerText||el.textContent||''
const hasText=(el:HTMLElement)=>!!content(el).replace(/[\u200b\ufeff]/g,'').trim()

// Quoted text is always part of the visible editable draft. Never patch the
// application's private state, press Send, or silently replace a user's text.
function appendText(el:HTMLElement,fragment:string){
  const old=content(el)
  const added=(hasText(el)?' ':'')+fragment
  el.focus({preventScroll:true})
  if(textarea(el)){
    el.setRangeText(added,el.value.length,el.value.length,'end')
    el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:added}))
  }else if(el.isContentEditable){
    const s=document.getSelection()
    if(!s)return false
    const r=document.createRange()
    const tail=el.querySelector('p:last-child')||el
    r.selectNodeContents(tail)
    if(tail.lastChild?.nodeName==='BR')r.setEndBefore(tail.lastChild)
    r.collapse(false)
    s.removeAllRanges();s.addRange(r)
    // Chromium's editing command cooperates with the native undo stack and
    // ProseMirror input handling. A failed command leaves the editor untouched.
    document.execCommand('insertText',false,added)
  }
  return content(el)!==old&&content(el).includes(fragment.trim())
}
export class Composer{
  private tabs=el('div','ask-tabs')
  private main=btn('ask-main','继续正文，回答排入后续书页','ask-tab','')
  private margin=btn('ask-margin','页边追问，回答留在本页旁边','ask-tab','')
  private info=el('div','ask-info')
  private hint=el('div','ask-hint')
  private insert=btn('insert-quote','将所选原文追加到原生草稿','add-quote','')
  private session?:{editor:HTMLElement;form:HTMLElement;intent:Intent;page:number;signal:AbortController;inserted:boolean;excerpt:string;whileBusy:boolean;submitted:boolean}
  constructor(private layer:NativeLayer,private arm:(intent:Intent,text:string)=>void,private branch=false){
    this.main.append(branch?'返回正文':'继续正文');this.margin.append(branch?'独立分支':'页边追问')
    if(branch){
      this.main.title='切回原对话继续正文，分支草稿留在当前输入框'
      this.main.setAttribute('aria-label',this.main.title)
      this.margin.setAttribute('aria-label','在此独立分支继续追问')
    }
    if(branch||DEMO)this.tabs.append(this.margin,this.main)
    else this.tabs.hidden=true
    this.insert.append('追加引用')
    this.info.append(this.hint,this.insert)
  }
  private refresh(){
    const s=this.session
    if(!s)return
    const {intent,page}=s,side=intent.mode==='margin'
    this.margin.disabled=!intent.anchor.key
    this.margin.setAttribute('aria-pressed',String(side))
    this.main.setAttribute('aria-pressed',String(!side))
    this.margin.textContent=this.branch?'独立分支':intent.parent?'继续追问':'页边追问'
    this.insert.hidden=(!intent.anchor.quote&&(!s.excerpt||!side))||s.inserted||s.whileBusy
    this.insert.textContent=intent.anchor.quote?'追加引用':'引用本页'
    this.insert.title=intent.anchor.quote?'在草稿末尾加入选文':'将本页文字放入可编辑的输入框'
    this.insert.setAttribute('aria-label',this.insert.title)
    const title=side?'附在第 '+page+' 页 · '+(intent.parent?'同一张便条':'正文页码不变'):'续写正文 · 从末页继续'
    const detail=s.whileBusy?'可在原生输入框停止生成或准备草稿':intent.anchor.quote?(s.inserted?'已引入选文，可编辑':'已有草稿，按需追加')+' · '+intent.anchor.quote:
      s.inserted?'已把本页文字加入草稿，发送前可编辑':
      this.branch?draftPath(location.pathname)?'首次发送后保存便条 · 发送前请勿刷新':'仅在当前分支发送，正文页码保持不变':
      side?'本地预设问答，仅演示便条，不会创建真实分支':'新问答会排入正文，生成时可回翻'
    this.hint.replaceChildren(el('b','',title),el('small','',detail))
    this.hint.title=detail
    this.info.dataset.mode=intent.mode
  }
  busy(value:boolean){
    const s=this.session
    if(s&&s.whileBusy!==value){s.whileBusy=value;this.refresh()}
  }
  change(mode:AskMode){
    const s=this.session
    if(!s||this.branch&&mode!=='margin'||mode==='margin'&&!s.intent.anchor.key)return
    s.intent.mode=mode
    this.refresh()
    s.editor.focus({preventScroll:true})
  }
  insertQuote(){
    const s=this.session
    if(!s||s.inserted||s.whileBusy)return
    const quote=(s.intent.anchor.quote||s.excerpt).replace(/\s+/g,' ').trim()
    if(!quote)return
    const text='关于「'+quote+'」，'
    s.inserted=content(s.editor).includes(text)||appendText(s.editor,text)
    this.refresh()
    if(!s.inserted){
      this.hint.replaceChildren(el('b','','网页未允许插入选文'),el('small','',quote))
      this.insert.textContent='重试引用'
    }
  }
  get valid(){return !!this.session?.editor.isConnected&&this.layer.valid}
  // The site may clear the editor before inserting the new turn. Returning to
  // the sheet in this interval must not cancel an already submitted request.
  get submitted(){
    const s=this.session
    return !!s&&(s.submitted||!s.editor.isConnected||!hasText(s.editor))
  }
  open(intent:Intent,page:number,excerpt:string,whileBusy:boolean){
    const editor=composer(),form=editor&&composerForm(editor)
    if(!editor||!form||this.session)return false
    const abort=new AbortController(),options={capture:true,signal:abort.signal}
    this.session={editor,form,intent,page,signal:abort,inserted:false,excerpt,whileBusy,submitted:false}
    this.insert.textContent='追加引用'
    this.refresh()
    if(!this.layer.open({source:form,kind:'action',key:'composer'},page,{editor,tabs:this.tabs,info:this.info})){
      this.close()
      return false
    }
    const queue=()=>{
      if(!this.session||this.session.whileBusy||!hasText(editor))return
      this.arm({...this.session.intent},content(editor).trim())
    }
    form.addEventListener('submit',()=>{
      if(this.session&&!this.session.whileBusy)this.session.submitted=true
      queue()
    },options)
    form.addEventListener('click',event=>{
      const action=event.target instanceof Element?event.target.closest('button,[role=button]'):null
      if(!action||action.matches('[disabled],[aria-disabled=true],[data-testid=stop-button],[aria-label*="停止"]'))return
      if(action.matches('[type=submit],[data-testid="send-button"],[aria-label="发送"],[aria-label="发送消息"],[aria-label^="Send" i]'))queue()
    },options)
    form.addEventListener('keydown',event=>{
      if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.keyCode===229||event.altKey)return
      if(event.target instanceof Node&&editor.contains(event.target))queue()
    },options)
    if(intent.anchor.quote&&!hasText(editor))this.insertQuote()
    return true
  }
  close(){
    this.session?.signal.abort()
    this.session=undefined
    this.hint.replaceChildren();this.hint.title=''
  }
}

export type PickedText={key:string;text:string;offset:number;page:number}
export class SelectionTools{
  readonly bar=el('div','selection-tools')
  private picked?:PickedText
  private raf=0
  constructor(private shadow:ShadowRoot,private body:HTMLElement,private allowed:()=>boolean,signal:AbortSignal,private focus:(page?:number)=>void){
    const ask=btn('quote-ask','引用选中的文字追问','pick-action','ask')
    const note=btn('quote-note','给选中文字写便条','pick-action','note')
    ask.append('选文追问');note.append('写便条')
    this.bar.hidden=true;this.bar.append(ask,note)
    this.bar.addEventListener('pointerdown',e=>e.preventDefault())
    const update=()=>{
      if(this.raf||signal.aborted)return
      this.raf=requestAnimationFrame(()=>{this.raf=0;this.read()})
    }
    document.addEventListener('selectionchange',update,{signal})
    body.addEventListener('pointerup',update,{signal})
    window.addEventListener('resize',update,{signal})
    signal.addEventListener('abort',()=>cancelAnimationFrame(this.raf))
  }
  private selection(){
    const root=this.shadow as ShadowRoot&{getSelection?:()=>Selection|null}
    return root.getSelection?.()||window.getSelection()
  }
  private read(){
    const s=this.selection()
    if(!this.allowed()||!s||!s.rangeCount||s.isCollapsed){this.reset();return}
    const r=s.getRangeAt(0)
    if(!this.body.contains(r.startContainer)||!this.body.contains(r.endContainer)){this.reset();return}
    const el=r.startContainer instanceof Element?r.startContainer:r.startContainer.parentElement
    const piece=el?.closest<HTMLElement>('.piece')
    const book=piece?.closest<HTMLElement>('.folio-page,.preview-page')
    if(!book?.dataset.page||!book.contains(r.endContainer)||book.closest('.leaf,.map,.sheet,.track')){this.reset();return}
    const page=Number(book.dataset.page)-1
    const body=piece?.querySelector('.body')
    const text=s.toString().trim()
    if(!piece?.dataset.key||!body||!body.contains(r.startContainer)||!text){this.reset();return}
    const prefix=document.createRange()
    prefix.selectNodeContents(body);prefix.setEnd(r.startContainer,r.startOffset)
    this.picked={key:piece.dataset.key,text,offset:prefix.toString().length,page}
    this.focus(page)
    const box=r.getBoundingClientRect()
    const left=Math.max(104,Math.min(innerWidth-104,box.left+box.width/2))
    const top=box.top>=60?box.top-50:Math.min(innerHeight-50,box.bottom+8)
    Object.assign(this.bar.style,{left:left+'px',top:top+'px'})
    this.bar.hidden=false
  }
  take(){
    const value=this.picked
    if(value)this.selection()?.removeAllRanges()
    this.reset();return value
  }
  reset(){if(this.picked)this.focus();this.picked=undefined;this.bar.hidden=true}
}
