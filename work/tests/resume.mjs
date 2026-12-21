import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtemp,readFile,writeFile,copyFile,mkdir,rm} from 'node:fs/promises'
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {output,hitControl} from './paths.mjs'
import {fixture} from './fixture.mjs'

// There is no toolbar in headless Chromium. Pre-grant the isolated test copy
// access to the intercepted origin only. No registered content scripts. After
// the first injection the actual worker must perform all further reattachments.
const temp=await mkdtemp(resolve('resume-test-')),ext=join(temp,'unpacked')
await mkdir(ext)
const production=fileURLToPath(new URL('页读-Chrome',output))
const manifest=JSON.parse(await readFile(join(production,'manifest.json'),'utf8'))
assert.deepEqual(manifest.permissions,['activeTab','scripting'])
assert(!manifest.host_permissions&&!manifest.content_scripts)
manifest.host_permissions=manifest.optional_host_permissions
delete manifest.optional_host_permissions
await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest))
for(const name of ['reader.js','connect.html','connect.js',...Object.values(manifest.icons)])await copyFile(join(production,name),join(ext,name))
const marker='const provisional=new Map()'
// A worker-created background navigation can start before Playwright attaches.
// Start this specific test tab blank, then load the expected URL under route
// interception. The navigation goes only to the synthetic book fixture.
const worker=(await readFile(join(production,'worker.js'),'utf8'))
  .replace("url:origin+path,active:true","url:'about:blank',active:true")
assert(worker.includes(marker)&&worker.includes("url:'about:blank',active:true"))
await writeFile(join(ext,'worker.js'),worker.replace(marker,marker+'\nself.forgetTabs=()=>{trips.clear();openTabs.clear();provisional.clear();ownBoot.clear();journeys.clear()}'))
let ctx
try{
  ctx=await chromium.launchPersistentContext(join(temp,'profile'),{channel:'chromium',headless:true,args:['--proxy-server=http://127.0.0.1:9','--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking','--no-first-run']})
  ctx.setDefaultTimeout(6500)
  const errors=[],url='https://chatgpt.com/c/fixture-original'
  ctx.on('weberror',e=>errors.push(e.error().message))
  await ctx.route('https://**/*',r=>r.request().url().startsWith('https://chatgpt.com/c/fixture-')?
    r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:fixture}):r.abort())
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:11000})
  const p=ctx.pages()[0],root=p.locator('#folio-root')
  const main=root.locator('.stage > .phone .folio-page')
  const act=k=>hitControl(root,k)
  const wait=i=>root.locator('.stage > .phone .folio-page[data-page="'+i+'"]').waitFor()
  const attach=page=>sw.evaluate(async url=>{
    const tabs=await chrome.tabs.query({})
    const t=tabs.filter(t=>t.url===url)
    if(t.length!==1)throw Error('wrong tab')
    await chrome.scripting.executeScript({target:{tabId:t[0].id},files:['reader.js']})
  },page.url())
  const forget=()=>sw.evaluate(()=>self.forgetTabs())
  const get=table=>sw.evaluate(async name=>new Promise((resolve,reject)=>{
    const db=indexedDB.open('folio-local')
    db.onsuccess=()=>{
      const read=db.result.transaction(name).objectStore(name).getAll()
      read.onsuccess=()=>{resolve(read.result);db.result.close()}
      read.onerror=()=>reject('read')
    }
    db.onerror=()=>reject('open')
  }),table)
  const signatures=()=>root.locator('.stage > .film .track > .thumb').allTextContents()
  await p.goto(url)
  assert.equal(await root.count(),0)
  await attach(p);await main.locator('.piece').first().waitFor()
  const before=await signatures()
  await act('home');await act('next')
  await wait(2)
  const text=await main.textContent()
  await forget()
  await p.reload();await wait(2)
  assert.equal(await main.textContent(),text)
  assert.deepEqual(await signatures(),before)
  await p.evaluate(()=>{
    const replica=document.querySelector('#transcript').cloneNode(true)
    replica.querySelector('[data-dil-response]').insertAdjacentHTML('afterbegin','<h1>增补前言</h1><p>在旧章节之前插入一页。</p>')
    sessionStorage.setItem('saved:'+location.pathname,replica.innerHTML)
  })
  await p.reload();await wait(3)
  assert.equal(await main.textContent(),text)
  await p.evaluate(()=>sessionStorage.removeItem('saved:'+location.pathname))
  await p.reload();await wait(2)
  assert.equal(await main.textContent(),text)
  console.log('Chapter inserted before the bookmark, then removed: the same passage restored on pages 2 → 3 → 2')
  await act('exit')
  await p.reload()
  await p.waitForTimeout(450)
  assert.equal(await root.count(),0,'explicit exit must disable auto-resume')
  await attach(p);await wait(2)
  assert.equal((await get('places')).length,1)
  assert(!JSON.stringify(await get('places')).includes('坐标'))
  console.log('Toolbar-only start, automatic reload after volatile state loss, explicit exit, original text and compact reading location OK')
  await p.setViewportSize({width:1707,height:932})
  const widths=[]
  for(const factor of [1,.8,1.1,1.25,1.5,1.75,2,1]){
    const actual=await sw.evaluate(async ({factor,url})=>{
      const t=(await chrome.tabs.query({})).find(t=>t.url===url)
      await chrome.tabs.setZoom(t.id,factor)
      return chrome.tabs.getZoom(t.id)
    },{factor,url})
    assert(Math.abs(actual-factor)<.01)
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    const info=await root.locator('.stage').evaluate(s=>{
      const boxes=[...s.querySelectorAll(':scope > .phone,:scope > .spread-layer > .spread-page')].map(n=>n.getBoundingClientRect()).sort((a,b)=>a.left-b.left)
      return {width:innerWidth,cols:+s.dataset.columns,n:boxes.length,
        valid:boxes.every((b,i)=>b.left>=-.9&&b.right<=innerWidth+.9&&b.top>=-.9&&b.bottom<=innerHeight+.9&&
          b.height>=innerHeight*.885&&(!i||b.left>=boxes[i-1].right))}
    })
    widths.push(info.width)
    assert(info.valid,JSON.stringify({factor,info}))
    assert.equal(info.cols,4)
    assert.equal(info.n,Math.min(info.cols,before.length))
    assert.equal(await main.getAttribute('data-page'),'2')
    assert.deepEqual(await signatures(),before)
    if([.8,1.25,2].includes(factor)){
      const box=await main.boundingBox()
      await p.mouse.move(box.x+box.width*.85,box.y+box.height*.45)
      await p.mouse.down({button:'right'})
      await p.mouse.move(box.x+box.width*.24,box.y+box.height*.45,{steps:10})
      await p.mouse.up({button:'right'})
      await wait(3)
      await p.keyboard.press('ArrowLeft')
      await wait(2)
    }
  }
  assert(new Set(widths).size>4)
  console.log('Real Chrome tab zoom 80–200%, four slots, no overflow or repagination. Viewport widths',widths)
  for(const via of ['button','escape']){
    await act('page-ask')
    const settingsReady=ctx.waitForEvent('page')
    await act('fork-options')
    const settings=await settingsReady
    await settings.waitForURL(/connect\.html$/)
    await settings.locator('#toggle:not(:disabled)').waitFor()
    assert.equal(await settings.locator('#back-label').textContent(),'返回原书页')
    await forget()
    const gone=settings.waitForEvent('close')
    if(via==='escape')await settings.keyboard.press('Escape').catch(e=>{if(!settings.isClosed())throw e})
    else await settings.locator('#back').click()
    await gone
    await root.locator('.fork-panel').waitFor({state:'detached'})
    await wait(2)
    assert.equal(ctx.pages().length,1)
  }
  console.log('Settings button and Escape return to the verified original book and dismiss the gate without changing permissions OK')
  await act('page-ask')
  const created=ctx.waitForEvent('page')
  await act('create-branch')
  const child=await created
  await child.waitForURL(/fixture-child-/)
  const ref=child.url()
  const room=child.locator('#folio-root')
  const side=room.locator('.branch-sheet')
  const edit=child.locator('form:popover-open .ProseMirror')
  const action=k=>hitControl(room,k)
  const back=()=>side.locator('[data-act=branch-home]').click()
  await edit.waitFor()
  await edit.fill('一个独立例题')
  await edit.press('Enter')
  await side.locator('.note-answer').filter({hasText:'延伸'}).waitFor()
  await child.locator('[data-talvt-turn-state=in_progress]').waitFor({state:'detached'})
  await side.locator('.note-state').filter({hasText:'独立聊天'}).waitFor({state:'attached'})
  await action('read-note')
  const atNote=i=>room.locator('.leaf .folio-page[data-page="'+i+'"]').waitFor()
  await hitControl(room,'home',true)
  await hitControl(room,'next',true)
  await atNote(2)
  await forget()
  await child.reload()
  await atNote(2)
  assert.equal(await room.locator('.backdrop-book .folio-page').getAttribute('data-page'),'2')
  await room.locator('[data-leaf=back]').click()
  await back()
  await root.locator('.sheet:not([hidden]) .note-question').waitFor()
  assert.equal(ctx.pages().length,2)
  for(const reload of [false,true]){
    await child.bringToFront()
    await action('room-exit')
    await room.waitFor({state:'detached'})
    if(reload)await child.reload()
    await forget()
    await p.bringToFront()
    await act('continue-note')
    await edit.waitFor()
    assert.equal(child.url(),ref)
    assert.equal(ctx.pages().length,2)
    await action('resume')
    await back()
    await wait(2)
  }
  console.log('Same native branch tab reused after closing reader, manual refresh and worker suspension OK')
  await p.bringToFront()
  await act('save');await act('exit')
  await p.reload()
  await forget()
  await child.bringToFront()
  await back()
  await root.locator('.sheet:not([hidden]) .note-question').waitFor()
  await wait(2)
  assert.equal(ctx.pages().length,2)
  assert.deepEqual(await signatures(),before)
  assert.equal((await get('notes')).length,1)
  assert.equal((await get('places')).length,2)
  assert.equal(await p.locator('form .ProseMirror').innerText(),'先不要发送的临时输入稿')
  await child.goto('https://chatgpt.com/c/fixture-another')
  await forget()
  await p.bringToFront()
  const event=ctx.waitForEvent('page')
  await act('continue-note')
  const fresh=await event
  await fresh.goto(ref)
  await fresh.locator('form:popover-open').waitFor()
  assert.equal(child.url(),'https://chatgpt.com/c/fixture-another')
  assert.equal(await room.count(),0)
  await p.bringToFront();await act('continue-note')
  assert.equal(ctx.pages().length,3)
  assert.equal(ctx.pages().filter(t=>t.url()===ref).length,1)
  assert.equal((await get('notes')).length,1)
  await p.bringToFront()
  await act('save');await act('page-ask')
  const stale=ctx.waitForEvent('page')
  await act('fork-options')
  const dialog=await stale
  await dialog.locator('#toggle:not(:disabled)').waitFor()
  await p.goto('https://chatgpt.com/c/fixture-changed')
  await dialog.locator('#back').click()
  await dialog.locator('#back-label').filter({hasText:'关闭设置'}).waitFor()
  assert.equal(p.url(),'https://chatgpt.com/c/fixture-changed')
  const closed=dialog.waitForEvent('close')
  await dialog.keyboard.press('Escape').catch(e=>{if(!dialog.isClosed())throw e});await closed
  assert.deepEqual(errors,[])
  console.log('Parent reattachment, wrong-route rejection, one replacement tab, unchanged drafts, pages and note count OK')
}finally{
  if(ctx)await ctx.close()
  if(dirname(temp)===process.cwd()&&temp.startsWith(resolve('resume-test-')))await rm(temp,{recursive:true,force:true,maxRetries:3})
}
