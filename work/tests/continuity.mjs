import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {output} from './paths.mjs'
const browser=await chromium.launch({headless:true})
const tests=async()=>{
  const context=await browser.newContext({viewport:{width:1234,height:818},offline:true})
  const page=await context.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5000)
  const r=page.locator('#folio-root')
  const body=r.locator('.folio-page')
  const panel=r.locator('.margin:not([hidden])')
  const press=action=>r.locator('[data-act="'+action+'"]').click()
  const ed=page.locator('#prompt-textarea')
  const form=page.locator('#demo-form')
  const ready=()=>body.locator('.piece').first().waitFor({state:'attached'})
  const boot=async()=>{await page.locator('#folio-reopen').click();await ready()}
  const contents=()=>r.locator('.track>.thumb').evaluateAll(ns=>ns.map(t=>t.querySelector('.mini-page').textContent))
  const state=()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('folio.demo.v3.')).map(k=>JSON.parse(localStorage.getItem(k))))
  try{
    await page.goto(new URL('翻页学习·本地演示.html',output).href)
    await ready();await press('exit')
    await page.evaluate(()=>{
      const root=document.querySelector('#demo-conversation'),thread=document.querySelector('#demo-thread')
      root.style.cssText='height:3500px;position:relative'
      thread.style.height='520px'
      const original=document.querySelector('#demo-form'),form=original.cloneNode(true)
      original.replaceWith(form)
      const ed=form.querySelector('textarea'),send=form.querySelector('[type=submit]')
      send.disabled=false
      let stage='base',text='',hasReply=false,alias='optimistic'
      const mount=()=>{
        const answer=stage==='side'&&thread.scrollTop>1200
        const id=answer?alias:'base'
        const row=document.createElement('article')
        row.setAttribute('data-virtualized-turn','')
        row.style.cssText='position:absolute;inset-inline:0;top:'+(answer?2200:10)+'px'
        row.innerHTML='<div data-turn-key="'+id+'"><div class="user" data-accepted-prompt-id="'+id+'"><div data-user-message-bubble="true"><div class="whitespace-pre-wrap"></div></div></div><div data-turn-response><div data-response-body class="markdown"></div></div></div>'
        row.querySelector('.whitespace-pre-wrap').textContent=answer?text:'初始提问'
        row.querySelector('.markdown').innerHTML=answer?(hasReply?'<h2>原来的签名相符</h2><p>仅此问答的最终回复</p>':'<p>刚刚开始生成…</p>'):
          '<h1>一、基础概念</h1><p>本页引用的正文</p><h1>二、另一页</h1><p>其他文字</p>'
        if(answer&&!hasReply)row.dataset.isStreaming='true'
        root.replaceChildren(row)
      }
      thread.scrollTop=0;mount()
      thread.addEventListener('scroll',mount)
      form.addEventListener('submit',e=>{
        e.preventDefault()
        if(stage==='side'){
          hasReply=true;send.dataset.testid='send-button'
          mount();return
        }
        if(!ed.value.trim())return
        text=ed.value;ed.value=''
        stage='side';send.dataset.testid='stop-button'
        thread.scrollTop=2200;mount()
        setTimeout(()=>{alias='final';mount()},230)
      })
    })
    await boot();await press('toc')
    await r.locator('.outline-item').filter({hasText:'一、基础概念'}).click()
    const before=await contents()
    const original=await body.getAttribute('data-page')
    await press('ask')
    await press('insert-quote')
    assert.ok((await ed.inputValue()).includes('本页引用的正文'))
    assert(!(await ed.inputValue()).includes('其他文字'))
    await ed.fill('请解释本段')
    await form.locator('button').click()
    await panel.locator('.note-answer').waitFor({state:'attached'})
    await page.locator('[data-accepted-prompt-id=final]').waitFor({state:'attached'})
    await page.waitForTimeout(460)
    assert.equal((await state()).length,1)
    assert.equal(await panel.locator('.note-answer .piece').count(),1)
    assert.deepEqual(await contents(),before)
    await press('save')
    await press('ask')
    await form.locator('[data-testid=stop-button]').click()
    await press('resume')
    await r.locator('.track .answering').waitFor({state:'detached'})
    assert.equal(await body.getAttribute('data-page'),original)
    assert.deepEqual(await contents(),before)
    await press('exit')
    const stored=(await state())[0].exchanges[0]
    assert(stored.keys.includes('accepted:final'))
    assert(stored.complete)
    assert(stored.answer.includes('仅此问答的最终回复'))
    assert(!stored.answer.includes('刚刚开始生成'))
    // Only the linked side answer is mounted now. Opening the book must find
    // its original virtual row using the stored offset, without re-pagination.
    await boot()
    await panel.waitFor({state:'attached'})
    assert.equal(await body.getAttribute('data-page'),original)
    assert.deepEqual(await contents(),before)
    assert.ok((await panel.locator('.note-answer').textContent()).includes('仅此问答的最终回复'))
    await press('save')
    assert.equal(await r.locator('.track .thumb[data-notes]').count(),1)
    assert.deepEqual(errors,[])
    console.log('Virtual prompt replacement, native stop, explicit page excerpt, optimistic id replacement, reopening at a side-only turn and original-page relinking OK')
  }finally{await context.close()}
}
try{await tests()}finally{await browser.close()}
