import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtemp,readFile,writeFile,copyFile,mkdir,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {output,hitControl} from './paths.mjs'

const folder=await mkdtemp(resolve('pagination-test-')),ext=join(folder,'unpacked')
const release=fileURLToPath(new URL('页读-Chrome',output))
await mkdir(ext)
const manifest=JSON.parse(await readFile(join(release,'manifest.json'),'utf8'))
manifest.host_permissions=manifest.optional_host_permissions
delete manifest.optional_host_permissions
await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest))
for(const name of ['reader.js','worker.js','connect.html','connect.js',...Object.values(manifest.icons)])await copyFile(join(release,name),join(ext,name))
const previous=process.env.FOLIO_PREVIOUS_BUNDLE
if(previous)await copyFile(previous,join(ext,'before.js'))

const para=(prefix,n)=>Array.from({length:n},(_,i)=>'<p>'+prefix+'条目 '+(i+1)+'</p>').join('')
const sequence='（辅助说明）：“脚步轻快，穿过花园。”🧑‍🎓🌿'.repeat(70)
const emphasis='<p data-d-component="text">'+'甲乙丙丁'.repeat(10)+'正文中<span data-d-component="text"><strong>这是行内加粗文字不应另起一行结束语</strong></span>。</p>'
const html='<meta charset="utf-8"><main><article data-message-author-role="assistant" data-message-id="a"><div class="markdown">'+
  '<h1>第一章 连续文字</h1>'+emphasis+
  '<h1>第二章 一行溢出</h1>'+para('二',18)+
  '<h1>第三章 调整分界</h1>'+para('三',22)+
  '<h1>第四章 图卡</h1><p>操作下面的图形。</p><div data-d-component="card"><p>完整图卡</p><button>切换</button></div>'+
  '<h1>第五章 长文</h1><p><em>'+sequence+'</em></p>'+
  '</div></article><article data-message-author-role="user" data-message-id="u"><p>另一个问题</p></article>'+
  '<article data-message-author-role="assistant" data-message-id="b"><p>第二轮的正文。</p></article></main>'
let ctx
try{
  ctx=await chromium.launchPersistentContext(join(folder,'profile'),{viewport:{width:1707,height:932},channel:'chromium',headless:true,args:['--proxy-server=http://127.0.0.1:9','--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking']})
  ctx.setDefaultTimeout(5200)
  const errors=[]
  ctx.on('weberror',e=>errors.push(e.error().message))
  await ctx.route('https://**/*',r=>r.request().url().startsWith('https://chatgpt.com/c/fixture-')?
    r.fulfill({status:200,contentType:'text/html;charset=utf-8',body:html}):r.abort())
  const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:10500})
  const page=ctx.pages()[0],root=page.locator('#folio-root'),stage=root.locator('.stage')
  const act=k=>hitControl(root,k)
  const url=key=>'https://chatgpt.com/c/'+key
  const place=async (book,write)=>sw.evaluate(async({book,write})=>{
    const db=await database()
    return new Promise((res,rej)=>{
      const tx=db.transaction('places',write?'readwrite':'readonly')
      const store=tx.objectStore('places')
      const req=write?store.put({book,id:'',place:write}):store.get([book,''])
      tx.oncomplete=()=>res(req.result?.place);tx.onabort=()=>rej(tx.error)
    })
  },{book,write})
  const attach=async(file='reader.js')=>{
    await sw.evaluate(async({url,file})=>{
      const list=(await chrome.tabs.query({})).filter(t=>t.url===url)
      if(list.length!==1)throw Error('Wrong test tab')
      await chrome.scripting.executeScript({target:{tabId:list[0].id},files:[file]})
    },{url:page.url(),file})
    await stage.locator(':scope>.phone .folio-page .piece').first().waitFor()
    await act('home')
  }
  const snapshot=()=>stage.locator(':scope>.film .track>.thumb').evaluateAll(ts=>ts.map(t=>
    [...t.querySelectorAll('.piece')].map(f=>[f.classList[1],f.dataset.key,+f.style.height.replace('px',''),f.querySelector('.body').textContent])))
  const entire=parts=>parts.flat().map(b=>b[3]).join('')
  const check=async()=>{
    const snap=await snapshot()
    assert(snap.every(parts=>parts.length))
    const starts=snap.map(parts=>parts[0][0]==='title'?parts[0][3]:'').filter(Boolean)
    assert.equal(starts.length,5)
    assert.equal(snap.flat().filter(x=>x[0]==='card').length,1)
    assert(snap.at(-1)[0][3].includes('另一个问题'))
    assert.equal(snap.flat().filter(x=>x[3].includes('🌿')).map(b=>b[3]).join(''),sequence)
    return snap
  }
  let older
  for(const height of [652,736]){
    const key='fixture-old-'+height
    const seed={page:0,key:'abc',start:0,cue:'def'}
    if(height===736)seed.bodyHeight=736 // earlier records had no height at all
    await place(key,seed)
    await page.goto(url(key))
    let before
    if(previous){
      await attach('before.js')
      before=await check()
      await act('exit')
    }
    await attach()
    assert.equal(await stage.getAttribute('data-flow'),'1')
    assert.equal(await stage.getAttribute('data-height'),String(height))
    const old=await check()
    if(before)assert.deepEqual(old,before,'breaks, text, IDs and heights must match the previous release')
    await page.reload()
    await stage.locator('.folio-page .piece').first().waitFor()
    assert.deepEqual(await snapshot(),old)
    assert.equal((await place(key)).flow,undefined)
    assert.equal(await stage.locator('.flow-prose,.flow-gap-12,.flow-gap-10').count(),0)
    if(height===736)older=old
    await act('exit')
    console.log('Legacy',height,'preserved',old.length,'pages, recalculated with the same legacy rules. Compared with prior bundle:',!!before)
  }
  const key='fixture-fresh'
  await page.goto(url(key))
  await attach()
  const now=await check()
  assert.equal(await stage.getAttribute('data-flow'),'2')
  assert.equal(await stage.getAttribute('data-height'),'736')
  assert.equal(entire(now),entire(older))
  assert.equal((await place(key)).flow,2)
  const sections=(s,prefix)=>s.map(g=>g.filter(x=>x[3].startsWith(prefix+'条目')).length).filter(Boolean)
  const second=sections(now,'二'),third=sections(now,'三')
  console.log('One-line overflow before/after',sections(older,'二'),second,'Uneven chapter before/after',sections(older,'三'),third)
  assert.equal(sections(older,'二').length,2)
  assert.deepEqual(second,[18])
  assert.equal(third.length,2)
  assert(Math.abs(third[0]-third[1])<=2)
  assert.equal(now.length+1,older.length)
  assert(now[0][1][2]<older[0][1][2])
  const inline=stage.locator(':scope>.phone .flow-prose span[data-k=text]')
  assert.equal(await inline.evaluate(el=>getComputedStyle(el).display),'inline')
  assert(await inline.evaluate(el=>{
    const p=el.parentElement
    const a=document.createRange(),b=document.createRange()
    a.selectNodeContents(el);b.selectNodeContents(p.lastChild)
    return Math.abs([...a.getClientRects()].at(-1).bottom-b.getBoundingClientRect().bottom)<2
  }),'full stop should stay with emphasized text')
  const long=now.flat().filter(b=>b[3].includes('🌿'))
  assert(long.length>=2)
  for(const x of long)assert.doesNotMatch(x[3],/^[，。、！？：）”]|[（“]$/u)
  await act('overview')
  const grid=stage.locator('.collection .mini-page')
  assert(await grid.evaluateAll(nodes=>nodes.every(n=>n.scrollHeight<=n.clientHeight+1)))
  await act('close-map')
  await page.setViewportSize({width:870,height:855})
  assert.deepEqual(await snapshot(),now)
  await page.reload()
  await stage.locator('.folio-page .piece').first().waitFor()
  assert.equal(await stage.getAttribute('data-flow'),'2')
  assert.deepEqual(await snapshot(),now)
  assert.deepEqual(errors,[])
  console.log('New book keeps all text, prompts, chapters, graphemes, card, inline punctuation and stable pagination across resize and refresh.')
}finally{
  await ctx?.close()
  await rm(folder,{recursive:true,force:true,maxRetries:4,retryDelay:250})
}
