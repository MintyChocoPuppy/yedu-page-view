import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtemp,readFile,writeFile,copyFile,mkdir,rm} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {output} from './paths.mjs'

// This disposable browser only ever sees locally generated HTML. The fixture
// manifest adds a single synthetic path so the exact release bundle runs in
// the isolated content-script world without toolbar or personal-profile access.
const temp=await mkdtemp(resolve('composer-test-'))
const ext=join(temp,'unpacked'),profile=join(temp,'profile')
await mkdir(ext)
const original=fileURLToPath(new URL('页读-Chrome',output))
const manifest=JSON.parse(await readFile(join(original,'manifest.json'),'utf8'))
assert.deepEqual(manifest.permissions,['activeTab','scripting'])
assert(!manifest.content_scripts&&!manifest.host_permissions)
manifest.content_scripts=[{matches:['https://chatgpt.com/c/fixture-*'],js:['reader.js'],run_at:'document_idle'}]
await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest))
for(const f of ['worker.js','reader.js','connect.html','connect.js'])await copyFile(join(original,f),join(ext,f))

function pairedSite(){
  const ed=document.querySelector('.ProseMirror')
  const form=ed.closest('form')
  const thread=document.querySelector('.thread-scroll-container')
  const list=document.querySelector('#transcript')
  const originalForm=form.parentElement
  let serial=0,branchCount=0
  const copy=/fixture-child/.test(location.pathname)
  const key='saved:'+location.pathname
  if(!copy)ed.querySelector('p').textContent='先不要发送的临时输入稿'
  document.body.dataset.mistakes='0'
  function add(prompt,answer,token,live){
    const turn=document.createElement('div')
    turn.setAttribute('data-virtualized-turn','')
    turn.innerHTML='<div data-turn-key="row-'+token+'"><div data-turn-transcript><div data-accepted-prompt-id="prompt-'+token+'"><div data-user-message-bubble="true"><div class="whitespace-pre-wrap"></div></div></div><div data-turn-response><div data-final-response data-chatgpt-assistant-response><div data-response-body><div data-dil-source-message-id="reply-'+token+'"><div data-dil-response></div></div></div></div></div></div></div>'
    const content=turn.querySelector('[data-dil-response]')
    turn.querySelector('.whitespace-pre-wrap').textContent=prompt
    if(live)turn.setAttribute('data-talvt-turn-state','in_progress')
    content.innerHTML=answer
    list.append(turn)
    return {turn,content}
  }
  add('初始问题','<h1>一、坐标</h1><p>平面上的每个点都可以用一对坐标描述。</p><p>测试选中文字和原生编辑器。</p><h1>二、长度</h1><p>这是下一页的内容。</p><h1>三、角度</h1><p>原来最后一页的内容。</p>',copy?'copied-initial':'initial')
  if(sessionStorage[key])list.innerHTML=sessionStorage[key]
  if(!copy){
    const turn=list.querySelector('[data-virtualized-turn]')
    if(!turn.querySelector('[data-markdown-copy]'))turn.insertAdjacentHTML('beforeend','<div data-markdown-copy><button id="open" aria-label="更多操作" aria-haspopup="menu" aria-expanded="false">…</button></div>')
    const trigger=turn.querySelector('#open')
    trigger.addEventListener('pointerdown',e=>{
      const menu=document.createElement('div')
      menu.id='native-menu'
      menu.setAttribute('role','menu');menu.setAttribute('aria-labelledby',trigger.id)
      menu.setAttribute('data-state','open')
      trigger.setAttribute('aria-controls',menu.id);trigger.setAttribute('aria-expanded','true')
      menu.innerHTML='<div role="menuitem" data-wrong>重试</div><div role="menuitem" data-real>在新聊天中创建分支</div><div role="menuitem" data-wrong>添加到项目来源</div>'
      menu.style.cssText='position:fixed;top:12px;left:20px;background:white'
      const dismiss=()=>{trigger.setAttribute('aria-expanded','false');menu.remove()}
      for(const wrong of menu.querySelectorAll('[data-wrong]'))wrong.onclick=()=>{document.body.dataset.mistakes='1';dismiss()}
      menu.querySelector('[data-real]').onclick=()=>{
        dismiss()
        const address='/c/fixture-child-'+(++branchCount)
        window.open(address,'_blank','noopener')
      }
      document.body.append(menu)
      menu.tabIndex=-1;menu.focus()
      menu.onkeydown=e=>{if(e.key==='Escape')dismiss()}
    })
  }
  form.querySelector('[aria-label="模型"]').addEventListener('click',()=>{
    const menu=document.createElement('div')
    menu.setAttribute('role','menu')
    menu.innerHTML='<button role="menuitem">模型甲</button>'
    menu.style.cssText='position:fixed;top:12px;left:20px;background:white'
    menu.querySelector('button').onclick=()=>{menu.remove();form.dataset.model='a'}
    document.body.append(menu)
  })
  list.addEventListener('click',e=>{
    if(!e.target.matches('[data-toggle]'))return
    e.target.setAttribute('aria-pressed','true')
    e.target.textContent='已经切换'
  })
  const post=()=>{
    const value=ed.innerText.trim()
    if(!value)return
    serial++
    const token=location.pathname.split('/').pop()+'-turn-'+serial
    const title='<h2>补充解释 '+serial+'</h2>'
    const answer=title+'<p>来自追问的解释 '+serial+'</p><h3>操作练习</h3><div data-d-component="card"><button data-toggle aria-pressed="false">切换图表</button></div><h2>延伸</h2><p>'+('用于分页的坐标示例。'.repeat(110))+'</p>'
    const {turn,content}=add(value,title,token,true)
    ed.innerHTML='<p><br></p>'
    const stop=form.querySelector('[type=submit]')
    stop.setAttribute('aria-label','停止')
    thread.scrollTop=thread.scrollHeight
    setTimeout(()=>{content.innerHTML=answer},260)
    setTimeout(()=>{
      turn.setAttribute('data-talvt-turn-state','complete')
      stop.setAttribute('aria-label','发送')
      sessionStorage[key]=list.innerHTML
    },630)
  }
  ed.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();post()}})
  form.addEventListener('submit',e=>{e.preventDefault();post()})
  form.addEventListener('input',()=>{form.dataset.contentChanged='true'})
  form.dataset.identity=String(form.parentElement===originalForm)
}
const fixture='<!doctype html><meta charset=utf-8><style>body{background:white;color:#222}.thread-scroll-container{height:650px;overflow-y:auto}.ProseMirror{min-height:40px;background:#eee}form{display:flex;gap:8px;flex-direction:column;max-width:760px;margin:auto;background:#eee}button{padding:10px}form[data-folio-live] p{margin:4px}</style><main class="thread-scroll-container"><div id="transcript" data-virtualized-turns-below="0"></div><div id="form-holder"><form data-chatgpt-composer data-composer-placement="thread"><div class="ProseMirror" contenteditable="true" role="textbox" aria-label="询问 ChatGPT"><p><br></p></div><div><button type="button" aria-label="添加文件等内容">+</button><button type="button" aria-label="模型">模型</button><button type="button" aria-label="听写">语音</button><button type="submit" aria-label="发送">发送</button></div></form></div></main><script>('+pairedSite.toString()+')()</script>'
let ctx
try{
  ctx=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking','--no-first-run']})
  const errors=[]
  const url='https://chatgpt.com/c/fixture-original'
  const other='https://chatgpt.com/c/fixture-other'
  const legacy='https://chatgpt.com/c/fixture-legacy'
  await ctx.route('**/*',r=>{
    if([url,other,legacy].includes(r.request().url())||r.request().url().startsWith('https://chatgpt.com/c/fixture-child-'))return r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:fixture})
    if(!r.request().url().endsWith('favicon.ico'))errors.push('unexpected request')
    return r.abort()
  })
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:9500})
  // Pre-upgrade database layout. Legacy side answers must remain readable but
  // must never be retroactively treated as separate cloud conversations.
  const legacyRows=await sw.evaluate(async()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('folio-local',1)
    req.onupgradeneeded=()=>{const notes=req.result.createObjectStore('notes',{keyPath:['book','id']});notes.createIndex('by-book','book')}
    req.onerror=()=>reject('v1')
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('notes','readwrite'),s=tx.objectStore('notes')
      const anchor={page:1,key:'accepted:prompt-initial:1',start:0,seed:'一、坐标',quote:'',offset:0}
      const items=[
        {id:'old-note-0001',anchor,type:'memo',body:'以前保存的手写记录',created:11,exchanges:[]},
        {id:'old-note-0002',anchor,type:'chat',body:'',created:12,exchanges:[{keys:['old-question-1'],question:'以前的页边问题',answer:'旧版页边回复',paired:true,complete:true}]}
      ].map(item=>({book:'fixture-legacy',id:item.id,item}))
      items.forEach(item=>s.put(item))
      tx.oncomplete=()=>{db.close();resolve(items)}
      tx.onabort=()=>reject('v1 data')
    }
  }))
  const p=ctx.pages()[0]
  p.setDefaultTimeout(4900);p.on('pageerror',e=>errors.push(e.message))
  const host=p.locator('#folio-root'),book=host.locator('.folio-page')
  const ed=p.locator('form .ProseMirror')
  const owner=p.locator('form[data-chatgpt-composer]')
  const click=action=>host.locator('[data-act="'+action+'"]').click()
  const cur=()=>book.getAttribute('data-page')
  const pages=()=>host.locator('.track .thumb').evaluateAll(ns=>ns.map(n=>n.querySelector('.mini-page')?.textContent||''))
  const ready=()=>book.locator('.piece').first().waitFor({state:'attached'})
  const select=()=>book.locator('.text .body').first().evaluate(n=>{
    const t=n.querySelector('p').firstChild
    const r=document.createRange();r.setStart(t,0);r.setEnd(t,7)
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r)
    return r.toString()
  })
  const allRows=()=>sw.evaluate(async()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('folio-local')
    req.onsuccess=()=>{const db=req.result;const read=db.transaction('notes').objectStore('notes').getAll()
      read.onsuccess=()=>{db.close();resolve(read.result)}
      read.onerror=()=>reject('read')}
    req.onerror=()=>reject('open')
  }))
  const vault=async()=>(await allRows()).filter(r=>r.book!=='fixture-legacy')
  const log=msg=>console.log('Isolated MV3: '+msg)
  await p.goto(url);await ready()
  const original=await pages()
  await click('toc');await host.locator('.outline-item').filter({hasText:'一、坐标'}).click()
  const originalPage=await cur()
  const formHandle=await owner.evaluateHandle(n=>({n,parent:n.parentNode,ed:n.querySelector('[role=textbox]')}))
  const same=async()=>assert(await formHandle.evaluate(({n,parent,ed})=>n.isConnected&&n.parentNode===parent&&ed===document.querySelector('form [role=textbox]')))
  const selected=await select()
  await click('quote-ask')
  await host.locator('.fork-panel').waitFor()
  assert.equal(await owner.getAttribute('popover'),null)
  await click('cancel-branch')
  assert.deepEqual(await vault(),[])
  const parentText=await book.textContent()
  await click('ask')
  await click('fork-main')
  assert.equal(await owner.evaluate(n=>n.matches(':popover-open')),true)
  await same()
  assert.equal(await ed.innerText(),'先不要发送的临时输入稿')
  await click('ask-margin')
  assert.equal(await owner.getAttribute('popover'),null)
  await click('cancel-branch')
  assert.equal(await ed.innerText(),'先不要发送的临时输入稿')
  const newChild=async()=>{
    const wait=ctx.waitForEvent('page',{timeout:7000})
    await click('create-branch')
    const child=await wait
    child.setDefaultTimeout(5800)
    child.on('pageerror',e=>errors.push(e.message))
    const root=child.locator('#folio-root')
    const action=a=>root.locator('[data-act="'+a+'"]').click()
    const editor=child.locator('form .ProseMirror')
    const native=child.locator('form[data-chatgpt-composer]')
    const side=root.locator('.branch-sheet')
    await root.locator('.ask-info[data-mode="margin"]').waitFor()
    assert.equal(await root.getAttribute('data-view'),'branch')
    assert.equal(await root.locator('.stage[inert]:not([hidden])').count(),1)
    assert.equal(await root.locator('.backdrop-book .folio-page').getAttribute('data-page'),originalPage)
    assert.equal(await root.locator('.backdrop-book .folio-page').textContent(),parentText)
    assert.equal(await native.evaluate(n=>n.matches(':popover-open')),true)
    assert.equal(await native.locator('button').count(),4)
    const original=await native.evaluateHandle(n=>({n,parent:n.parentNode,ed:n.querySelector('[role=textbox]')}))
    const identity=async()=>assert(await original.evaluate(({n,parent,ed})=>n.isConnected&&n.parentNode===parent&&ed===document.querySelector('form [role=textbox]')))
    const waitText=async v=>{
      await side.locator('.note-answer').filter({hasText:v}).first().waitFor()
      await child.locator('[data-talvt-turn-state=in_progress]').waitFor({state:'detached'})
      await side.locator('.note-state').filter({hasText:'独立聊天'}).waitFor()
      await identity()
    }
    return {child,root,action,editor,native,side,identity,waitText}
  }
  await select();await click('quote-ask')
  const a=await newChild()
  assert.ok((await a.editor.innerText()).includes(selected))
  assert.equal(await a.native.getAttribute('data-content-changed'),'true')
  await a.native.locator('[aria-label="模型"]').click()
  await a.child.getByRole('menuitem',{name:'模型甲'}).click()
  assert.equal(await a.native.getAttribute('data-model'),'a')
  await a.editor.fill('分支独立的草稿')
  await a.action('resume');await a.identity()
  await a.action('continue-note')
  assert.equal(await a.editor.innerText(),'分支独立的草稿')
  await a.action('insert-quote')
  assert((await a.editor.innerText()).includes(selected))
  assert((await a.editor.innerText()).includes('分支独立的草稿'))
  await a.editor.fill('解释坐标的两个数字？')
  await a.editor.press('Enter')
  await a.waitText('来自追问的解释 1')
  assert.equal(await a.side.locator('.note-question').count(),1)
  assert(!(await a.side.textContent()).includes('原来最后一页的内容'))
  await same()
  assert.equal(await ed.innerText(),'先不要发送的临时输入稿')
  assert.equal(await cur(),originalPage)
  assert.deepEqual(await pages(),original)
  const saved=await vault()
  assert.equal(saved.length,1)
  assert.equal(saved[0].book,'fixture-original')
  assert.equal(saved[0].child,'fixture-child-1')
  assert.equal(saved[0].item.exchanges[0].complete,true)
  assert.equal(saved[0].item.anchor.quote,selected)
  assert(!JSON.stringify(saved).includes('临时输入稿'))
  assert(!JSON.stringify(saved).includes('分支独立的草稿'))
  assert(!JSON.stringify(saved).includes('原来最后一页的内容'))
  assert(!await p.evaluate(()=>Object.keys(localStorage).length))
  await a.side.locator('.card').click()
  await a.child.locator('[data-folio-live] [data-toggle]').click()
  await a.action('resume')
  await a.side.locator('.card .chosen').waitFor()
  log('linked a native menu branch with changed IDs, original editor and menu, selected quotation, independent drafts, exact frozen paper and active widget')
  await a.action('expand-note')
  const small=a.root.locator('.leaf')
  const control=key=>small.locator('[data-leaf="'+key+'"]').first().click()
  const where=()=>small.locator('.folio-page').getAttribute('data-page')
  const total=await small.locator('.track>.thumb').count()
  assert(total>=3)
  await control('toc')
  assert.equal(await small.locator('.outline-item').count(),4)
  await small.locator('.outline-item .outline-name').filter({hasText:'操作练习'}).click()
  await small.locator('.folio-page .card').click()
  await a.child.locator('[data-folio-live] [data-toggle]').waitFor()
  await a.action('resume')
  await control('latest');assert.equal(await where(),String(total))
  await control('grid')
  assert.equal(await small.locator('.collection .thumb').count(),total)
  await small.locator('.collection .thumb').first().click()
  assert.equal(await where(),'1')
  await a.child.keyboard.press('ArrowRight');assert.equal(await where(),'2')
  await control('back')
  assert.equal(await small.count(),0)
  assert.equal(await a.root.locator('.folio-page').getAttribute('data-page'),originalPage)
  await a.action('expand-note');assert.equal(await where(),'2');await control('back')
  await a.side.locator('[data-act=branch-home]').click()
  await host.locator('.sheet:not([hidden])').waitFor()
  assert.equal(await cur(),originalPage)
  await click('continue-note')
  await a.root.locator('.ask-info').waitFor()
  assert.equal(ctx.pages().length,2)
  await a.editor.fill('还有另一种理解吗？')
  await a.native.locator('button[type=submit]').click()
  await a.waitText('来自追问的解释 2')
  assert.equal(await a.side.locator('.note-question').count(),2)
  await a.side.locator('[data-act=branch-home]').click()
  await host.locator('.note-question').nth(1).waitFor()
  await click('save')
  await click('ask')
  const b=await newChild()
  assert.notEqual(a.child.url(),b.child.url())
  assert.equal((await b.editor.innerText()).trim(),'')
  await b.editor.fill('另一条便条的问题');await b.editor.press('Enter')
  await b.waitText('来自追问的解释 1')
  assert.equal(await b.side.locator('.note-question').count(),1)
  assert(!(await b.side.textContent()).includes('另一种理解'))
  assert(!(await a.side.textContent()).includes('另一条便条的问题'))
  const records=await vault()
  assert.deepEqual(records.map(r=>r.item.exchanges.length).sort(),[1,2])
  assert.equal(new Set(records.map(r=>r.child)).size,2)
  assert.deepEqual(await pages(),original)
  assert.equal(await p.locator('body').getAttribute('data-mistakes'),'0')
  assert.equal(await p.locator('[data-virtualized-turn]').count(),1)
  await b.side.locator('[data-act=branch-home]').click()
  await click('save')
  await click('note');await click('new-note')
  await host.locator('.sheet textarea').fill('本地独立便条')
  await click('save');await click('toc');await click('notes-view')
  assert.equal(await host.locator('.note-row').count(),3)
  await click('close-map')
  await click('latest');await click('ask')
  await ed.fill('正文后续问题')
  await owner.locator('[type=submit]').click()
  await host.locator('.track .thumb').nth(original.length).waitFor({state:'attached'})
  await p.locator('[data-talvt-turn-state=in_progress]').waitFor({state:'detached'})
  await p.waitForTimeout(300)
  const now=await pages()
  assert(now.some(s=>s.includes('正文后续问题')))
  assert(!now.some(s=>s.includes('解释坐标的两个数字')))
  assert(!now.some(s=>s.includes('另一条便条的问题')))
  assert(now.some(s=>s.includes('来自追问的解释 1')))
  assert.equal(await cur(),String(now.length))
  await p.reload();await ready()
  assert.deepEqual(await pages(),now)
  await click('toc');await click('notes-view')
  assert.equal(await host.locator('.note-row').count(),3)
  await host.locator('.note-row').filter({hasText:'本地独立便条'}).click()
  assert.equal(await cur(),originalPage)
  assert.equal(await host.locator('.sheet textarea').inputValue(),'本地独立便条')
  await click('save');await click('toc');await click('notes-view')
  await host.locator('.note-row').filter({hasText:'两个数字'}).click()
  await click('read-note')
  await host.locator('.leaf [data-leaf=toc]').click()
  assert.equal(await host.locator('.leaf .outline-item').count(),8,'all live titles saved by offset')
  await host.locator('.leaf .outline-item .outline-name').filter({hasText:'操作练习'}).last().click()
  await host.locator('.leaf .folio-page [data-open]').last().click()
  await a.child.locator('[data-folio-live] [data-toggle]').waitFor()
  assert.equal(await a.child.locator('[data-folio-live]').evaluate(n=>n.closest('[data-virtualized-turn]').querySelector('.whitespace-pre-wrap').innerText),'还有另一种理解吗？')
  assert.equal(await a.root.locator('.leaf').count(),1)
  assert.equal(await a.root.locator('.backdrop-book .folio-page').getAttribute('data-page'),originalPage)
  assert.equal(ctx.pages().length,3)
  await a.action('resume')
  await a.root.locator('.leaf [data-leaf=back]').click()
  log('selected the second saved widget from the note directory and opened its live original on the corresponding branch page')
  await p.bringToFront()
  await host.locator('.leaf [data-leaf=back]').click()
  await click('save')
  await a.child.reload()
  await a.root.locator('.sheet .note-question').nth(1).waitFor()
  assert.equal(await a.root.getAttribute('data-view'),'branch')
  assert.equal(await a.root.locator('.sheet .card').count(),2)
  assert.equal(await a.root.locator('.sheet .note-question').count(),2)
  await click('toc');await click('notes-view')
  await host.locator('.note-row').filter({hasText:'另一条便条的问题'}).click()
  await click('remove-note')
  assert.equal(await host.locator('[data-act=remove-note]').innerText(),'确认解除')
  assert.equal((await vault()).length,3)
  await click('remove-note')
  await host.locator('.sheet').waitFor({state:'hidden'})
  assert.equal((await vault()).length,2)
  assert.equal(await b.child.locator('[data-virtualized-turn]').count(),2)
  await b.child.reload()
  await b.root.locator('.stage:not(.room) .phone .folio-page .piece').first().waitFor()
  assert.equal(await b.root.getAttribute('data-view'),null)
  assert.equal(await b.child.locator('[data-virtualized-turn]').count(),2)
  assert.equal((await vault()).length,2)
  await click('exit')
  await p.goto(other);await ready();await click('toc');await click('notes-view')
  assert.equal(await host.locator('.note-row').count(),0,'unrelated conversation must not see other notes')
  assert.equal((await vault()).length,2)
  await p.goto(legacy);await ready();await click('toc');await click('notes-view')
  assert.equal(await host.locator('.note-row').count(),2)
  await host.locator('.note-row').filter({hasText:'以前的页边问题'}).click()
  assert.equal(await host.locator('.sheet .saved-answer').innerText(),'旧版页边回复')
  assert.equal(await host.locator('.sheet [data-act=continue-note]').innerText(),'另开分支')
  await click('continue-note')
  await host.locator('.fork-panel').waitFor()
  await click('cancel-branch')
  assert.deepEqual((await allRows()).filter(r=>r.book==='fixture-legacy'),legacyRows)
  log('upgraded existing v1 database preserving all notes, two-step unlink removed only the local relationship and left the native thread intact')
  assert.deepEqual(errors,[])
  log('two independent native branches, in-place multi-turn continuation, full-page reader, titles, previews, main continuation, browser reload and per-conversation isolation OK')
}finally{
  if(ctx)await ctx.close()
  if(dirname(temp)===process.cwd()&&temp.startsWith(resolve('composer-test-')))await rm(temp,{recursive:true,force:true,maxRetries:3})
}
