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
export const pageHtml='<!doctype html><meta charset=utf-8><style>body{background:white}.thread-scroll-container{height:650px;overflow:auto}form{background:#fff;max-width:550px}.ProseMirror{min-height:42px}button{padding:8px}</style><nav><a data-discover href="/c/mock-spa">分支 · 向量课</a></nav><script>('+chatSite.toString()+')()</script>'
