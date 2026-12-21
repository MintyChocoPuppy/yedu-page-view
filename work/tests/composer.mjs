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
for(const f of ['worker.js','reader.js'])await copyFile(join(original,f),join(ext,f))

function pairedSite(){
  const ed=document.querySelector('.ProseMirror')
  const form=ed.closest('form')
  const thread=document.querySelector('.thread-scroll-container')
  const list=document.querySelector('#transcript')
  const originalForm=form.parentElement
  let serial=0
  function add(prompt,answer,token,live){
    const turn=document.createElement('div')
    turn.setAttribute('data-virtualized-turn','')
    turn.innerHTML='<div data-turn-key="row-'+token+'"><div data-turn-transcript><div data-accepted-prompt-id="prompt-'+token+'"><div data-user-message-bubble="true"><div class="whitespace-pre-wrap"></div></div></div><div data-turn-response><div data-final-response data-chatgpt-assistant-response><div data-response-body><div data-dil-source-message-id="reply-'+token+'"><div data-dil-response></div></div></div></div></div></div></div>'
    const content=turn.querySelector('[data-dil-response]')
    turn.querySelector('.whitespace-pre-wrap').textContent=prompt
    if(live)turn.dataset.isStreaming='true'
    content.innerHTML=answer
    list.append(turn)
    return {turn,content}
  }
  add('初始问题','<h1>一、坐标</h1><p>平面上的每个点都可以用一对坐标描述。</p><p>测试选中文字和原生编辑器。</p><h1>二、长度</h1><p>这是下一页的内容。</p><h1>三、角度</h1><p>原来最后一页的内容。</p>','initial')
  if(sessionStorage.previous)list.innerHTML=sessionStorage.previous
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
    const token='turn-'+serial
    const title='<h2>补充解释 '+serial+'</h2>'
    const answer=title+'<p>来自追问的解释 '+serial+'</p><div data-d-component="card"><button data-toggle aria-pressed="false">切换图表</button></div>'
    const {turn,content}=add(value,title,token,true)
    ed.innerHTML='<p><br></p>'
    const stop=form.querySelector('[type=submit]')
    stop.setAttribute('data-testid','stop-button')
    thread.scrollTop=thread.scrollHeight
    setTimeout(()=>{content.innerHTML=answer},260)
    setTimeout(()=>{
      turn.removeAttribute('data-is-streaming')
      stop.removeAttribute('data-testid')
      sessionStorage.previous=list.innerHTML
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
  await ctx.route('**/*',r=>{
    if([url,other].includes(r.request().url()))return r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:fixture})
    if(!r.request().url().endsWith('favicon.ico'))errors.push('unexpected request')
    return r.abort()
  })
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:9500})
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
  const vault=()=>sw.evaluate(async()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('folio-local')
    req.onsuccess=()=>{const db=req.result;const read=db.transaction('notes').objectStore('notes').getAll()
      read.onsuccess=()=>{db.close();resolve(read.result)}
      read.onerror=()=>reject('read')}
    req.onerror=()=>reject('open')
  }))
  const log=msg=>console.log('Isolated MV3: '+msg)
  await p.goto(url);await ready()
  const original=await pages()
  await click('toc');await host.locator('.outline-item').filter({hasText:'一、坐标'}).click()
  const originalPage=await cur()
  const formHandle=await owner.evaluateHandle(n=>({n,parent:n.parentNode,ed:n.querySelector('[role=textbox]')}))
  const same=async()=>assert(await formHandle.evaluate(({n,parent,ed})=>n.isConnected&&n.parentNode===parent&&ed===document.querySelector('form [role=textbox]')))
  const selected=await select()
  await click('quote-ask')
  await same()
  assert.equal(await owner.evaluate(n=>n.matches(':popover-open')),true)
  assert.equal(await owner.locator('button').count(),4)
  assert.equal(await host.locator('.stage:not([hidden])[inert]').count(),1)
  assert((await ed.innerText()).includes(selected))
  assert.equal(await owner.getAttribute('data-content-changed'),'true')
  await owner.locator('[aria-label="模型"]').click()
  await p.getByRole('menuitem',{name:'模型甲'}).click()
  assert.equal(await owner.getAttribute('data-model'),'a')
  await ed.fill('先不要发送的临时输入稿')
  await click('ask-main')
  await click('resume')
  await same()
  assert.deepEqual(await vault(),[])
  await select();await click('quote-ask')
  assert.equal(await ed.innerText(),'先不要发送的临时输入稿')
  await click('insert-quote')
  assert((await ed.innerText()).includes('先不要发送的临时输入稿'))
  assert((await ed.innerText()).includes(selected))
  await ed.fill('解释坐标的两个数字？')
  await ed.press('Enter')
  const side=host.locator('.sheet:not([hidden])[data-type=chat]')
  await side.waitFor({state:'attached'})
  await side.locator('.note-answer .card').waitFor({state:'attached'})
  await host.locator('.track .answering').waitFor({state:'detached'})
  await same()
  assert.equal(await cur(),originalPage)
  assert.deepEqual(await pages(),original)
  assert.equal(await side.locator('.note-question').count(),1)
  const saved=await vault()
  assert.equal(saved.length,1)
  assert.equal(saved[0].book,'fixture-original')
  assert.equal(saved[0].item.exchanges[0].complete,true)
  assert.equal(saved[0].item.anchor.quote,selected)
  assert(!JSON.stringify(saved).includes('临时输入稿'))
  assert(!JSON.stringify(saved).includes('原来最后一页的内容'))
  assert(!await p.evaluate(()=>Object.keys(localStorage).length))
  await side.locator('.card').click()
  await p.locator('[data-folio-live] [data-toggle]').click()
  await click('resume')
  assert.equal(await side.locator('.card .chosen').count(),1)
  await click('save')
  log('original ProseMirror-style contenteditable, attachment/menu controls, contained selection, native draft, grouped answer and nested original widget OK')
  await click('note')
  await click('new-note')
  await host.locator('.sheet textarea').fill('本地独立便条')
  await click('save')
  await click('toc')
  await click('notes-view')
  assert.equal(await host.locator('.note-row').count(),2)
  await click('close-map')
  await click('ask');await click('ask-main')
  await ed.fill('正文后续问题')
  await owner.locator('[type=submit]').click()
  await host.locator('.track .thumb').nth(original.length).waitFor({state:'attached'})
  await p.locator('[data-is-streaming]').waitFor({state:'detached'})
  await p.waitForTimeout(350)
  const now=await pages()
  assert(now.some(s=>s.includes('正文后续问题')))
  assert(!now.some(s=>s.includes('解释坐标的两个数字')))
  assert(!now.some(s=>s.includes('来自追问的解释 1')))
  assert(now.some(s=>s.includes('来自追问的解释 2')))
  assert.equal(await cur(),String(now.length))
  await p.reload();await ready()
  assert.deepEqual(await pages(),now)
  await click('toc');await click('notes-view')
  assert.equal(await host.locator('.note-row').count(),2)
  await host.locator('.note-row').filter({hasText:'本地独立便条'}).click()
  assert.equal(await cur(),originalPage)
  assert.equal(await host.locator('.sheet textarea').inputValue(),'本地独立便条')
  await click('save')
  await click('exit')
  await p.goto(other);await ready()
  await click('toc');await click('notes-view')
  assert.equal(await host.locator('.note-row').count(),0,'unrelated conversation must not see other notes')
  assert.equal((await vault()).length,2)
  assert.deepEqual(errors,[])
  log('exact production worker DB persisted two notes; continuation, reload, untouched normal turns and per-conversation separation OK')
}finally{
  if(ctx)await ctx.close()
  if(dirname(temp)===process.cwd()&&temp.startsWith(resolve('composer-test-')))await rm(temp,{recursive:true,force:true,maxRetries:3})
}
