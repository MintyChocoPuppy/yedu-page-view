import {encode,decode,type Part} from './passive'
import {el,makeBlock} from './render'
import type {Exchange,Destination,Note} from './notes'
import type {Block,Kind} from './source'

export type Shape={kind:Kind;level?:number;diagram?:Block['diagram'];widget?:number;question?:number;body:Part[]}
const kinds=new Set('title text user card quiz question media diagram table list code quote math action'.split(' '))

// Only capture already-sanitized reader fragments from the actual answer.
// Source IDs, editor state, external image addresses and raw markup stay out.
export function shape(b:Block,widget?:number):Shape{
  const body=makeBlock(b).querySelector('.body')!
  return {kind:b.kind,level:b.level,diagram:b.diagram,widget,question:b.quiz?.index,
    body:[...body.childNodes].map(node=>encode(node,false,true))}
}
export function shapeStamp(e:Exchange){return JSON.stringify([e.spans,e.layout])}

// Leave room for keys and branch metadata, dropping rich previews before
// clipping any answer text. Prefer recent rounds when a note is very long.
export function forStorage(exchanges:Exchange[]){
  if(JSON.stringify(exchanges).length<=1800000)return exchanges
  const plain=exchanges.map(({layout,...e})=>({...e}) as Exchange)
  let left=1800000-JSON.stringify(plain).length
  for(let i=plain.length-1;i>=0&&left>0;i--){
    const layout=exchanges[i].layout
    if(!layout)continue
    const cost=JSON.stringify(layout).length+12
    if(left>=cost){plain[i].layout=layout;left-=cost}
  }
  return plain
}

export function recover(e:Exchange,round:number,branch:boolean){
  if(!Array.isArray(e.layout)||!e.layout.length||e.layout.length>2400)return
  try{
    return e.layout.map((r,i)=>{
      if(!kinds.has(r.kind)||!Array.isArray(r.body))throw Error('layout')
      const source=el('div')
      for(const piece of r.body)source.append(decode(piece))
      const b:Block={source,kind:r.kind,key:'saved:'+round+':'+i,level:r.level,diagram:r.diagram,archived:JSON.stringify(r)}
      if(Number.isInteger(r.question))b.quiz={card:source,questions:[],index:r.question!}
      const destination=branch&&Number.isSafeInteger(r.widget)?{round,widget:r.widget!,kind:r.kind}:undefined
      if(destination)b.target=source
      return {block:b,destination}
    })
  }catch{return}
}

// Legacy records contain UTF-16 offsets. Split by those offsets BEFORE
// collapsing artificial whitespace produced by the old innerText export.
export function legacyText(s:string){
  return s.replace(/\r\n?/g,'\n').replace(/[ \t]+\n/g,'\n').replace(/\n(?:[ \t]*\n){2,}/g,'\n\n').trim()
}
export function renderArchive(a:HTMLElement,n:Note,i:number,empty:string,links?:Map<string,Destination>){
  const e=n.exchanges[i],rows=recover(e,i,!!n.branch)
  const box=el('div','saved-answer')
  if(rows){
    box.classList.add('formatted')
    for(const {block,destination} of rows){
      const piece=makeBlock(block)
      if(piece.dataset.open){
        if(destination&&links){
          links.set(block.key,destination)
          piece.title='在分支中打开原组件'
          piece.setAttribute('aria-label',piece.title)
        }else{
          for(const attr of ['role','data-open','tabindex','title'])piece.removeAttribute(attr)
          piece.querySelector('.open-label')?.remove()
        }
      }
      box.append(piece)
    }
  }else if(!e.answer)box.textContent=empty
  else{
    const spans=e.spans||[]
    let at=0
    const text=(value:string,cl='')=>{
      const cleaned=legacyText(value)
      if(cleaned)box.append(el('div',cl,cleaned))
    }
    for(const s of spans){
      if(s.from<at||s.to>e.answer.length||s.to<=s.from)continue
      text(e.answer.slice(at,s.from))
      const part=e.answer.slice(s.from,s.to)
      if(s.kind==='code')box.append(el('pre','legacy-code',part))
      else if(s.kind==='table'&&part.includes('\t')){
        const table=el('table')
        for(const line of legacyText(part).split('\n').filter(Boolean)){
          const row=el('tr')
          for(const v of line.split('\t'))row.append(el('td','',v))
          table.append(row)
        }
        const wrap=el('div','body')
        wrap.append(table);box.append(wrap)
      }else text(part,s.level?'legacy-heading':'')
      at=s.to
    }
    text(e.answer.slice(at))
  }
  a.append(box)
  return !!rows
}
