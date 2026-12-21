// Runs as part of the extension service worker. The only site actions are
// initiated in the visible ChatGPT UI. No cookies, network hooks or API calls.
const scope='folio-branch-1'
const origin='https://chatgpt.com'
const trips=new Map()
const openTabs=new Map()
const ownBoot=new Set()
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
    if(t.parent.window!==client.window)return false
    if(t.expected)return bookAt(t.expected)===client.book&&(!t.candidate||t.candidate===client.tab)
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
  return {ok:true,view:'room',item:row.item,preview,show:t?.show||'read',target:t?.target,parentTab:parent}
}
async function badge(tab,text,title){
  try{await chrome.action.setBadgeText({tabId:tab,text});await chrome.action.setTitle({tabId:tab,title})}catch{}
}
const acknowledge=tab=>badge(tab,'','打开或关闭页读')
async function focusLinked(tab,path,op,fields){
  const ping=await sendTab(tab,path,'ping')
  if(!ping?.ok)return false
  const ok=await sendTab(tab,path,op,fields)
  if(!ok?.ok)return false
  const result=await chrome.tabs.update(tab,{active:true})
  if(result?.windowId!=null)await chrome.windows.update(result.windowId,{focused:true}).catch(()=>{})
  return true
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
    return {ok:true,view:'home'}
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
    if(link.child!==c.tab&&await focusLinked(link.child,link.path,'activate',{id:m.id,show,preview:m.preview,target,parentTab:c.tab}))return {ok:true}
    return openKnown(c,row.item,link.path,show,m.preview,!!m.here,target)
  }
  if(m.op==='return'){
    const draft=transient(c.book)
    let row=draft?provisional.get(c.tab):await readRow(c.book)
    if(!row&&draft&&m.temp?.branch?.path===c.path&&m.temp.id===m.id){
      row={item:m.temp,book:bookAt(m.temp.branch.origin),id:m.id,child:c.book,childTab:c.tab,parentTab:c.tab}
    }
    if(!row?.item?.branch||!row.book||row.child!==c.book||row.id!==m.id||row.book===c.book||bookAt(row.item.branch.origin)!==row.book)throw Error('home')
    const link=connectionFor(row)
    // A tab id is only a hint. The exact original route and the extension's
    // receiving script must acknowledge the request before changing focus.
    for(const parent of new Set([openTabs.get(row.book),m.parentTab,link.parent])){
      if(!Number.isSafeInteger(parent)||parent===c.tab)continue
      if(await focusLinked(parent,link.origin,'home',{id:m.id,main:!!m.main,anchor:draft?row.item.anchor:undefined})){
        openTabs.set(row.book,parent)
        return {ok:true}
      }
    }
    return openKnown(c,row.item,link.origin,m.main?'main':'home',undefined,!!m.here)
  }
  if(m.op==='permission')return {ok:true,auto:await chrome.permissions.contains({origins:[origin+'/*']})}
  if(m.op==='settings'){
    await chrome.tabs.create({url:chrome.runtime.getURL('connect.html'),windowId:c.window,openerTabId:c.tab})
    return {ok:true}
  }
  throw Error('op')
}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
  if(m?.scope!==scope)return
  dispatchBranch(m,sender).then(respond,()=>respond({ok:false}))
  return true
})
// No all-page script. Observe only the short-lived child of a user-requested
// native action. Without optional site access the toolbar click grants activeTab.
chrome.tabs.onCreated.addListener(tab=>{
  purgeTrips()
  const t=[...trips.values()].find(t=>t.item&&!t.manual&&t.ready&&t.parent.window===tab.windowId&&!t.candidate&&tab.openerTabId===t.parent.tab)
  if(t){t.candidate=tab.id;void showHint(tab.id)}
})
chrome.tabs.onRemoved.addListener(id=>{
  provisional.delete(id)
  for(const [key,tab] of openTabs)if(tab===id)openTabs.delete(key)
  ownBoot.delete(id)
  for(const [key,t] of trips)if(t.candidate===id)trips.delete(key)
})
chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(!trips.size||change.status!=='complete'||ownBoot.has(id))return
  purgeTrips()
  const t=[...trips.values()].find(t=>t.ready&&!t.manual&&t.parent.window===tab.windowId&&
    (t.candidate===id||(!t.expected&&(t.parent.tab===id||!t.candidate&&!t.existing.has(id)&&tab.active))))
  if(!t)return
  const href=tab.url||''
  if(!href.startsWith(origin+'/'))return
  const path=new URL(href).pathname,key=bookAt(path)
  if(!key||(t.expected?key!==bookAt(t.expected):key===t.parent.book))return
  ownBoot.add(id)
  void (async()=>{
    try{
      if(id!==t.parent.tab&&!(await chrome.permissions.contains({origins:[origin+'/*']})))return
      const [frame]=await chrome.scripting.executeScript({target:{tabId:id},func:()=>!!document.getElementById('folio-root')})
      if(!frame||frame.result||!trips.has(t.id))return
      await chrome.scripting.executeScript({target:{tabId:id,documentIds:[frame.documentId]},files:['reader.js']})
      await acknowledge(id)
    }catch{void showHint(id)}
    finally{ownBoot.delete(id)}
  })()
})
