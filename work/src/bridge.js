// Runs as part of the extension service worker. The only site actions are
// initiated in the visible ChatGPT UI. No cookies, network hooks or API calls.
const scope='folio-branch-1'
const origin='https://chatgpt.com'
const trips=new Map()
const openTabs=new Map()
const ownBoot=new Set()
const journeys=new Map()
const childPattern=/^\/(?:g\/[^/?#]+\/)?c\/((?:local-chatgpt(?:%3a|:))?[a-z0-9_-]{1,180})\/?$/i
const bookAt=path=>typeof path==='string'&&childPattern.exec(path)?.[1]||''
const transient=book=>/^local-chatgpt(?:%3a|:)/i.test(book)
// A never-sent native fork has a local, document-scoped route. No IndexedDB
// row and no parent note can point at that route. No draft text is copied.
const provisional=new Map()
const validId=id=>typeof id==='string'&&/^[A-Za-z0-9-]{8,90}$/.test(id)
const sendTab=async(tab,path,op,fields={})=>{
  if(!Number.isInteger(tab))return null
  try{return await chrome.tabs.sendMessage(tab,{scope,op,path,...fields},{frameId:0})}catch{return null}
}
const approved=(sender,p)=>{
  if(sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.tab||sender.tab.incognito)throw Error('sender')
  // sender.url may retain the document's initial URL after pushState. Prefer
  // the live tab URL and require agreement with the top-frame script.
  const url=new URL(sender.tab.url||sender.url)
  if(url.origin!==origin||!bookAt(url.pathname)||url.pathname!==p)throw Error('path')
  return {tab:sender.tab.id,window:sender.tab.windowId,path:p,book:bookAt(p)}
}
function purgeTrips(){
  const now=Date.now()
  for(const [id,t] of trips)if(t.until<now)trips.delete(id)
}
function noteTransaction(write,callback){
  return database().then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction('notes',write?'readwrite':'readonly')
    const notes=tx.objectStore('notes')
    let result
    const done=value=>{result=value}
    tx.oncomplete=()=>resolve(result)
    tx.onabort=()=>reject(tx.error||Error('conflict'))
    callback(notes,done,tx)
  }))
}
function readRow(key){
  return noteTransaction(false,(s,done)=>{
    const q=Array.isArray(key)?s.get(key):s.index('by-branch').get(key)
    q.onsuccess=()=>done(q.result)
  })
}
// Each place is owned by a book and, optionally, an existing note. A
// branch tab may only address the note linked to its own current URL.
async function accessPlace(c,m){
  const {id,place:p}=m
  if(transient(c.book)||id!==''&&!validId(id))throw Error('id')
  const integer=n=>Number.isSafeInteger(n)&&n>=0
  const mark=v=>typeof v==='string'&&/^[0-9a-z-]{0,32}$/.test(v)
  if(p!==undefined&&(!p||!integer(p.page)||!integer(p.start)||!mark(p.key)||!mark(p.cue)||
      p.offset!==undefined&&!integer(p.offset)))throw Error('position')
  if(p?.column!==undefined&&(!integer(p.column)||p.column>7))throw Error('column')
  if(p?.flow!==undefined&&(p.flow!==2||id!==''||p.bodyHeight!==736))throw Error('flow')
  if(p?.bodyHeight!==undefined&&![652,736].includes(p.bodyHeight))throw Error('height')
  if(p?.cards!==undefined&&(!Array.isArray(p.cards)||p.cards.length>192||
      !p.cards.every(row=>Array.isArray(row)&&row.length===2&&mark(row[0])&&integer(row[1])&&row[1]>0&&row[1]<=736)))throw Error('cards')
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['notes','places'],p?'readwrite':'readonly')
    const notes=tx.objectStore('notes'),places=tx.objectStore('places')
    let read
    const apply=book=>{
      if(p)places.put({book,id,place:{page:p.page,column:p.column,bodyHeight:p.bodyHeight,...(p.flow===2?{flow:2}:{}),key:p.key,start:p.start,cue:p.cue,offset:p.offset,cards:p.cards}})
      else read=places.get([book,id])
    }
    const q=notes.index('by-branch').get(c.book)
    q.onsuccess=()=>{
      if(q.result){
        if(q.result.id===id)apply(q.result.book)
        else tx.abort()
      }else if(!id)apply(c.book)
      else {
        const found=notes.getKey([c.book,id])
        found.onsuccess=()=>found.result?apply(c.book):tx.abort()
      }
    }
    tx.oncomplete=()=>resolve({ok:true,place:read?.result?.place})
    tx.onabort=()=>reject(Error('no note'))
  })
}
// MV3 can suspend the worker at any time. Keep only the route and view of
// explicitly opened tabs. Never keep an editor, a draft or a widget action.
async function views(op,tab,value){
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('views',op==='get'||op==='all'?'readonly':'readwrite')
    const s=tx.objectStore('views')
    const q=op==='get'?s.get(tab):op==='all'?s.getAll():op==='put'?s.put(value):op==='clear'?s.clear():s.delete(tab)
    tx.oncomplete=()=>resolve(q.result)
    tx.onabort=()=>reject(Error('view'))
  })
}
async function viewFor(c){
  const saved=await views('get',c.tab)
  return saved?.path===c.path?saved.view:undefined
}
async function setView(c,view){
  if(transient(c.book))throw Error('draft')
  if(view){
    if(view.note!==''&&!validId(view.note))throw Error('note')
    await views('put',c.tab,{tab:c.tab,path:c.path,view:{note:view.note,full:!!view.full}})
    openTabs.set(c.book,c.tab)
  }else {
    // Closing the reader disables auto-resume. Retain a tab hint until it
    // closes so an explicit return can reattach even after worker sleep.
    await views('put',c.tab,{tab:c.tab,path:c.path})
  }
  return {ok:true}
}
function attachRow(t,client,rootKey){
  if(transient(client.book)||transient(t.parent.book))throw Error('temporary path')
  return noteTransaction(true,(s,done,tx)=>{
    const lookup=s.get([t.parent.book,t.id])
    lookup.onsuccess=()=>{
      if(lookup.result){tx.abort();return}
      const item={...t.item,branch:{...t.item.branch}}
      item.branch.path=client.path;item.branch.root=rootKey;item.branch.updated=Date.now()
      const row={book:t.parent.book,id:item.id,item,child:client.book,parentTab:t.parent.tab,childTab:client.tab}
      s.add(row);done(row)
    }
  })
}
function saveReply(client,m){
  if(!validId(m.id)||!Array.isArray(m.exchanges)||JSON.stringify(m.exchanges).length>1900000||
    !m.exchanges.every(e=>typeof e?.question==='string'&&typeof e.answer==='string'&&Array.isArray(e.keys)))throw Error('limit')
  return noteTransaction(true,(s,done,tx)=>{
    const lookup=s.index('by-branch').get(client.book)
    lookup.onsuccess=()=>{
      const row=lookup.result
      if(!row||row.id!==m.id||row.child!==client.book||row.book===client.book){tx.abort();return}
      const old=row.item.exchanges
      // A stale secondary tab may never overwrite a later exchange or replace
      // an already saved question with one from a different branch.
      if(old.length>m.exchanges.length||old.some((pair,i)=>pair.question!==m.exchanges[i].question)){
        tx.abort();return
      }
      row.item.exchanges=m.exchanges
      row.item.branch.updated=Math.max(Date.now(),row.item.branch.updated+1)
      row.childTab=client.tab
      s.put(row);done(row)
    }
  })
}
function ticketFor(client){
  purgeTrips()
  const options=[...trips.values()].filter(t=>{
    if(t.expected)return t.expected===client.path&&(t.candidate?t.candidate===client.tab:t.parent.window===client.window)
    if(t.parent.window!==client.window)return false
    if(t.parent.book===client.book||!t.ready)return false
    if(t.manual)return true
    if(t.parent.tab===client.tab)return true
    if(t.existing.has(client.tab))return false
    return !t.candidate||t.candidate===client.tab
  })
  return options.length===1?options[0]:null
}
function connectionFor(row){
  const b=row.item.branch
  return {parent:openTabs.get(row.book)??row.parentTab,child:openTabs.get(row.child)??row.childTab,
    origin:b.origin,path:b.path}
}
async function contextOf(row,client,t){
  const b=row.item.branch
  if(!b||row.child!==client.book||bookAt(b.origin)!==row.book||row.child===row.book)throw Error('binding')
  const link=connectionFor(row)
  const parent=t?.parent.tab??link.parent
  openTabs.set(client.book,client.tab)
  let preview=t?.preview
  if(parent!==client.tab){
    const response=await sendTab(parent,b.origin,transient(client.book)?'draft':'bound',{item:row.item,first:!!t?.item})
    preview=preview||response?.preview
  }
  if(t)trips.delete(t.id)
  // The extension's worker can go to sleep while reading. The isolated
  // content script retains just the original tab id for the next activation.
  const stored=t||transient(client.book)?null:await viewFor(client)
  return {ok:true,view:'room',item:row.item,preview,show:t?.show||(stored?.full&&stored.note===row.id?'full':'read'),target:t?.target,parentTab:parent}
}
async function badge(tab,text,title){
  try{await chrome.action.setBadgeText({tabId:tab,text});await chrome.action.setTitle({tabId:tab,title})}catch{}
}
const acknowledge=tab=>badge(tab,'','打开或关闭页读')
async function focusTab(tab){
  const result=await chrome.tabs.update(tab,{active:true})
  if(result?.windowId!=null)await chrome.windows.update(result.windowId,{focused:true}).catch(()=>{})
}
async function focusLinked(tab,path,op,fields){
  try{
    if(!(await sendTab(tab,path,'ping'))?.ok||!(await sendTab(tab,path,op,fields))?.ok)return false
    await focusTab(tab)
    return true
  }catch{return false}
}
function atPath(tab,path){
  try{
    const u=new URL(tab.pendingUrl||tab.url)
    return !tab.incognito&&u.origin===origin&&u.pathname===path
  }catch{return false}
}
// The injection is locked to the verified top document. A delayed navigation
// or concurrent toolbar click must never toggle an already mounted reader off.
async function attachReader(id,path,reloadOnly=false){
  const [frame]=await chrome.scripting.executeScript({target:{tabId:id},func:(route,reload)=>{
    if(location.origin!=='https://chatgpt.com'||location.pathname!==route)return 'different'
    if(document.getElementById('folio-root'))return 'mounted'
    if(reload&&performance.getEntriesByType('navigation')[0]?.type!=='reload')return 'different'
    globalThis.__folioAutoStart={path:route,until:Date.now()+5000}
    return 'start'
  },args:[path,reloadOnly]})
  if(!frame||frame.result==='different')return false
  if(frame.result==='start'){
    await chrome.scripting.executeScript({target:{tabId:id,documentIds:[frame.documentId]},files:['reader.js']})
    await acknowledge(id)
  }
  return true
}
function travel(client,item,path,show,preview,here,target,hints,op,fields){
  const running=journeys.get(path)
  if(running)return running.then(r=>({...r,here:false}))
  const task=visit(client,item,path,show,preview,here,target,hints,op,fields).finally(()=>journeys.delete(path))
  journeys.set(path,task)
  return task
}
async function visit(client,item,path,show,preview,here,target,hints,op,fields){
  const id=item.id,key=bookAt(path)
  const candidates=new Set(hints.filter(t=>Number.isSafeInteger(t)&&t!==client.tab))
  const tryLive=async tab=>{
    if(!await focusLinked(tab,path,op,fields))return false
    openTabs.set(key,tab)
    if(trips.get(id)?.expected===path)trips.delete(id)
    return true
  }
  for(const tab of candidates)if(await tryLive(tab))return {ok:true,reused:true}
  const [records,tabs]=await Promise.all([views('all'),chrome.tabs.query({})])
  const prior=trips.get(id)
  for(const row of records)if(row.path===path&&row.tab!==client.tab)candidates.add(row.tab)
  for(const tab of tabs.filter(t=>t.id!==client.tab&&atPath(t,path)).sort((a,b)=>
    Number(b.windowId===client.window)-Number(a.windowId===client.window)))candidates.add(tab.id)
  if(prior?.expected===path&&prior.candidate!==client.tab&&prior.candidate)candidates.add(prior.candidate)
  for(const tab of candidates){
    const found=tabs.find(t=>t.id===tab)
    if(!found||found.incognito)continue
    const known=atPath(found,path)
    if(!known&&(found.pendingUrl||found.url))continue
    if(await tryLive(tab))return {ok:true,reused:true}
    const saved=records.find(r=>r.tab===tab&&r.path===path)
    const ticket={id,parent:client,expected:path,show,preview,target,candidate:tab,until:Date.now()+120000,
      ready:true,anchor:transient(client.book)?item.anchor:undefined}
    trips.set(id,ticket)
    if(!known){
      const reply=await sendTab(tab,path,'wake')
      if(reply?.ok){
        await focusTab(tab);openTabs.set(key,tab)
        return {ok:true,reused:true}
      }
      if(!saved&&prior?.candidate!==tab){
        if(trips.get(id)===ticket)trips.delete(id)
        continue
      }
    }
    let attached=false
    try{attached=await attachReader(tab,path)}catch{
      if(!known){
        if(saved?.waiting>Date.now()||prior?.candidate===tab&&prior.expected===path){
          await showHint(tab)
          return {ok:true,waiting:true}
        }
        if(trips.get(id)===ticket)trips.delete(id)
        continue
      }
      await showHint(tab)
      await focusTab(tab)
      return {ok:true,reused:true,waiting:true}
    }
    if(!attached){
      if(trips.get(id)===ticket)trips.delete(id)
      continue
    }
    await focusTab(tab)
    openTabs.set(key,tab)
    if(trips.get(id)===ticket)await tryLive(tab)
    return {ok:true,reused:true}
  }
  return openKnown(client,item,path,show,preview,here,target)
}
async function openKnown(client,item,path,show,preview,here=false,target){
  const id=item.id
  const t={id,parent:client,expected:path,show,preview,target,until:Date.now()+120000,ready:true,
    anchor:transient(client.book)?item.anchor:undefined}
  trips.set(id,t)
  if(here){
    t.candidate=client.tab
    return {ok:true,here:true}
  }
  try{
    const tab=await chrome.tabs.create({windowId:client.window,openerTabId:client.tab,url:origin+path,active:true})
    t.candidate=tab.id
    await views('put',tab.id,{tab:tab.id,path,waiting:t.until}).catch(()=>{})
    void showHint(tab.id)
    return {ok:true,newTab:true}
  }catch{trips.delete(id);throw Error('tab')}
}
async function showHint(id){
  await badge(id,'接','点击页读或按 Alt+Shift+B，接入这张便条')
}
async function dispatchBranch(m,sender){
  const c=approved(sender,m.path)
  purgeTrips()
  if(m.op==='place')return accessPlace(c,m)
  if(m.op==='view')return setView(c,m.view)
  if(m.op==='context'){
    const ticket=ticketFor(c)
    const temp=provisional.get(c.tab)
    const row=transient(c.book)?temp?.child===c.book?temp:null:await readRow(c.book)
    await acknowledge(c.tab)
    if(row){
      if(ticket?.manual&&ticket.parent.book===row.book){
        trips.delete(ticket.id)
        if(ticket.parent.tab!==c.tab)void sendTab(ticket.parent.tab,ticket.parent.path,'already',{id:ticket.id})
      }
      return contextOf(row,c,ticket?.expected?ticket:null)
    }
    openTabs.set(c.book,c.tab)
    if(ticket?.expected){
      if(ticket.show==='home'||ticket.show==='main'){
        trips.delete(ticket.id)
        return {ok:true,view:'home',select:ticket.id,main:ticket.show==='main',anchor:ticket.anchor}
      }
      return {ok:true,view:'unlinked'}
    }
    if(ticket)return {ok:true,view:'candidate',id:ticket.id,proof:ticket.item.branch.proof,
      source:ticket.item.branch.source,origin:ticket.parent.book,manual:!!ticket.manual,same:ticket.parent.tab===c.tab}
    return {ok:true,view:'home',resume:await viewFor(c)}
  }
  if(m.op==='prepare'){
    const n=m.item,b=n?.branch
    if(!n||!validId(n.id)||n.type!=='chat'||!b||b.path||b.origin!==c.path||n.exchanges?.length!==0||
       !n.anchor?.key||!b.proof||!b.source||JSON.stringify(n).length>100000)throw Error('invalid')
    if(transient(c.book)||await readRow(c.book))throw Error('nested')
    if([...trips.values()].some(t=>t.parent.window===c.window&&t.item))return {ok:false,reason:'pending'}
    const existing=new Set((await chrome.tabs.query({windowId:c.window})).map(t=>t.id))
    openTabs.set(c.book,c.tab)
    trips.set(n.id,{id:n.id,item:n,preview:m.preview,parent:c,existing,ready:!!m.manual,manual:!!m.manual,
      show:m.manual?'read':'ask',until:Date.now()+150000})
    return {ok:true}
  }
  if(m.op==='armed'||m.op==='cancel'||m.op==='wait'){
    const t=trips.get(m.id)
    if(!t||t.parent.tab!==c.tab||t.parent.book!==c.book)return {ok:true,expired:true}
    if(m.op==='armed')t.ready=true
    if(m.op==='cancel'){
      trips.delete(t.id)
      if(t.candidate)void acknowledge(t.candidate)
    }
    return {ok:true,candidate:!!t.candidate}
  }
  if(m.op==='accept'){
    const t=ticketFor(c)
    if(!t?.item||t.id!==m.id||c.book===t.parent.book||!t.ready||typeof m.root!=='string'||!m.root||m.root.length>512)throw Error('trip')
    if((t.manual||t.parent.tab===c.tab||m.origin)&&m.origin!==t.parent.book)throw Error('source mismatch')
    if(t.busy)throw Error('binding in progress')
    t.busy=true
    try{
      if(transient(c.book)){
        const item={...t.item,branch:{...t.item.branch,path:c.path,root:m.root,updated:Date.now()}}
        const row={book:t.parent.book,id:item.id,item,child:c.book,parentTab:t.parent.tab,childTab:c.tab}
        provisional.set(c.tab,row)
        return await contextOf(row,c,t)
      }
      return await contextOf(await attachRow(t,c,m.root),c,t)
    }
    finally{t.busy=false}
  }
  if(m.op==='promote'){
    // A worker may have been suspended while a student composed the question.
    // The top-frame extension keeps its verified metadata (no editor contents).
    const n=m.item,b=n?.branch,prior=bookAt(b?.path),parent=bookAt(b?.origin)
    if(!validId(n?.id)||n.type!=='chat'||!b?.source||!b.root||!b.proof||!n.anchor?.key||
       !transient(prior)||!parent||transient(parent)||transient(c.book)||parent===c.book||
       n.exchanges?.length!==0||JSON.stringify(n).length>100000)throw Error('invalid promotion')
    const saved=provisional.get(c.tab)
    if(saved&&(saved.child!==prior||saved.id!==n.id||saved.book!==parent))throw Error('different draft')
    const existing=await readRow(c.book)
    if(existing){
      if(existing.book!==parent||existing.id!==n.id)throw Error('already linked')
      return {ok:true,updated:existing.item.branch.updated}
    }
    const source={book:parent,tab:openTabs.get(parent)??saved?.parentTab??(Number.isSafeInteger(m.parentTab)?m.parentTab:c.tab)}
    const row=await attachRow({id:n.id,item:saved?.item||n,parent:source},c,b.root)
    provisional.delete(c.tab);openTabs.delete(prior)
    openTabs.set(c.book,c.tab)
    if(source.tab!==c.tab)await sendTab(source.tab,b.origin,'bound',{item:row.item,first:true})
    return {ok:true,updated:row.item.branch.updated}
  }
  if(m.op==='saveReply'){
    const row=await saveReply(c,m)
    openTabs.set(c.book,c.tab)
    const link=connectionFor(row)
    const parent=openTabs.get(row.book)??(Number.isSafeInteger(m.parentTab)?m.parentTab:link.parent)
    if(parent!==c.tab)void sendTab(parent,link.origin,'updated',{item:row.item})
    return {ok:true,updated:row.item.branch.updated}
  }
  if(m.op==='reopen'){
    if(!validId(m.id))throw Error('id')
    const row=await readRow([c.book,m.id])
    if(!row?.child||!row.item?.branch||row.child===c.book||bookAt(row.item.branch.path)!==row.child)throw Error('branch')
    const link=connectionFor(row)
    const show=['ask','full','read'].includes(m.show)?m.show:'read'
    openTabs.set(c.book,c.tab)
    const target=show==='full'&&Number.isSafeInteger(m.target?.round)&&Number.isSafeInteger(m.target?.widget)?m.target:undefined
    return travel(c,row.item,link.path,show,m.preview,!!m.here,target,[link.child,row.childTab],'activate',
      {id:m.id,show,preview:m.preview,target,parentTab:c.tab})
  }
  if(m.op==='return'){
    const draft=transient(c.book)
    let row=draft?provisional.get(c.tab):await readRow(c.book)
    if(!row&&draft&&m.temp?.branch?.path===c.path&&m.temp.id===m.id){
      row={item:m.temp,book:bookAt(m.temp.branch.origin),id:m.id,child:c.book,childTab:c.tab,parentTab:c.tab}
    }
    if(!row?.item?.branch||!row.book||row.child!==c.book||row.id!==m.id||row.book===c.book||bookAt(row.item.branch.origin)!==row.book)throw Error('home')
    const link=connectionFor(row)
    // An unsent same-tab fork must return through its own native source link.
    // Another window may have the same book without the initiating draft.
    if(draft&&m.here&&m.parentTab===c.tab)return openKnown(c,row.item,link.origin,m.main?'main':'home',undefined,true)
    return travel(c,row.item,link.origin,m.main?'main':'home',undefined,!!m.here,undefined,
      [openTabs.get(row.book),m.parentTab,link.parent,row.parentTab],'home',
      {id:m.id,main:!!m.main,anchor:draft?row.item.anchor:undefined})
  }
  if(m.op==='permission')return {ok:true,auto:await chrome.permissions.contains({origins:[origin+'/*']})}
  if(m.op==='settings'){
    const url=chrome.runtime.getURL('connect.html')
    for(const entry of await views('all')){
      if(entry.from!==c.tab||entry.sourcePath!==c.path)continue
      const found=await chrome.tabs.get(entry.tab).catch(()=>null)
      if(found?.url===url){await focusTab(entry.tab);return {ok:true}}
    }
    const opened=await chrome.tabs.create({url,windowId:c.window,openerTabId:c.tab})
    await views('put',opened.id,{tab:opened.id,from:c.tab,sourcePath:c.path})
    return {ok:true}
  }
  throw Error('op')
}
// The options page can only go back to its recorded opener. Neither the
// chat address nor its id appears in the extension page's URL.
async function settingsReturn(m,sender){
  if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('connect.html')||
     !sender.tab||sender.frameId!==0||sender.tab.incognito)throw Error('options')
  const current=sender.tab.id
  const source=await views('get',current)
  if(!source?.sourcePath||!Number.isInteger(source.from)||source.from===current)return {ok:false}
  if(m.op==='source')return {ok:true}
  if(m.op!=='return')throw Error('op')
  const original=await chrome.tabs.get(source.from)
  const path=source.sourcePath
  if((original.pendingUrl||original.url)&&!atPath(original,path))return {ok:false}
  const live=await sendTab(source.from,path,'settings-home')
  if(!live?.ok&&!atPath(original,path))return {ok:false}
  await focusTab(source.from)
  return {ok:true}
}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
  if(m?.scope==='folio-settings-1'){
    settingsReturn(m,sender).then(respond,()=>respond({ok:false}))
    return true
  }
  if(m?.scope!==scope)return
  dispatchBranch(m,sender).then(respond,()=>respond({ok:false}))
  return true
})
// No all-page script. On loading, check for a user-requested branch or a
// registered reader session before considering a document-specific injection.
chrome.tabs.onCreated.addListener(tab=>{
  purgeTrips()
  const t=[...trips.values()].find(t=>t.item&&!t.manual&&t.ready&&t.parent.window===tab.windowId&&!t.candidate&&tab.openerTabId===t.parent.tab)
  if(t){t.candidate=tab.id;void showHint(tab.id)}
})
chrome.runtime.onStartup?.addListener(()=>{void views('clear').catch(()=>{})})
chrome.tabs.onRemoved.addListener(id=>{
  provisional.delete(id)
  for(const [key,tab] of openTabs)if(tab===id)openTabs.delete(key)
  ownBoot.delete(id)
  for(const [key,t] of trips)if(t.candidate===id)trips.delete(key)
  void views('delete',id).catch(()=>{})
})
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(change.status!=='complete'||ownBoot.has(id)||tab.incognito)return
  purgeTrips()
  const t=[...trips.values()].find(t=>t.ready&&!t.manual&&
    (t.candidate===id||(!t.expected&&t.parent.window===tab.windowId&&
      (t.parent.tab===id||!t.candidate&&!t.existing.has(id)&&tab.active))))
  const href=tab.url||''
  if(href&&!href.startsWith(origin+'/'))return
  ownBoot.add(id)
  void (async()=>{
    try{
      const path=href?new URL(href).pathname:'',key=bookAt(path)
      if(t&&key&&(t.expected?t.expected===path:key!==t.parent.book)){
        if(id!==t.parent.tab&&!t.expected&&!(await chrome.permissions.contains({origins:[origin+'/*']})))return
        if(trips.has(t.id))await attachReader(id,path)
        return
      }
      const row=await views('get',id)
      if(!row?.view||path&&path!==row.path)return
      await attachReader(id,row.path,true)
    }catch{if(t)void showHint(id)}
    finally{ownBoot.delete(id)}
  })()
})
