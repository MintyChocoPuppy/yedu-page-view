// The toolbar starts or closes a reading session. An active session can
// resume on a same-book reload. No permanent host permission is required.
chrome.action.onClicked.addListener(async tab => {
  if (tab.id == null) return
  const tabId = tab.id
  const badge = async (text, title) => {
    await chrome.action.setBadgeText({text, tabId})
    await chrome.action.setTitle({title, tabId})
  }
  try {
    if (!/^https:\/\/chatgpt\.com\//.test(tab.url || '')) {
      await badge('GPT','请先打开 chatgpt.com 上的对话，再点击页读')
      return
    }
    await chrome.scripting.executeScript({target:{tabId},files:['reader.js']})
    await badge('', '打开或关闭页读')
  } catch {
    await badge('!', '无法打开该页。请刷新 ChatGPT 对话后再试。').catch(()=>{})
  }
})

// Use extension-origin IndexedDB, never the website's own storage. The worker
// accepts only its own top-frame content script on the matching conversation.
let openDB
function database(){
  if(!openDB)openDB=new Promise((resolve,reject)=>{
    const request=indexedDB.open('folio-local',3)
    request.onupgradeneeded=()=>{
      const db=request.result
      const notes=db.objectStoreNames.contains('notes')?request.transaction.objectStore('notes'):
        db.createObjectStore('notes',{keyPath:['book','id']})
      if(!notes.indexNames.contains('by-book'))notes.createIndex('by-book','book')
      if(!notes.indexNames.contains('by-branch'))notes.createIndex('by-branch','child',{unique:true})
      if(!db.objectStoreNames.contains('places'))db.createObjectStore('places',{keyPath:['book','id']})
      if(!db.objectStoreNames.contains('views'))db.createObjectStore('views',{keyPath:'tab'})
    }
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=()=>{db.close();openDB=null}
      db.onclose=()=>{openDB=null}
      resolve(db)
    }
    request.onerror=()=>{openDB=null;reject(request.error)}
  })
  return openDB
}
async function handleNote(m,sender){
  if(sender.id!==chrome.runtime.id||sender.frameId!==0||!sender.tab||sender.tab.incognito)throw Error()
  const url=new URL(sender.tab.url||sender.url)
  const book=url.pathname.match(/\/c\/([^/]+)/)?.[1]
  if(url.origin!=='https://chatgpt.com'||!book||book!==m.book||book.length>180)throw Error()
  if(!['list','save','remove'].includes(m.op))throw Error()
  if(m.op!=='list'&&(!/^[a-zA-Z0-9-]{8,90}$/.test(m.id)||typeof m.id!=='string'))throw Error()
  if(m.op==='save'&&(!m.item||m.item.branch||m.item.id!==m.id||!['memo','chat'].includes(m.item.type)||
      typeof m.item.anchor?.key!=='string'||JSON.stringify(m.item).length>2000000))throw Error()
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(m.op==='remove'?['notes','places']:'notes',m.op==='list'?'readonly':'readwrite')
    const store=tx.objectStore('notes')
    let request
    if(m.op==='list')request=store.index('by-book').getAll(book)
    else if(m.op==='remove'){store.delete([book,m.id]);tx.objectStore('places').delete([book,m.id])}
    else {
      const read=store.get([book,m.id])
      read.onsuccess=()=>{
        if(read.result?.child)tx.abort()
        else store.put({book,id:m.id,item:m.item})
      }
    }
    tx.oncomplete=()=>resolve(request?{ok:true,items:request.result.map(r=>r.item)}:{ok:true})
    tx.onabort=()=>reject(tx.error)
  })
}
chrome.runtime?.onMessage?.addListener((message,sender,respond)=>{
  if(message?.scope!=='folio-note-1')return
  handleNote(message,sender).then(respond,()=>respond({ok:false}))
  return true
})
