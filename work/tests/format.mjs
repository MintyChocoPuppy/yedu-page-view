import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtemp,readFile,writeFile,copyFile,mkdir,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {output,hitControl} from './paths.mjs'
import {fixture} from './fixture.mjs'
const dir=await mkdtemp(resolve('format-test-')),ext=join(dir,'unpacked')
await mkdir(ext)
const release=fileURLToPath(new URL('页读-Chrome',output))
const manifest=JSON.parse(await readFile(join(release,'manifest.json'),'utf8'))
manifest.content_scripts=[{matches:['https://chatgpt.com/c/fixture-*'],js:['reader.js'],run_at:'document_idle'}]
await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest))
for(const f of ['reader.js','worker.js','connect.html','connect.js',...Object.values(manifest.icons)])await copyFile(join(release,f),join(ext,f))
const rich='<h2>读数方法</h2><p>定义 <strong>半径</strong> r<sup>2</sup>，以及 <em>数值</em></p><ol start="3"><li>甲</li><li>乙<ul><li>细分</li></ul></li></ol><table><thead><tr><th>符号</th><th>名称</th></tr></thead><tbody><tr><td>W</td><td>宽度</td></tr><tr><td colspan="2">两列</td></tr></tbody></table><blockquote>要点<br>公式</blockquote><pre><code>one\n\n\n\n  two</code></pre><div data-d-component="card"><button data-toggle aria-pressed="false">切换图表</button></div><p>参考数据<span data-d-component="popover-trigger" role="button" data-d-inline aria-haspopup="dialog"><span data-d-component="badge"><span data-d-component="favicon" role="presentation"><img src="https://example.invalid/icon.png" alt="装饰图"></span><span>图表资料</span> +1</span></span></p><p>末句 <a href="https://example.invalid/noexport" onclick="return false">参考项</a></p>'
const site=fixture.replace(/const answer=title\+[^\n]*/,()=> 'const answer='+JSON.stringify(rich))
assert.notEqual(site,fixture)
let ctx
try{
  ctx=await chromium.launchPersistentContext(join(dir,'profile'),{channel:'chromium',headless:true,args:['--proxy-server=http://127.0.0.1:9','--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking']})
  ctx.setDefaultTimeout(6500)
  const errors=[]
  ctx.on('weberror',e=>errors.push(e.error().message))
  await ctx.route('https://**/*',r=>r.request().url().startsWith('https://chatgpt.com/c/fixture-')?
    r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:site}):r.abort())
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker')
  const book=ctx.pages()[0],root=book.locator('#folio-root'),act=k=>hitControl(root,k)
  const saved=root.locator('.stage > .sheet .note-answer')
  const extract=async n=>n.evaluate(a=>[...a.querySelectorAll('.piece')].map(p=>[p.className,p.querySelector('.body').innerHTML]))
  await book.goto('https://chatgpt.com/c/fixture-original')
  await root.locator('.stage>.phone .folio-page .piece').first().waitFor()
  await act('home')
  const initial=await root.locator('.stage>.film .track>.thumb').allTextContents()
  await act('page-ask')
  const pending=ctx.waitForEvent('page')
  await act('create-branch')
  const c=await pending,cr=c.locator('#folio-root'),reply=cr.locator('.branch-sheet .note-answer')
  const goHome=()=>cr.locator('.branch-sheet [data-act=branch-home]').click()
  await cr.locator('.ask-info').waitFor()
  await c.locator('form .ProseMirror').fill('如何读数？')
  await c.locator('form .ProseMirror').press('Enter')
  await reply.locator('table').waitFor()
  await c.locator('[data-talvt-turn-state=in_progress]').waitFor({state:'detached'})
  await cr.locator('.note-state').filter({hasText:'独立聊天'}).waitFor({state:'attached'})
  const before=await extract(reply)
  assert(before.length>=7)
  await goHome()
  await saved.filter({hasText:'末句'}).waitFor()
  const verify=async()=>{
    assert.equal(await saved.locator('table').count(),1,'reopening must not flatten table cells')
    assert.deepEqual(await extract(saved),before)
    assert.equal(await saved.locator('ol[start="3"] ul li').count(),1)
    assert.equal(await saved.locator('td[colspan="2"]').textContent(),'两列')
    assert.equal(await saved.locator('pre code').textContent(),'one\n\n\n\n  two')
    assert.equal(await saved.locator('script,[href],[onclick],iframe,form,input').count(),0)
    assert.equal(await saved.locator('strong').textContent(),'半径')
    assert.equal(await saved.locator('.source-ref').textContent(),'图表资料 +1')
    assert.equal(await saved.locator('.piece.text .placeholder,.piece.text img').count(),0)
    assert.equal(await saved.locator('.piece.text[data-open] .source-ref').count(),1)
    assert.deepEqual(await root.locator('.stage>.film .track>.thumb').allTextContents(),initial)
  }
  await verify()
  await act('save')
  await act('note')
  await verify()
  await book.reload()
  await saved.filter({hasText:'末句'}).waitFor()
  await verify()
  await act('read-note')
  await root.locator('.leaf .piece').first().waitFor({state:'attached'})
  assert(await root.locator('.leaf .track table').count()>0)
  await root.locator('[data-leaf=back]').click()
  await saved.locator('.source-ref').click()
  await c.locator('[data-folio-live] [data-d-component=popover-trigger]').waitFor()
  await cr.locator('[data-act=resume]').click()
  await cr.locator('[data-leaf=back]').click()
  await goHome()
  await verify()
  await saved.locator('.card[data-open]').click()
  await c.locator('[data-folio-live] [data-toggle]').waitFor()
  await cr.locator('[data-act=resume]').click()
  await cr.locator('[data-leaf=back]').click()
  await goHome()
  await verify()
  // Simulate a plain-text record from 0.5.2. Preserve IDs and every question.
  await cr.locator('[data-act=room-exit]').click()
  const record=await sw.evaluate(async()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('folio-local')
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('notes','readwrite'),s=tx.objectStore('notes')
      const r=s.getAll()
      r.onsuccess=()=>{
        const row=r.result[0]
        const e=row.item.exchanges[0]
        if(!e.layout||JSON.stringify(e).includes('noexport')){tx.abort();return}
        delete e.layout
        e.answer+='\n\n\n\n\n\n'
        s.put(row)
        tx.oncomplete=()=>{db.close();resolve(row.id)}
      }
      tx.onabort=()=>reject(new Error('Missing layout or unsafe stored URL'))
    }
  }))
  await book.reload()
  await saved.filter({hasText:'末句'}).waitFor()
  assert(!(await saved.textContent()).includes('\n\n\n\n\n\n'))
  assert.equal(await root.locator('.stage>.sheet').getAttribute('data-note-id'),record)
  await act('open-branch')
  await reply.locator('table').waitFor()
  await goHome()
  await saved.locator('table').waitFor()
  await verify()
  assert.equal(await root.locator('.stage>.sheet').getAttribute('data-note-id'),record)
  assert.equal(ctx.pages().length,2)
  assert.deepEqual(errors,[])
  console.log('Native and reopened note structure identical after closing, refreshing, reading full screen and recovering a legacy note. Widget reopened, book unchanged, no page URLs persisted.')
}finally{
  await ctx?.close()
  await rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:300})
}
