import {request,cue,clean} from './fork'
import {bookKey,draftPath} from './notes'
import type {Fragment,Page,CardHeight} from './pages'

// Store the identity of the first printed fragment and a short checksum, never
// the text of the book. A numeric page alone is ambiguous in a virtual thread.
export type Place={page:number;flow?:2;bodyHeight?:number;column?:number;key:string;start:number;cue:string;offset?:number;cards?:CardHeight[]}
const fingerprint=(f:Fragment)=>cue(clean(f.node.querySelector('.body')?.textContent||'').slice(0,48))
export function position(pages:Page[],page:number,offset?:number):Place|undefined{
  const f=pages[page]?.parts[0]
  if(!f)return
  return {page,key:cue(f.key),start:f.start,cue:fingerprint(f),offset:offset===undefined?undefined:Math.max(0,Math.round(offset))}
}
export function locate(pages:Page[],at:Place,loose=false){
  // Check the same page first, including repeated text and split paragraphs.
  const first=pages[at.page]?.parts[0]
  if(first&&cue(first.key)===at.key&&first.start===at.start&&(!at.cue||fingerprint(first)===at.cue))return at.page
  let best=-1,score=0
  for(const [i,page] of pages.entries())for(const f of page.parts){
    const same=cue(f.key)===at.key,mark=!!at.cue&&fingerprint(f)===at.cue
    if(!same&&!mark)continue
    if(!loose&&!mark&&at.cue)continue
    if(!mark&&f.start>at.start)continue
    const rank=(mark?8:0)+(same?4:0)+(f.start===at.start?2:0)+
      (same?1/(1+Math.abs(f.start-at.start)):0)+.25/(1+Math.abs(i-at.page))
    if(rank>score){score=rank;best=i}
  }
  return best>=0||!loose?best:Math.min(at.page,pages.length-1)
}
const demoKey=(id:string)=>'folio.place.'+(id||'book')
export async function readPlace(id='',onFailure?:()=>void):Promise<Place|undefined>{
  try{
    if(!bookKey()||draftPath(location.pathname))return
    const reply=DEMO?{ok:true,place:JSON.parse(localStorage.getItem(demoKey(id))||'null')}:await request('place',{id})
    if(!reply?.ok){onFailure?.();return}
    const a=reply.place
    if(a==null)return
    if(a&&Number.isSafeInteger(a.page)&&a.page>=0&&typeof a.key==='string'&&Number.isSafeInteger(a.start)&&typeof a.cue==='string')return a
  }catch{}
  onFailure?.()
}
export function writePlace(at:Place,id=''){
  if(!bookKey()||draftPath(location.pathname))return
  try{
    if(DEMO)localStorage.setItem(demoKey(id),JSON.stringify(at))
    else void request('place',{id,place:at})
  }catch{}
}
export type View={note:string;full:boolean}
export function demoView():View|undefined{
  if(DEMO)try{return JSON.parse(sessionStorage.getItem('folio.view')||'null')}catch{}
}
export function rememberView(view?:View){
  if(!bookKey()||draftPath(location.pathname))return
  if(DEMO){
    try{
      if(view)sessionStorage.setItem('folio.view',JSON.stringify(view))
      else sessionStorage.removeItem('folio.view')
    }catch{}
  }else void request('view',{view})
}
