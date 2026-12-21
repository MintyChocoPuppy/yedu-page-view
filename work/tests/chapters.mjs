import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {output,hitControl} from './paths.mjs'
const bundle=await readFile(new URL('页读-Chrome/reader.js',output),'utf8')
const browser=await chromium.launch({headless:true})
const text='甲段，第一行的内容。乙段❄️，汉字不会分开。🧑‍⚕️🌿'.repeat(70)
const longIntro='长段落与前面相邻的标题留在一页。'.repeat(45)
const fixture=[
  '<div data-message-author-role="user"><h1>用户问题</h1></div>',
  '<article data-message-author-role="assistant" data-message-id="a"><div class="markdown">',
  '<h1>原理与练习</h1><p>序言</p>',
  '<h1>一、初识</h1><h1>（一）先看这个问题</h1><h2>1. 完整内容</h2>',
  '<p id="long">'+text+'</p>',
  '<p><strong>关键词</strong>和尾部普通正文在一起。</p>',
  '<div data-d-component="grid"><div data-d-component="grid-item"><h1>卡片标题一</h1></div><div><h2>卡片标题二</h2></div></div>',
  '<p><strong>二、进阶</strong></p><p>'+longIntro+'</p>',
  '<div role="heading" aria-level="2">例题与解释</div><p>解释正文。</p>',
  '<h3>例题一</h3><p>第一题的内容。</p><h3>例题二</h3><p>第二题的内容。</p>',
  '<div data-d-component="title" data-d-size="xl">三、观察</div>',
  '<div data-d-component="card" id="tall"><h1>内部标题</h1><p>'+longIntro+'</p><button>展开提示</button></div>',
  '<h2>尝试</h2><div data-d-component="card"><div data-d-component="title">练习反馈</div>',
  ...Array.from({length:6},(_,i)=>'<div data-d-component="box"><h2>第 '+(i+1)+' 题</h2><div data-d-component="radio-group" role="radiogroup"><button role="radio" aria-checked="false">A</button><button role="radio" aria-checked="false">B</button></div></div>'),
  '<button>重做</button></div></div></article>',
  '<article data-message-author-role="assistant" data-message-id="b"><h2>第四章 新答复</h2><h3>细节</h3><p>最后的段落</p></article>'
].join('')
const expected=[['原理与练习',1],['一、初识',1],['（一）先看这个问题',2],['1. 完整内容',3],['二、进阶',1],['例题与解释',2],['例题一',3],['例题二',3],['三、观察',1],['尝试',2],['第四章 新答复',1],['细节',2]]
try{
  const ctx=await browser.newContext({viewport:{width:1150,height:899},offline:true,serviceWorkers:'block'})
  const errors=[]
  const page=await ctx.newPage()
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(4500)
  await page.setContent('<main>'+fixture+'</main>')
  const inject=()=>page.addScriptTag({content:bundle})
  await inject()
  const host=page.locator('#folio-root')
  const act=key=>hitControl(host,key)
  const book=host.locator('.folio-page')
  const row=host.locator('.outline-item')
  const rail=host.locator('.track .thumb')
  const current=async()=>Number(await book.getAttribute('data-page'))
  await act('home')
  await act('toc')
  const directory=async()=>row.evaluateAll(items=>items.map(n=>[n.querySelector('.outline-name').textContent,Number(n.dataset.level),Number(n.dataset.page),n.dataset.section]))
  const chapters=await directory()
  assert.deepEqual(chapters.map(([name,level])=>[name,level]),expected)
  const starts=chapters.filter(([,level])=>level===1).map(([, ,p])=>p)
  assert.equal(new Set(starts).size,starts.length,'distinct chapters on fresh pages')
  assert.equal(await host.locator('.outline .branch .mini-page').count(),starts.length)
  assert.equal(await host.locator('.track .thumb[data-start="1"]').count(),starts.length)
  const find=host.locator('.filter')
  await find.fill('例题二')
  assert.equal(await row.count(),1)
  await find.press('Enter')
  const entry=chapters.find(c=>c[0]==='例题二')
  assert.equal(await current(),entry[2])
  assert.equal(await book.locator('.landed .body').textContent(),'例题二')
  assert.equal(await host.locator('[data-act="toc"] span').textContent(),'例题二')
  await act('toc')
  assert.equal(await row.count(),chapters.length)
  assert.equal(await host.locator('.outline-item[aria-current="true"]').getAttribute('data-section'),entry[3])
  await act('grid-view')
  const grid=host.locator('.collection .thumb')
  const snapshot=async()=>grid.evaluateAll(items=>items.map(n=>[...n.querySelectorAll('.piece')].map(el=>[el.classList[1],el.dataset.key,el.querySelector('.body').textContent])))
  const groups=await snapshot()
  const longKey=groups.flat().find(([kind,,label])=>kind==='text'&&label.startsWith('甲段，'))[1]
  assert.equal(groups.flat().filter(x=>x[1]===longKey).map(x=>x[2]).join(''),text)
  for(const [name,level,number,key] of chapters){
    const group=groups[number-1]
    assert.ok(group.some(([kind,id,label])=>kind==='title'&&id===key&&label===name))
    if(level===1)assert.equal(group.find(b=>b[0]!=='user')[1],key)
  }
  assert.ok(groups.every(g=>!['title','quiz'].includes(g.at(-1)[0])),'no stranded heading or quiz title')
  assert.equal(groups.flat().filter(g=>g[0]==='question').length,6)
  assert.equal(groups[chapters[8][2]-1][1][0],'card','tall chart stays with heading')
  assert.equal(groups[chapters[9][2]-1].find(x=>x[0]==='question')[0],'question')
  await act('outline-view')
  for(const [name,level,n,key] of chapters){
    const target=host.locator('.outline-item[data-section="'+key+'"]')
    await target.click()
    assert.equal(await current(),n)
    assert.equal(await book.locator('.landed .body').last().textContent(),name)
    assert.equal(await host.locator('.track .thumb[aria-current=true]').getAttribute('data-jump'),String(n))
    await act('toc')
    assert.equal(await host.locator('.outline-item[aria-current=true]').getAttribute('data-section'),key)
  }
  await act('close-map')
  await act('home')
  await act('toc')
  await act('strip')
  await rail.nth(4).hover()
  await page.mouse.down()
  await rail.nth(1).hover({force:true})
  await page.mouse.up()
  const n=await current()
  assert.ok(n>=3)
  assert.equal(await host.locator('.map:not([hidden])').count(),1)
  assert.equal(await host.locator('.outline-item[aria-current=true] .outline-name').textContent(),await host.locator('[data-act="toc"] span').textContent())
  await page.keyboard.press('Escape')
  await page.setViewportSize({width:393,height:852})
  await page.waitForTimeout(200)
  await act('overview')
  assert.deepEqual(await snapshot(),groups,'resize keeps exactly the same page breaks')
  await grid.nth(1).click()
  const pos=await current()
  await page.evaluate(()=>{document.querySelector('[data-message-id="b"]').insertAdjacentHTML('beforeend','<h2>第五章 新增标题</h2><p>追加的内容</p>')})
  await host.locator('.track [data-chapter="6"]').waitFor({state:'attached'})
  assert.equal(await current(),pos)
  await act('toc')
  assert.deepEqual((await directory()).slice(0,chapters.length),chapters,'outline and pages stable when streaming appends')
  await act('close-map');await act('exit')
  await page.setContent('<main><article data-message-author-role="assistant"><p>正文。</p><ul><li><strong>1. 列表内标题</strong></li></ul></article></main>')
  await inject();await act('toc')
  assert.equal(await row.count(),0)
  assert.equal(await host.locator('.no-heading').count(),1)
  await act('grid-view')
  assert.equal(await grid.count(),1)
  await grid.first().click()
  assert.equal(await current(),1)
  assert.deepEqual(errors,[])
  console.log(chapters.length+' heading links, '+groups.length+' pages; hierarchy, isolation, Unicode, large blocks, filter, rail synchronization, empty outline and streaming append OK')
  await ctx.close()
}finally{await browser.close()}
