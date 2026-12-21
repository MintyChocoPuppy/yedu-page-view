import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {readFile} from 'node:fs/promises'
import {output} from './paths.mjs'

// Identical text, but a placeholder illustration is replaced by a much
// taller SVG after the reader has started measuring the conversation.
const browser=await chromium.launch({headless:true})
const demo=await readFile(new URL('翻页学习·本地演示.html',output),'utf8')
try{
  const p=await browser.newPage({viewport:{width:1707,height:932}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.setDefaultTimeout(5300)
  await p.route('**/*',r=>r.request().url()==='https://example.test/geometry'?r.fulfill({body:demo,contentType:'text/html;charset=utf-8'}):r.abort())
  await p.goto('https://example.test/geometry')
  const h=p.locator('#folio-root'),s=h.locator('.stage > .phone .folio-page')
  const rail=h.locator('.stage > .phone .track > .thumb')
  const act=k=>h.locator('[data-act="'+k+'"]').click()
  const at=async i=>{await h.locator('.stage > .phone .folio-page[data-page="'+i+'"]').waitFor()}
  await at(1)
  await act('exit')
  const mount=async tall=>{
    await p.evaluate(tall=>{
      const thread=document.querySelector('#demo-conversation')
      const node=document.createElement('article')
      node.setAttribute('data-message-author-role','assistant')
      node.setAttribute('data-message-id','fixture-1')
      node.innerHTML='<h1>一、前言</h1><p>开场。</p><h1>二、配图</h1><p>这里是一张加载中的图。</p>'+
        '<div id="live-graphic" data-d-component="card"><button>展开新的图例</button><svg viewBox="0 0 300 '+(tall?470:80)+'"><rect width="100" height="80"/></svg></div>'+
        '<p>本段是读者上一次停留的段落。'.concat('上文术语及图示复习。'.repeat(14),'</p><h1>三、回顾</h1><p>结尾。</p>')
      thread.replaceChildren(node)
      node.querySelector('button').onclick=()=>node.querySelector('svg').setAttribute('viewBox','0 0 300 60')
    },tall)
    await p.locator('#folio-reopen').click()
    await s.locator('.piece').first().waitFor({state:'attached'})
  }
  await mount(true)
  const initial=await rail.allTextContents()
  assert.equal(initial.length,4)
  await act('home');await act('next');await act('next')
  await at(3)
  const passage=await s.textContent()
  assert(passage.startsWith('本段是读者'))
  await act('exit')
  await mount(false)
  assert.equal(await rail.count(),4,'reload immediately reserves the prior height')
  assert.equal(await s.textContent(),passage)
  await act('exit')
  await p.evaluate(()=>{
    const key='folio.place.book'
    const at=JSON.parse(localStorage.getItem(key))
    if(!at.cards?.length)throw Error('missing card height')
    delete at.cards
    localStorage.setItem(key,JSON.stringify(at))
  })
  await mount(false)
  assert.equal(await rail.count(),3)
  await p.locator('#live-graphic svg').evaluate(n=>n.setAttribute('viewBox','0 0 300 470'))
  await at(3)
  await rail.nth(3).waitFor({state:'attached'})
  assert.equal(await s.textContent(),passage)
  assert.deepEqual(await rail.allTextContents(),initial)
  await act('prev');await at(2)
  const key=await s.locator('.card').getAttribute('style')
  await s.locator('.card').click()
  await p.locator('#live-graphic:popover-open button').click()
  await act('resume')
  await s.locator('.card svg[viewBox="0 0 300 60"]').waitFor({state:'attached'})
  assert.equal(await s.locator('.card').getAttribute('style'),key)
  assert.equal(await rail.count(),4)
  await act('next');await at(3)
  assert.equal(await s.textContent(),passage)
  await act('exit')
  await mount(false)
  assert.equal(await rail.count(),4)
  await rail.nth(3).waitFor({state:'detached',timeout:7500})
  assert.equal(await rail.count(),3,'a permanently shorter card must release the placeholder')
  assert.deepEqual(errors,[])
  console.log('Warm and cold reload, delayed SVG with identical text, restored passage, interaction height lock and release of stale dimensions OK')
}finally{await browser.close()}
