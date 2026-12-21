import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {output} from './paths.mjs'

// Synthetic turns only. Deliver the echo explicitly so returning before the
// site accepts the user message is deterministic, even on slow machines.
const browser=await chromium.launch({headless:true})
async function exercise(variant){
  const ctx=await browser.newContext({offline:true,viewport:{width:1220,height:852}})
  try{
    const page=await ctx.newPage(),errors=[]
    page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(3300)
    const r=page.locator('#folio-root'),sheet=r.locator('.folio-page'),form=page.locator('#demo-form')
    const editor=form.locator('textarea'),side=r.locator('.sheet:not([hidden])[data-type=chat]')
    const click=a=>r.locator('[data-act="'+a+'"]').click()
    const pages=()=>r.locator('.track>.thumb').evaluateAll(ns=>ns.map(n=>n.querySelector('.mini-page').textContent))
    const ready=()=>sheet.locator('.piece').first().waitFor({state:'attached'})
    const open=async()=>{await page.locator('#folio-reopen').click();await ready()}
    const records=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('folio.demo.v3.')).map(k=>JSON.parse(localStorage.getItem(k))))
    await page.goto(new URL('翻页学习·本地演示.html',output).href);await ready();await click('exit')
    await page.evaluate(variant=>{
      const list=document.querySelector('#demo-conversation')
      list.innerHTML='<article data-virtualized-turn="1" data-turn-key="base"><div data-accepted-prompt-id="base"><div data-user-message-bubble><div class="whitespace-pre-wrap">预备问题</div></div></div><div data-turn-response><div class="markdown"><h1>一、原文</h1><p>我要回到这一页。</p><h1>二、下一页</h1><p>正文最后一段。</p></div></div></article>'
      const old=document.querySelector('#demo-form'),form=old.cloneNode(true)
      old.replaceWith(form)
      const editor=form.querySelector('textarea'),send=form.querySelector('button')
      send.disabled=false
      form.addEventListener('submit',e=>{
        e.preventDefault()
        const text=editor.value.trim();if(!text)return
        editor.value=''
        window.echo=()=>{
          const node=document.createElement('article')
          node.setAttribute('data-virtualized-turn','2')
          node.setAttribute('data-turn-key','question')
          node.setAttribute('data-is-streaming','true')
          node.innerHTML=variant==='split'?'<div data-message-author-role="user"><p></p></div>':
            '<div data-accepted-prompt-id="extra"><div data-user-message-bubble><div class="whitespace-pre-wrap"></div></div></div><div data-turn-response></div>'
          node.querySelector('p,.whitespace-pre-wrap').textContent=text
          list.append(node)
          window.reply=()=>{
            let response=node.querySelector('[data-turn-response]')
            if(!response){
              response=document.createElement('article')
              response.setAttribute('data-virtualized-turn','3')
              response.setAttribute('data-turn-key','answer')
              response.setAttribute('data-message-author-role','assistant')
              list.append(response)
            }
            response.innerHTML='<div class="markdown"><p>仅属于该页的解释。</p></div>'
            node.removeAttribute('data-is-streaming')
          }
        }
      })
    },variant)
    await open();await click('toc')
    await r.locator('.outline-item').filter({hasText:'一、原文'}).click()
    const original=await pages(),where=await sheet.getAttribute('data-page')
    await click('ask')
    // IME editing and closing an unsent draft must create no local entry.
    await editor.fill('尚未发送')
    await editor.evaluate(n=>n.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true})))
    await click('resume')
    assert.deepEqual(await records(),[])
    await click('ask')
    assert.equal(await editor.inputValue(),'尚未发送')
    assert.equal(await r.locator('[data-act=ask-margin]').getAttribute('aria-pressed'),'true')
    await editor.fill('这部分可以展开吗？');await form.locator('button').click()
    if(variant==='delayed'||variant==='moved')await click('resume')
    if(variant==='moved')await click('latest')
    assert.deepEqual(await records(),[])
    await page.evaluate(()=>window.echo())
    if(variant==='moved'){
      await r.locator('.track .thumb[data-notes="1"]').waitFor({state:'attached'})
      assert.equal(await side.count(),0)
      assert.equal(await sheet.getAttribute('data-page'),String(original.length))
      await click('toc')
      await r.locator('input.filter').fill('原文')
      assert.equal(await r.locator('.outline-item[data-notes="1"]').count(),1)
      await click('notes-view');await r.locator('.note-row').click()
    }
    await side.waitFor({state:'attached'})
    assert.deepEqual(await pages(),original)
    await page.evaluate(()=>window.reply())
    await side.locator('.note-answer .piece').filter({hasText:'仅属于该页的解释'}).waitFor({state:'attached'})
    await r.locator('.track .answering').waitFor({state:'detached'})
    assert.deepEqual(await pages(),original)
    assert.equal(where,await sheet.getAttribute('data-page'))
    const data=await records()
    assert.equal(data.length,1);assert.equal(data[0].exchanges.length,1)
    assert.equal(data[0].exchanges[0].complete,true)
    assert(!JSON.stringify(data).includes('尚未发送'))
    await click('save');await click('exit');await open()
    assert.deepEqual(await pages(),original)
    await click('toc');await click('notes-view');await r.locator('.note-row').click()
    assert.equal(await sheet.getAttribute('data-page'),where)
    assert.equal(await side.locator('.note-answer .piece').count(),1)
    assert.equal(await side.locator('.note-question').count(),1)
    if(variant==='moved'){
      await click('save');await click('latest');await click('ask')
      assert.equal(await r.locator('[data-act=ask-main]').getAttribute('aria-pressed'),'true')
      await editor.fill('把新问题加入正文。');await form.locator('button').click()
      await page.evaluate(()=>{
        const record=document.createElement('article')
        record.setAttribute('data-virtualized-turn','4')
        record.innerHTML='<div data-accepted-prompt-id="extra-main"><div data-user-message-bubble><div class="whitespace-pre-wrap">把新问题加入正文。</div></div></div><div data-turn-response><p>接下来的内容。</p></div>'
        document.querySelector('#demo-conversation').append(record)
      })
      await sheet.locator('.piece').filter({hasText:'接下来的内容。'}).waitFor({state:'attached'})
      const updated=await pages()
      assert.deepEqual(updated.slice(0,original.length),original,'starting a new question must leave the previous page intact')
      assert.ok(updated.length>original.length)
      assert.equal((await records()).length,1)
    }
    assert.deepEqual(errors,[])
    console.log(variant+' — IME, unsent draft, page retention, side answer and reopening OK')
  }finally{await ctx.close()}
}
try{
  const cases=['delayed','split','moved']
  const results=await Promise.allSettled(cases.map(exercise))
  for(const [i,result] of results.entries())if(result.status==='rejected'){
    console.error(cases[i],result.reason);process.exitCode=1
  }
}finally{await browser.close()}
