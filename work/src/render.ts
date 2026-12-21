import type {Block} from './source'

export function el<K extends keyof HTMLElementTagNameMap>(name:K, cl='',text='') {
  const e = document.createElement(name)
  if (cl) e.className=cl
  if (text) e.textContent=text
  return e
}
const svgNS='http://www.w3.org/2000/svg'
const paths:Record<string,string>={
  strip:'M6 5h4v14H6zM14 5h4v14h-4zM2 7v10M22 7v10',
  plus:'M5 12h14M12 5v14',
  exit:'M6 6l12 12M18 6 6 18', prev:'M15 5l-7 7 7 7', next:'M9 5l7 7-7 7',
  overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  book:'M12 6C9 4 6 4 2 4v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2Zm0 0v15',
  latest:'m5 9 7 7 7-7M12 16V3M5 21h14', home:'M5 15l7-7 7 7M12 8v13M5 3h14',
  ask:'M15 5l4 4M4 20l4-1L21 6l-3-3L5 16l-1 4ZM13 20h7',
  open:'M5 19 19 5M6 5h13v13', resume:'M10 5 3 12l7 7M3 12h12a5 5 0 0 0 5-5V4',
  chevron:'M4 12h16M13 5l7 7-7 7', note:'M5 3h14v13l-5 5H5zM14 21v-5h5M9 8h6M9 12h4',
  zoom:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M7 10h6m-3-3v6'
}
export function icon(id:string){
  const v=document.createElementNS(svgNS,'svg')
  for(const [k,s] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))v.setAttribute(k,s)
  const p=document.createElementNS(svgNS,'path');p.setAttribute('d',paths[id]||paths.open);v.append(p)
  return v
}
export function btn(act:string, label:string, cls='ic', glyph=act){
  const b=el('button',cls);b.type='button';b.dataset.act=act;b.title=label;b.setAttribute('aria-label',label)
  if(glyph)b.append(icon(glyph))
  return b
}

// The reading layer has no executable page markup. Only text, passive formatting and
// a bounded SVG vocabulary pass through. Interactive events stay on the real page.
const htmlTags=new Set('b i em strong cite sub sup mark small u del s kbd br hr blockquote pre code ol ul li dl dt dd p span div table thead tbody tfoot tr th td caption figure figcaption h1 h2 h3 h4 h5 h6 details summary'.split(' '))
const svgTags=new Set('svg g path rect circle ellipse text tspan polyline polygon line'.split(' '))
const svgAttrs=new Set('d x y dy dx cx cy r rx ry width height text-anchor dominant-baseline font-size font-weight viewBox x1 x2 y1 y2 transform stroke-width stroke-linecap stroke-linejoin stroke-dasharray opacity fill-opacity fill stroke points preserveAspectRatio'.split(' '))
const components=new Set('box title text caption label list list-item table table-cell table-row row col grid grid-item divider segmented-control segmented-control-option radio-group radio button icon image card'.split(' '))
const hiddenSel='script,style,noscript,template,object,embed,link,meta,audio,source,track,form[hidden],.sr-only,[hidden],[inert],.katex-html[aria-hidden=true],annotation,annotation-xml,[data-d-component="loading-block"]'
const svgCopy=(s:Element):SVGElement|null=>{
  if(!svgTags.has(s.localName))return null
  const d=document.createElementNS(svgNS,s.localName)
  if(s.getAttribute('data-d-component')==='icon')d.dataset.k='icon'
  for(const a of s.attributes)if(svgAttrs.has(a.name)&&!/(url\s*\(|[<>]|\\)/i.test(a.value))d.setAttribute(a.name,a.value)
  if(s.localName==='svg'&&!s.hasAttribute('viewBox')){
    const w=Number(s.getAttribute('width')),h=Number(s.getAttribute('height'))
    if(w>0&&h>0)d.setAttribute('viewBox','0 0 '+w+' '+h)
  }
  for(const c of s.childNodes){
    if(c instanceof Element){const sub=svgCopy(c);if(sub)d.append(sub)}
    else if(c.nodeType===3)d.append(c.textContent||'')
  }
  return d
}
// Only pass layout tokens used by the diagram reader. Never inherit arbitrary
// source HTML, CSS variables, event handlers or URL-bearing style declarations.
function diagramTokens(n:HTMLElement,d:HTMLElement){
  const align=n.getAttribute('data-d-align')||''
  const justify=n.getAttribute('data-d-justify')||''
  if(align==='center'||align==='end')d.dataset.align=align
  if(['center','end','start','between'].includes(justify))d.dataset.justify=justify
  if(n.hasAttribute('data-d-has-border'))d.dataset.edge=''
  if(n.hasAttribute('data-d-has-width')){
    const width=n.style.width
    if(/^(?:[1-9]\d?|100)(?:\.\d{1,3})?%$/.test(width))d.style.width=width
    else d.dataset.sized=''
  }
  const color=n.style.getPropertyValue('--smoothing-background-color').trim()
  if(/^#[0-9a-f]{6}$/i.test(color))d.style.backgroundColor=color
  if(color)d.dataset.fill=''
  const literal=n.style.color
  if(/^rgb\(\d+, \d+, \d+\)$/.test(literal))d.style.color=literal
  if(literal.includes('danger'))d.dataset.tone='danger'
  else if(literal.includes('success'))d.dataset.tone='success'
  else if(literal.includes('accent')||literal.includes('link'))d.dataset.tone='accent'
  if(n.getAttribute('data-d-weight')==='medium')d.dataset.weight='medium'
  if(n.getAttribute('data-d-component')==='grid'){
    const count=Number(/^repeat\((\d+),/.exec(n.style.gridTemplateColumns)?.[1])||n.children.length
    d.style.setProperty('--columns',String(Math.min(4,Math.max(1,count))))
  }
}
function copy(n:Node,diagram=false):Node|null{
  if(n.nodeType===3)return document.createTextNode(n.textContent??'')
  if(!(n instanceof Element)||n.matches(hiddenSel))return null
  const name=n.localName,k=n.getAttribute('data-d-component')||''
  if(n instanceof HTMLElement&&(n.style.display==='none'||n.style.visibility==='hidden'))return null
  if(k==='favicon')return null
  // ChatGPT puts the site's favicon inside the source badge. Never let
  // that decoration inherit full-width figure styles or enter the cache.
  if(k==='popover-trigger'&&n.hasAttribute('data-d-inline')){
    const badge=n.querySelector('[data-d-component="badge"]')
    if(badge?.querySelector('[data-d-component="favicon"]')){
      const text=copy(badge)?.textContent?.trim()
      return el('span','source-ref',text||'来源')
    }
  }
  if(name==='svg')return svgCopy(n)
  if(name==='img'){
    const i=n as HTMLImageElement
    const src=i.currentSrc||i.src
    if(!/^(?:data:image\/(?:png|webp|gif|svg\+xml|jpeg|avif)[;,]|blob:|https:\/\/)/i.test(src)||(!i.naturalWidth&&/^https:/.test(src)))return el('span','placeholder',i.alt||'原图')
    const c=el('img');c.alt=i.alt;c.decoding='async';c.referrerPolicy='no-referrer'
    if(diagram&&k==='svg'){
      c.dataset.k='svg'
      if(i.nextElementSibling?.matches('[data-d-component="grid"]')||i.naturalWidth>4*i.naturalHeight)c.dataset.connector=''
    }
    if(i.naturalWidth&&i.naturalHeight)c.style.aspectRatio=i.naturalWidth+' / '+i.naturalHeight
    c.src=src
    return c
  }
  if(['canvas','iframe','video'].includes(name))return el('div','placeholder',n.getAttribute('title')||'点击展开原组件')
  const role=n.getAttribute('role')
  if(role==='slider'||n.matches('input[type=range]')){
    const min=Number(n.getAttribute('aria-valuemin')??n.getAttribute('min')??0)
    const max=Number(n.getAttribute('aria-valuemax')??n.getAttribute('max')??100)
    const val=Number(n.getAttribute('aria-valuenow')??(n as HTMLInputElement).value??min)
    const track=el('div','range');const fill=el('i')
    fill.style.width=Math.max(0,Math.min(100,(val-min)/Math.max(1,max-min)*100))+'%'
    track.append(fill);return track
  }
  if(n.matches('input:not([type=radio]),textarea,select,button[aria-label="共享"],button[aria-label="分享图像"],button[aria-label="添加到收藏夹"]'))return null
  if(n.matches('math')){
    const txt=n.querySelector('annotation')?.textContent||n.textContent
    return el('code','formula',txt||'公式')
  }
  const d=el((htmlTags.has(name)?name:'span') as keyof HTMLElementTagNameMap)
  if(name==='details'&&n.hasAttribute('open'))d.setAttribute('open','')
  if(k&&components.has(k))d.dataset.k=k
  if(diagram&&n instanceof HTMLElement)diagramTokens(n,d)
  if(name==='a')d.classList.add('link')
  if(n.hasAttribute('data-mode')||n.matches('button[aria-pressed]')||k==='segmented-control-option')d.classList.add('pill')
  if(n.matches('[aria-pressed=true],[aria-checked=true],[data-state=checked],[data-state=on],[data-active=true]')||n instanceof HTMLInputElement&&n.checked)d.classList.add('chosen')
  if(role==='radiogroup')d.classList.add('options')
  if(role==='radio'||n.matches('input[type=radio]'))d.classList.add('choice')
  if(n.matches('[data-feedback]'))d.classList.add('feedback')
  if(n.getAttribute('dir')==='rtl')d.dir='rtl'
  if(n.matches('th,td'))for(const a of ['colspan','rowspan'])if(n.hasAttribute(a))d.setAttribute(a,n.getAttribute(a)!)
  if(name==='ol'&&n.hasAttribute('start'))d.setAttribute('start',n.getAttribute('start')!)
  for(const c of n.childNodes){const sub=copy(c,diagram);if(sub)d.append(sub)}
  if(!d.hasChildNodes()&&role==='radio'&&!n.hasAttribute('aria-labelledby'))d.textContent=n.getAttribute('aria-label')||''
  return d
}
export const nativeLabel=(b:Block)=>{
  if(b.kind==='question')return '展开第 '+((b.quiz?.index??0)+1)+' 题'
  if(b.kind==='quiz')return '打开整组练习'
  if(b.kind==='action')return b.quiz?'展开练习与计分':'展开原操作'
  if(b.kind==='code')return '查看原代码'
  if(b.kind==='table')return '查看完整表格'
  if(b.kind==='diagram')return b.diagram==='flow'?'展开完整流程图':b.diagram==='grid'?'展开整组图卡':'展开图解与图例'
  if(b.kind==='media')return '查看原图'
  if(b.kind==='card')return '展开互动'
  return '打开原文'
}
export function stamp(b:Block){
  const n=b.source
  if(b.archived!==undefined)return 'archive|'+b.level+'|'+b.archived
  const bits=[b.kind,b.diagram||'',String(b.level||''),String(b.quiz?.index??''),b.label||'',n.textContent||'']
  if(b.target||b.diagram)for(const c of n.querySelectorAll('svg,[data-d-component],canvas,iframe')){
    bits.push(c.localName,c.getAttribute('data-d-component')||'',c.getAttribute('viewBox')||'',
      c.getAttribute('width')||'',c.getAttribute('height')||'',String(c.hasAttribute('hidden')))
  }
  for (const c of [n,...n.querySelectorAll('img,[aria-checked],[aria-selected],[aria-pressed],[aria-valuenow],input,[data-state],[data-feedback]')]){
    if(c instanceof HTMLImageElement){const url=c.currentSrc||c.src;bits.push(url.length+' '+url.slice(-50)+' '+c.naturalWidth)}
    else if(c instanceof HTMLInputElement)bits.push(c.value,String(c.checked))
    else bits.push(c.getAttribute('aria-pressed')||'',c.getAttribute('aria-checked')||'',c.getAttribute('aria-selected')||'',c.getAttribute('aria-valuenow')||'',c.getAttribute('data-state')||'',String(c.hasAttribute('hidden')))
  }
  return bits.join('|')
}
export function makeBlock(b:Block){
  const box=el('div','piece '+b.kind)
  box.dataset.key=b.key
  const body=el('div','body')
  if(b.diagram)box.dataset.diagram=b.diagram
  if(b.archived!==undefined)body.append(...[...b.source.childNodes].map(c=>c.cloneNode(true)))
  else {
    const content=copy(b.source,!!b.diagram)
    if(content)body.append(content)
  }
  if(!body.textContent?.trim()&&!body.querySelector('svg,img,hr,.range'))body.textContent=b.label||nativeLabel(b)
  if(b.kind==='title')box.dataset.level=String(b.level||2)
  box.append(body)
  if(b.target||['action','card','question','media','quiz','code','table','math'].includes(b.kind)||b.source.querySelector('a,button,iframe,video,canvas,input,[role=slider]')){
    markAsOpen(box,b)
  }
  return box
}
export function markAsOpen(box:HTMLElement,b:Block){
  if(box.dataset.open)return
  box.dataset.open=b.key
  if(DEMO)box.dataset.origin=b.source.id==='demo-harmonic'?'demo-frequency':b.source.closest<HTMLElement>('#demo-quiz,#demo-diagram,#demo-frequency')?.id||b.source.id
  box.tabIndex=0;box.setAttribute('role','button');box.title=nativeLabel(b)
  if(b.kind==='text'&&box.querySelector('.source-ref')){
    box.title='打开原文查看引用';return
  }
  const foot=el('div','open-label',nativeLabel(b));foot.append(icon('open'));box.append(foot)
}
