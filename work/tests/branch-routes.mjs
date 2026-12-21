import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtemp,readFile,writeFile,copyFile,mkdir,rm} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {output} from './paths.mjs'

const temp=await mkdtemp(resolve('branch-routes-'))
const ext=join(temp,'ext')
const release=fileURLToPath(new URL('页读-Chrome',output))
await mkdir(ext)
const manifest=JSON.parse(await readFile(join(release,'manifest.json'),'utf8'))
assert(!manifest.content_scripts&&!manifest.host_permissions)
assert.deepEqual(manifest.optional_host_permissions,['https://chatgpt.com/*'])
manifest.content_scripts=[{matches:['https://chatgpt.com/c/mock-*','https://chatgpt.com/c/local-chatgpt*'],js:['reader.js'],run_at:'document_idle'}]
await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest))
for(const f of ['worker.js','reader.js','connect.html','connect.js'])await copyFile(join(release,f),join(ext,f))
// Test-only hook to discard volatile Maps where a real MV3 worker would
// suspend. The message handlers and storage code remain the release code.
const workerFile=join(ext,'worker.js')
const worker=await readFile(workerFile,'utf8')
const marker='const provisional=new Map()'
assert.equal(worker.split(marker).length,2)
await writeFile(workerFile,worker.replace(marker,marker+'\nself.suspendFixture=()=>{trips.clear();openTabs.clear();provisional.clear();ownBoot.clear()}'))

function chatSite(){
  const original='/c/mock-book'
  const second=location.pathname.startsWith('/c/local-chatgpt')?'/c/mock-restored':'/c/mock-spa'
  const draft='/c/local-chatgpt%3A00000000-0000-0000-0000-000000000001'
  let selected
  const render=(path)=>{
    const parent=path===original
    let target=[...document.querySelectorAll('.thread-scroll-container')].find(t=>t.dataset.path===path)
    if(!target){
      target=document.createElement('div')
      target.className='thread-scroll-container'
      target.dataset.path=path
      const key=parent?'initial':'new'
      target.innerHTML='<div data-virtualized-turn><div data-accepted-prompt-id="'+key+'"><div data-user-message-bubble><span class="whitespace-pre-wrap">请讲解向量</span></div></div><div data-talvt-turn-state="complete"><div data-turn-response><div class="markdown"><h1>一、向量</h1><p>方向和大小。</p><div data-d-component="card"><button data-toggle>原始状态</button></div><h1>二、应用</h1><p>这是最后一个章节。</p></div></div><div data-markdown-copy><button aria-label="更多操作" aria-haspopup="menu" id="more-'+key+'">…</button></div></div></div><form data-chatgpt-composer><div role="textbox" contenteditable="true" class="ProseMirror"><p>'+(parent?'保留在正文的草稿':'')+'</p></div><button type="submit" aria-label="发送">发送</button></form>'
      const turn=target.querySelector('[data-talvt-turn-state]')
      const trigger=target.querySelector('[aria-haspopup]')
      if(!parent){
        const link=path==='/c/mock-wrong'?'/c/mock-wrong-parent':original
        turn.insertAdjacentHTML('beforeend','<div class="related"><div>接续自 <a data-discover href="'+link+'">向量课</a></div></div>')
        if(path==='/c/mock-different')target.querySelector('.markdown').innerHTML='<p>另一条回答完全不同</p>'
        if(path==='/c/mock-existing')turn.parentElement.insertAdjacentHTML('afterend','<div data-virtualized-turn><div data-accepted-prompt-id="later"><div data-user-message-bubble>另一个分支的提问</div></div><div data-turn-response><h2>答案</h2><p>既有解答</p></div></div>')
      }
      trigger.addEventListener('pointerdown',()=>{
        const m=document.createElement('div')
        m.setAttribute('role','menu')
        m.setAttribute('aria-labelledby',trigger.id)
        trigger.setAttribute('aria-expanded','true')
        m.innerHTML='<button role=menuitem>在新聊天中创建分支</button>'
        document.body.append(m)
        m.firstChild.onclick=()=>{
          m.remove()
          trigger.setAttribute('aria-expanded','false')
          document.body.dataset.creates=''+(Number(document.body.dataset.creates||0)+1)
          route(draft)
        }
      })
      target.querySelector('[data-toggle]')?.addEventListener('click',e=>e.target.textContent='可操作')
      target.querySelector('form').onsubmit=e=>{
        e.preventDefault()
        if(parent){document.body.dataset.error='wrong chat';return}
        const ed=target.querySelector('[role=textbox]')
        const row=document.createElement('div')
        row.setAttribute('data-virtualized-turn','')
        row.innerHTML='<div data-accepted-prompt-id="submitted"><div data-user-message-bubble></div></div><div data-turn-response><h2>一、问题的分析</h2><p>仅属于当前分支。</p><h2>二、例题</h2><p>再试一次。</p></div>'
        row.querySelector('[data-user-message-bubble]').textContent=ed.innerText
        ed.innerHTML='<p><br></p>'
        target.querySelector('form').before(row)
        if(path===draft)setTimeout(()=>{
          target.dataset.path=second
          history.replaceState({},'',second)
        },310)
      }
      document.body.append(target)
    }
    if(selected)selected.style.display='none'
    selected=target
    target.style.display=''
    document.title=parent?'向量课':'分支 · 向量课'
  }
  function route(path){
    history.pushState({},'',path)
    // Simulate an SPA keeping inactive threads connected. During the delay
    // the old editor is the only visible one, even though the URL is new.
    setTimeout(()=>render(path),780)
  }
  document.addEventListener('click',e=>{
    if(e.target.matches('a[data-discover]')){e.preventDefault();route(e.target.pathname)}
  })
  render(location.pathname)
}
const pageHtml='<!doctype html><meta charset=utf-8><style>body{background:white}.thread-scroll-container{height:650px;overflow:auto}form{background:#fff;max-width:550px}.ProseMirror{min-height:42px}button{padding:8px}</style><nav><a data-discover href="/c/mock-spa">分支 · 向量课</a></nav><script>('+chatSite.toString()+')()</script>'
let ctx
try{
  const errors=[]
  ctx=await chromium.launchPersistentContext(join(temp,'profile'),{channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking','--no-first-run']})
  ctx.setDefaultTimeout(7600)
  ctx.on('weberror',e=>errors.push(e.error().message))
  const url='https://chatgpt.com/c/mock-'
  const localUrl='https://chatgpt.com/c/local-chatgpt%3A00000000-0000-0000-0000-000000000001'
  await ctx.route('**/*',r=>r.request().url().startsWith(url)||r.request().url()===localUrl?r.fulfill({body:pageHtml,contentType:'text/html;charset=utf-8'}):r.abort())
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:11500})
  const rows=()=>sw.evaluate(async()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('folio-local')
    req.onsuccess=()=>{const db=req.result;const read=db.transaction('notes').objectStore('notes').getAll()
      read.onsuccess=()=>{db.close();resolve(read.result)};read.onerror=()=>reject('read')}
  }))
  const page=ctx.pages()[0]
  const host=page.locator('#folio-root')
  const action=k=>host.locator('[data-act="'+k+'"]').click()
  const paper=host.locator('.stage .phone .folio-page')
  const editor=page.locator('form:popover-open .ProseMirror')
  const saved=page.locator('[data-path="/c/mock-book"] .ProseMirror')
  await page.goto(url+'book')
  await action('toc')
  await host.locator('.outline-item').filter({hasText:'一、向量'}).click()
  const parent=await paper.textContent(), num=await paper.getAttribute('data-page')
  const count=await host.locator('.track > .thumb').count()
  await action('ask');await action('create-branch')
  await page.waitForURL(/\/c\/local-chatgpt%3A/)
  await page.waitForTimeout(360)
  assert.equal(await host.locator('.fork-panel').count(),1)
  assert.equal(await page.locator('form:popover-open').count(),0)
  await editor.waitFor()
  assert.equal(await host.getAttribute('data-view'),'branch')
  assert.equal(await paper.getAttribute('data-page'),num)
  assert.equal(await paper.textContent(),parent)
  assert.equal(await editor.innerText().then(s=>s.trim()),'')
  assert.equal(await saved.textContent(),'保留在正文的草稿')
  assert.equal((await rows()).length,0,'a provisional branch must not be stored')
  assert.match(await host.locator('.ask-info').textContent(),/首次发送后保存/)
  await action('resume')
  await paper.locator('.card').click()
  await page.locator('[data-folio-live] [data-toggle]').click()
  assert.equal(await page.locator('[data-path="/c/mock-book"] [data-toggle]').textContent(),'原始状态')
  await action('resume')
  await action('continue-note')
  await editor.fill('这个分支的问题')
  await page.locator('form:popover-open button[type=submit]').click()
  await host.locator('.branch-sheet .note-question').filter({hasText:'这个分支的问题'}).waitFor()
  await page.waitForURL(url+'spa')
  await host.locator('.branch-sheet .note-state').filter({hasText:'独立聊天'}).waitFor()
  assert.equal((await rows())[0].item.branch.path,'/c/mock-spa')
  assert(!JSON.stringify(await rows()).includes('local-chatgpt'))
  await host.locator('.branch-sheet [data-act=branch-home]').click()
  await page.waitForURL(url+'book')
  await host.locator('.stage:not(.room) .sheet .note-question').waitFor()
  assert.equal(await paper.getAttribute('data-page'),num)
  assert.equal(await paper.textContent(),parent)
  assert.equal(await host.locator('.track > .thumb').count(),count)
  assert.equal(await saved.textContent(),'保留在正文的草稿')
  assert.equal(await host.locator('.track>[data-notes]').count(),1)
  assert.equal(ctx.pages().length,1)
  await action('continue-note')
  await page.waitForURL(url+'spa')
  await editor.waitFor()
  assert.equal(await host.getAttribute('data-view'),'branch')
  assert.equal(await host.locator('.branch-sheet .note-question').count(),1)
  await editor.fill('留在分支的草稿')
  await action('ask-main')
  await page.waitForURL(url+'book')
  await host.locator('.ask-info[data-mode=main]').waitFor()
  assert.equal(await editor.innerText(),'保留在正文的草稿')
  assert.equal(await page.locator('[data-path="/c/mock-spa"] .ProseMirror').textContent(),'留在分支的草稿')
  await action('resume')
  assert.equal(ctx.pages().length,1)
  assert.equal(await page.locator('body').getAttribute('data-creates'),'1')
  assert.equal(await page.locator('body').getAttribute('data-error'),null)
  assert.equal((await rows()).length,1)
  console.log('SPA branch: delayed source link, provisional to durable ID, inherited widget, return to original page, reuse and separate drafts OK')
  const existing=await ctx.newPage()
  await existing.goto(url+'existing')
  const existingHost=existing.locator('#folio-root')
  await existingHost.locator('[data-act=exit]').click()
  await page.bringToFront()
  await action('ask')
  await action('attach-branch')
  await host.locator('.fork-panel').filter({hasText:'等待已有分支'}).waitFor()
  for(const key of ['wrong','different']){
    const wrong=await ctx.newPage()
    await wrong.goto(url+key)
    await wrong.locator('#folio-root .stage:not(.room) .phone').waitFor()
    assert.equal(await wrong.locator('form:popover-open').count(),0)
    assert.equal((await rows()).length,1)
    await wrong.close()
  }
  await existing.bringToFront()
  await existing.reload()
  await existingHost.locator('.branch-sheet .note-question').waitFor()
  assert.equal(await existingHost.locator('.branch-sheet .note-question').textContent(),'另一个分支的提问')
  assert.equal(await existingHost.locator('.branch-sheet .note-answer').textContent(),'答案既有解答')
  assert.equal(await existing.locator('form:popover-open').count(),0)
  await host.locator('.fork-panel').waitFor({state:'detached'})
  assert.equal(await page.locator('body').getAttribute('data-creates'),'1')
  const savedRows=await rows()
  assert.equal(savedRows.length,2)
  assert(savedRows.every(v=>v.item.exchanges.length===1))
  assert(savedRows.every(v=>!JSON.stringify(v).includes('留在分支的草稿')&&!JSON.stringify(v).includes('留在正文的草稿')))
  assert.deepEqual(errors,[])
  console.log('Manual recovery: pre-existing tab, no extra fork, rejected wrong parent and wrong answer, only post-fork question saved OK')
  const narrow=await ctx.newPage()
  await narrow.setViewportSize({width:393,height:852})
  await narrow.goto(url+'book')
  const phone=narrow.locator('#folio-root')
  const go=k=>phone.locator('[data-act="'+k+'"]').click()
  await go('toc')
  await phone.locator('.outline-item').filter({hasText:'一、向量'}).click()
  const current=await phone.locator('.folio-page').getAttribute('data-page')
  await go('ask');await go('create-branch')
  await narrow.locator('form:popover-open').waitFor()
  assert.equal(await phone.locator('.branch-sheet.compact').count(),1)
  assert.equal(await phone.locator('.stage .backdrop-book .folio-page').getAttribute('data-page'),current)
  await go('resume')
  await go('expand-note')
  await phone.locator('.leaf [data-leaf=toc]').click()
  assert.equal(await phone.locator('.leaf .outline-item').count(),1)
  await phone.locator('.leaf [data-leaf=grid-view]').click()
  assert.equal(await phone.locator('.leaf .collection .thumb').count(),1)
  await phone.locator('.leaf .collection .thumb').first().click()
  await phone.locator('.leaf [data-leaf=back]').click()
  await phone.locator('.branch-sheet [data-act=branch-home]').click()
  await narrow.waitForURL(url+'book')
  await phone.locator('.stage:not(.room) .phone .folio-page .piece').first().waitFor()
  assert.equal(await phone.locator('.folio-page').getAttribute('data-page'),current)
  assert.equal(await narrow.locator('[data-path="/c/mock-book"] .ProseMirror').textContent(),'保留在正文的草稿')
  assert.deepEqual(await rows(),savedRows)
  assert.deepEqual(errors,[])
  console.log('393 x 852 compact branch, fullscreen note navigation, exit without sending, original page/draft restored and no orphan note OK')
  const uncommitted=await ctx.newPage()
  await uncommitted.goto(localUrl)
  const room=uncommitted.locator('#folio-root')
  await room.locator('[data-act=exit]').click()
  await narrow.bringToFront()
  await go('ask');await go('attach-branch')
  await phone.locator('.fork-panel').filter({hasText:'等待已有分支'}).waitFor()
  await uncommitted.bringToFront()
  await uncommitted.reload()
  await room.locator('.branch-sheet').waitFor()
  await phone.locator('.fork-panel').waitFor({state:'detached'})
  await sw.evaluate(()=>self.suspendFixture())
  const before=ctx.pages().length
  await room.locator('.branch-sheet [data-act=branch-home]').click()
  await narrow.waitForFunction(()=>document.visibilityState==='visible')
  assert.equal(uncommitted.url(),localUrl)
  assert.equal(await room.locator('.branch-sheet').count(),1)
  assert.equal(narrow.url(),url+'book')
  assert.equal(await phone.locator('.folio-page').getAttribute('data-page'),current)
  assert.equal(ctx.pages().length,before)
  assert.deepEqual(await rows(),savedRows)
  assert.deepEqual(errors,[])
  console.log('Worker suspension: temporary branch focused its separate parent tab without navigating, duplicating or saving the unsent branch OK')
  // The first committed message can reach the server long after the worker
  // lost all volatile state. Verify the reply reaches the correct open book.
  await uncommitted.bringToFront()
  await room.locator('.branch-sheet [data-act=continue-note]').click()
  const childDraft=uncommitted.locator('form:popover-open .ProseMirror')
  await childDraft.fill('长时间阅读后的新问题')
  await sw.evaluate(()=>self.suspendFixture())
  assert.deepEqual(await rows(),savedRows)
  await uncommitted.locator('form:popover-open button[type=submit]').click()
  await uncommitted.waitForURL(url+'restored')
  await room.locator('.branch-sheet .note-state').filter({hasText:'独立聊天'}).waitFor()
  await phone.locator('.track>[data-notes="3"]').waitFor({state:'attached'})
  await sw.evaluate(()=>self.suspendFixture())
  await room.locator('.branch-sheet [data-act=branch-home]').click()
  await phone.locator('.sheet .note-question').filter({hasText:'长时间阅读后的新问题'}).waitFor()
  const endRows=await rows()
  assert.equal(endRows.length,3)
  const restored=endRows.find(n=>n.child==='mock-restored')
  assert.equal(restored.item.exchanges.length,1)
  assert.equal(restored.item.exchanges[0].complete,true)
  assert.equal(restored.item.exchanges[0].question,'长时间阅读后的新问题')
  assert(!JSON.stringify(endRows).includes('local-chatgpt'))
  assert.equal(ctx.pages().length,before)
  assert.equal(await phone.locator('.folio-page').getAttribute('data-page'),current)
  assert.equal(await phone.locator('.stage > .phone > .track > .thumb').count(),count)
  assert.deepEqual(errors,[])
  console.log('First send after worker suspension: durable branch URL and reply captured, corresponding book updated in place, same anchor and original page count OK')
}finally{
  if(ctx)await ctx.close()
  if(dirname(temp)===process.cwd()&&temp.startsWith(resolve('branch-routes-')))await rm(temp,{recursive:true,force:true,maxRetries:3})
}
