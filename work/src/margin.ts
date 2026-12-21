import {el,btn,makeBlock,stamp} from './render'
import {Notebook,summary,type Note,type Anchor} from './notes'
import {renderArchive,shapeStamp} from './archive'
import type {Destination} from './notes'
import type {Block} from './source'

const short=(s:string,max:number)=>s.length>max?s.slice(0,max)+'…':s
export class Margin{
  readonly panel=el('aside','sheet margin')
  readonly edge=btn('page-notes','打开本页便条','note-flag','note')
  readonly list=el('nav','note-index')
  readonly tab=btn('notes-view','查看全部便条','switch','note')
  private head=el('div','sheet-top')
  private label=el('b')
  private prev=btn('note-prev','上一张便条','ic','prev')
  private next=btn('note-next','下一张便条','ic','next')
  private add=btn('new-note','新建一张便条','ic','plus')
  private done=btn('save','保存并收起便条','flat','')
  private quote=el('blockquote','note-quote')
  private text=el('textarea')
  private answers=el('div','note-reply')
  private foot=el('div','note-actions')
  private remove=btn('remove-note','移除本地便条','flat','')
  private ask=btn('continue-note','在本页继续追问','note-continue','ask')
  private read=btn('read-note','便条分页阅读','flat','')
  private connect=btn('open-branch','打开分支原生组件','flat','')
  private sub=el('small','note-state')
  private locate=btn('find-note-page','尝试载入原页','flat','')
  private pendingConfirm=false
  private active?:Note
  private last=''
  private listStamp=''
  private expanded=btn('expand-note','放大或还原便条','ic','open')
  private returning?:HTMLElement
  private cachedBlocks=new Map<string,Block>()
  private links=new Map<string,Destination>()
  destination(key:string){return this.links.get(key)}
  private follow=true
  constructor(private collection:Notebook,private changed:()=>void){
    this.panel.hidden=this.edge.hidden=this.list.hidden=true
    this.panel.setAttribute('aria-label','页边便条')
    this.list.setAttribute('aria-label','全部便条')
    this.tab.append('便条');this.done.append('完成')
    this.text.maxLength=12000;this.text.placeholder='写下这一页的疑问、理解或记忆线索…'
    this.text.setAttribute('aria-label','便条内容')
    this.head.append(this.label,this.prev,this.next,this.add,this.expanded,this.done)
    this.read.append('分页');this.connect.append('原件')
    this.locate.append('载入原页');this.foot.append(this.remove,this.read,this.connect,this.locate,this.ask)
    this.panel.append(this.head,this.quote,this.text,this.answers,this.sub,this.foot)
    this.text.addEventListener('input',()=>{
      const n=this.active
      if(!n||n.type!=='memo')return
      this.pendingConfirm=false
      n.body=this.text.value
      if(n.body.trim()||this.collection.items.has(n.id)){
        this.collection.record(n);this.changed()
      }
      this.refresh()
    })
    this.answers.addEventListener('scroll',()=>{
      this.follow=this.answers.scrollHeight-this.answers.clientHeight-this.answers.scrollTop<48
    })
  }
  get item(){return this.active}
  get visible(){return !this.panel.hidden}
  block(key:string){return this.cachedBlocks.get(key)}
  resize(){
    const zoom=Number(this.panel.getRootNode() instanceof ShadowRoot?
      ((this.panel.getRootNode() as ShadowRoot).host as HTMLElement).style.getPropertyValue('--zoom'):1)||1
    const side=parseFloat(this.panel.parentElement?.style.getPropertyValue('--note-room')||'')||innerWidth/2-196.5*zoom
    this.panel.classList.toggle('compact',side<318)
    this.edge.classList.toggle('inside',side<49)
  }
  mark(index:number){
    const notes=this.collection.at(index)
    this.edge.hidden=!notes.length||this.visible
    this.edge.replaceChildren(el('b','',String(notes.length)))
    const name='第 '+(index+1)+' 页 · '+notes.length+' 张便条'
    this.edge.title=name;this.edge.setAttribute('aria-label',name)
    this.edge.classList.toggle('generating',notes.some(n=>this.collection.active===n))
  }
  open(n:Note){
    if(!this.visible)this.returning=(this.panel.getRootNode() as ShadowRoot).activeElement as HTMLElement||undefined
    this.collection.store.flush()
    this.pendingConfirm=false;this.last='';this.active=n;this.follow=true
    this.panel.hidden=false;this.edge.hidden=true
    this.panel.dataset.type=n.type
    this.panel.dataset.noteId=n.id
    this.quote.hidden=!n.anchor.quote;this.quote.textContent=n.anchor.quote
    this.text.value=n.body;this.text.hidden=n.type!=='memo'
    this.answers.hidden=n.type==='memo'
    this.answers.replaceChildren();this.cachedBlocks.clear()
    this.ask.replaceChildren(el('span','',n.type==='memo'?'本页追问':n.branch||DEMO?'继续追问':'另开分支'))
    this.expanded.title=n.type==='chat'?'分页阅读':'放大或还原便条'
    this.expanded.setAttribute('aria-label',this.expanded.title)
    this.refresh()
    if(n.type==='memo')this.text.focus({preventScroll:true})
    else this.done.focus({preventScroll:true})
  }
  blank(anchor:Anchor){this.open(this.collection.create('memo',anchor))}
  toggleSize(){
    const full=this.panel.classList.toggle('enlarged')
    this.expanded.setAttribute('aria-pressed',String(full))
  }
  cycle(dir:number){
    const n=this.active
    if(!n)return
    const page=this.collection.page(n)??n.anchor.page
    const list=this.collection.at(page)
    if(list.length){
      const i=list.indexOf(n)
      this.open(list[(i<0?0:i+dir+list.length)%list.length])
    }
  }
  close(){
    if(this.panel.hidden)return
    this.collection.store.flush()
    this.active=undefined;this.panel.hidden=true;this.panel.classList.remove('enlarged')
    this.expanded.setAttribute('aria-pressed','false');this.text.value='';this.quote.textContent=''
    this.answers.replaceChildren();this.cachedBlocks.clear();this.links.clear()
    this.returning?.focus({preventScroll:true});this.returning=undefined
  }
  async erase(){
    const n=this.active
    if(!n||this.collection.active===n)return false
    if(!this.pendingConfirm){
      this.pendingConfirm=true;this.refresh();return false
    }
    const ok=await this.collection.erase(n)
    if(ok&&this.active===n)this.close()
    return ok
  }
  refresh(){
    const n=this.active
    if(!n)return
    const i=this.collection.page(n),page=i??n.anchor.page,all=this.collection.at(page)
    const position=all.indexOf(n)
    const pending=n===this.collection.active
    const missing=i===undefined&&this.collection.items.has(n.id)
    this.prev.hidden=this.next.hidden=all.length<2&&position!==-1||!all.length
    this.label.textContent=(missing?'原页未载入':'第 '+(page+1)+' 页')+
      (position>=0&&all.length>1?' · '+(position+1)+'/'+all.length:n.type==='chat'?' · 追问':' · 便条')
    this.add.disabled=missing
    this.ask.disabled=!!this.collection.active||missing&&!n.branch
    this.locate.hidden=!missing||n.anchor.offset===undefined
    this.ask.hidden=!this.locate.hidden&&!n.branch
    this.connect.hidden=!n.branch||missing
    this.read.hidden=missing||n.type==='memo'&&!n.body.trim()
    this.panel.classList.toggle('generating',pending)
    this.remove.disabled=pending||!this.collection.items.has(n.id)
    this.remove.textContent=this.pendingConfirm?(n.type==='memo'?'确认删除':n.branch?'确认解除':'确认移回正文'):n.type==='memo'?'删除便条':n.branch?'解除关联':'移回正文'
    this.sub.textContent=this.pendingConfirm?(n.type==='memo'?'再次点击会删除本机的这张便条。':n.branch?'仅移除本机便条。原生分支聊天继续保留。':'仅移除本机关联，问答会重新参与正文分页。'):
      pending?'正在生成，翻页后仍会继续…':!this.collection.local?'本地存储不可用，本次打开期间保留':
      n.type==='memo'?'自动保存在本机':n.branch?'独立分支 · 点「原件」操作互动组件':'本机保存文字 · 问答也保留在原对话'
    if(n.type!=='chat')return
    if(n.branch&&!this.pendingConfirm&&n.exchanges.some(e=>e.complete&&!e.layout))this.sub.textContent='旧版文字摘录 · 打开「原件」后可恢复可用的格式'
    const parts=n.exchanges.map(e=>n.branch?[]:this.collection.blocks(e))
    const signature=n.exchanges.map((e,i)=>e.question+'|'+e.answer+'|'+shapeStamp(e)+'|'+parts[i].map(b=>stamp(b)+b.source.isConnected).join()).join('|')+pending
    if(signature===this.last)return
    this.last=signature
    const scroll=this.answers.scrollTop
    const content=document.createDocumentFragment()
    this.cachedBlocks.clear();this.links.clear()
    if(n.branch&&!n.exchanges.length)content.append(el('div','room-empty','已连接独立分支。点击「继续追问」开始讨论。'))
    for(const [i,pair] of n.exchanges.entries()){
      const q=el('p','note-question',pair.question)
      const a=el('div','note-answer')
      const live=parts[i].filter(b=>b.source.isConnected)
      const complete=live.length===parts[i].length&&live.length>0
      if(complete){
        for(const b of live){
          this.cachedBlocks.set(b.key,b)
          a.append(makeBlock(b))
        }
      }else{
        const busy=pending&&i===n.exchanges.length-1
        const structured=renderArchive(a,n,i,busy?'等待回复…':'回答尚未载入，可稍后在原对话查看。',this.links)
        if(!structured&&pair.answer&&!busy&&!n.branch)a.append(el('small','fallback-hint','本地文字副本 · 原组件随对话加载'))
      }
      content.append(q,a)
    }
    this.answers.replaceChildren(content)
    this.answers.scrollTop=this.follow?this.answers.scrollHeight:scroll
  }
  renderList(current:number,align:boolean){
    const version=this.collection.version+'#'+current
    if(this.listStamp!==version){
      this.listStamp=version
      const view=document.createDocumentFragment()
      const items=this.collection.ordered().sort((a,b)=>(this.collection.page(a)??1e9)-(this.collection.page(b)??1e9))
      for(const n of items){
        const page=this.collection.page(n),row=el('button','note-row')
        row.type='button';row.dataset.memo=n.id
        row.setAttribute('aria-current',String(page===current))
        const label=el('div','note-row-label')
        label.append(el('b','',n.type==='memo'?'便条':(n.branch?'分支':'追问')+' · '+n.exchanges.length+' 轮'),
          el('span','',page===undefined?'原页待载入':'第 '+(page+1)+' 页'))
        row.append(label)
        if(n.anchor.quote)row.append(el('small','',short(n.anchor.quote,64)))
        row.append(el('span','',short(summary(n).trim()||'空白便条',110)))
        view.append(row)
      }
      if(!items.length){
        const empty=el('div','no-heading')
        empty.append(el('b','','这里会收集你的便条和追问'),el('span','','选择正文中的一段文字，或点左下角便条按钮。'))
        view.append(empty)
      }
      this.list.replaceChildren(view)
    }
    const currentRow=this.list.querySelector<HTMLElement>('[aria-current=true]')
    if(align)currentRow?.scrollIntoView({block:'center',behavior:'instant' as ScrollBehavior})
    return currentRow||this.list.querySelector<HTMLElement>('[data-memo]')||this.tab
  }
  clearList(){this.listStamp='';this.list.replaceChildren()}
}
