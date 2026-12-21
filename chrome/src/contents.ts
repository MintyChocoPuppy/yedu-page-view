import {el,btn,icon} from './render'
import {mount,type Page} from './pages'

type Entry={
  key:string;page:number;last:number;level:number;title:string;chapter:number
  parent?:Entry
}
type Location={entries:Entry[];active?:Entry}
const pad=(n:number)=>String(n).padStart(2,'0')
const palette=['#c4a7ff','#80cecc','#edb581','#8dbbf9','#e09dc7','#b9cf84']
const color=(chapter:number)=>palette[chapter%palette.length]
const owner=(key:string)=>key.slice(0,key.lastIndexOf(':'))
const path=(e:Entry)=>{
  const titles=[e.title]
  for(let parent=e.parent;parent;parent=parent.parent)titles.unshift(parent.title)
  return titles.join(' · ')
}

// Build the table of contents from final fragments, never raw offsets. The
// directory, page labels, current section and filmstrip share this one index.
export class Contents{
  readonly tab=btn('toc','章节目录','toc-chip','book')
  readonly header=el('div','switcher')
  readonly book=btn('outline-view','按章节查看','switch','book')
  readonly tiles=btn('grid-view','按缩略图查看','switch','overview')
  readonly list=el('nav','outline')
  readonly filter=el('input','filter')
  readonly directory=el('div','directory')
  private label=el('span')
  private entries:Entry[]=[]
  private locations:Location[]=[]
  private pages:Page[]=[]
  private selected=''
  private version=''
  private rows=new Map<string,HTMLElement>()
  private countNotes?:(page:number)=>number
  private sourcePage=-1
  private filtered=''
  constructor(){
    this.book.append('目录');this.tiles.append('书页')
    this.header.append(this.book,this.tiles)
    this.tab.append(this.label)
    this.list.setAttribute('aria-label','章节目录')
    this.filter.type='search';this.filter.placeholder='查找标题';this.filter.autocomplete='off'
    this.filter.setAttribute('aria-label','查找标题')
    this.filter.spellcheck=false
    this.directory.append(this.filter,this.list)
    this.filter.addEventListener('input',()=>{
      this.render(this.sourcePage,false)
      if(this.countNotes)this.markNotes(this.countNotes)
      this.list.scrollTop=0
    })
  }
  build(pages:Page[]){
    const version=pages.map(p=>p.id).join('|')
    if(version===this.version)return
    this.pages=pages;this.version=version
    this.locations=[];this.entries=[];this.filtered=''
    let turn='',chapter=-1
    let stack:Entry[]=[]
    for(const [i,p] of pages.entries()){
      const entries:Entry[]=[]
      for(const f of p.parts){
        const id=owner(f.key)
        if(turn!==id||f.node.classList.contains('user')){
          stack=[];turn=id
        }
        if(f.start===0&&f.node.classList.contains('title')){
          const title=f.node.querySelector('.body')?.textContent?.replace(/\s+/g,' ').trim()
          if(title){
            const level=Number(f.node.dataset.level)||1
            while(stack.length&&stack.at(-1)!.level>=level)stack.pop()
            if(!stack.length)chapter++
            const e:Entry={key:f.key,page:i,last:i,level,title,chapter,parent:stack.at(-1)}
            entries.push(e);this.entries.push(e);stack.push(e)
          }
        }
        for(const e of stack)e.last=i
      }
      const active=entries[0]||stack.at(-1)
      this.locations.push({entries,active})
    }
  }
  get count(){return this.entries.length}
  markNotes(count:(page:number)=>number){
    this.countNotes=count
    for(const entry of this.entries){
      const row=this.rows.get(entry.key)
      if(!row)continue
      let notes=0
      for(let i=entry.page;i<=entry.last;i++)notes+=count(i)
      if(notes)row.dataset.notes=String(notes)
      else delete row.dataset.notes
      row.setAttribute('aria-label',row.title+(notes?' · '+notes+' 张便条':''))
    }
  }
  select(key:string){
    const entry=this.entries.find(e=>e.key===key)
    if(entry)this.selected=entry.key
    return entry
  }
  private current(index:number){
    const here=this.locations[index]
    return here?.entries.find(e=>e.key===this.selected)||here?.active
  }
  update(index:number){
    if(index!==this.sourcePage&&!this.locations[index]?.entries.some(e=>e.key===this.selected))this.selected=''
    this.sourcePage=index
    const entry=this.current(index)
    this.label.textContent=entry?.title||'目录'
    this.tab.title=entry?path(entry)+' · 章节目录':'打开章节目录'
    this.tab.setAttribute('aria-label',this.tab.title)
    this.tab.style.setProperty('--section',entry?color(entry.chapter):'var(--accent)')
    return entry
  }
  decorate(t:HTMLElement,index:number){
    const here=this.locations[index],entry=here?.active
    const text=here?.entries.length?here.entries.map(e=>e.title).join(' · '):entry?path(entry):''
    t.title='第 '+(index+1)+' 页'+(text?'  ·  '+text:'')
    t.setAttribute('aria-label',t.title)
    if(entry){
      t.dataset.chapter=String(entry.chapter+1)
      t.style.setProperty('--section',color(entry.chapter))
    }else{
      delete t.dataset.chapter;t.style.removeProperty('--section')
    }
    if(here?.entries.length)t.dataset.start=String(here.entries[0].level)
    else delete t.dataset.start
  }
  switchView(outline:boolean){
    this.book.setAttribute('aria-pressed',String(outline))
    this.tiles.setAttribute('aria-pressed',String(!outline))
    this.directory.hidden=!outline
  }
  clear(){
    this.filter.value='';this.list.replaceChildren();this.rows.clear();this.filtered=''
  }
  render(index:number,align:boolean){
    const query=this.filter.value.trim().toLocaleLowerCase()
    const key=this.version+'#'+query
    if(this.filtered!==key){
      this.filtered=key;this.rows.clear()
      const fragment=document.createDocumentFragment()
      for(const entry of this.entries){
        if(query&&!entry.title.toLocaleLowerCase().includes(query))continue
        const row=el('button','outline-item')
        row.type='button';row.dataset.section=entry.key;row.dataset.level=String(entry.level)
        row.dataset.page=String(entry.page+1)
        row.style.setProperty('--section',color(entry.chapter))
        let depth=0
        for(let p=entry.parent;p;p=p.parent)depth++
        row.style.setProperty('--depth',String(Math.min(depth,4)))
        if(!depth)row.classList.add('branch')
        row.title=path(entry)+' · 第 '+(entry.page+1)+' 页'
        row.setAttribute('aria-label',row.title)
        const badge=el('span','outline-page',pad(entry.page+1))
        if(!depth&&entry.last>entry.page)badge.append(el('small','',' – '+pad(entry.last+1)))
        const cue=el('span','outline-marker')
        cue.setAttribute('aria-hidden','true')
        if(!depth){
          const mini=el('div','mini-page');mini.inert=true
          mount(this.pages[entry.page],mini,true)
          cue.append(mini)
        }
        row.append(cue,el('span','outline-name',entry.title),badge)
        this.rows.set(entry.key,row);fragment.append(row)
      }
      if(!this.rows.size){
        const msg=el('div','no-heading')
        msg.append(icon('book'),el('b','',query?'没有匹配的标题':'这段内容还没有标题'),el('span','',query?'试试更短的关键词':'可切换到「书页」，按缩略图定位。'))
        fragment.append(msg)
      }
      this.list.replaceChildren(fragment)
    }
    const here=this.current(index)
    const active=here&&this.rows.get(here.key)
    for(const n of this.rows.values())n.setAttribute('aria-current',String(n===active))
    if(align&&active)active.scrollIntoView({block:'center',behavior:'instant' as ScrollBehavior})
    return active
  }
}
