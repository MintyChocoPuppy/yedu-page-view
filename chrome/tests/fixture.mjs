function pairedSite(){
  const ed=document.querySelector('.ProseMirror')
  const form=ed.closest('form')
  const thread=document.querySelector('.thread-scroll-container')
  const list=document.querySelector('#transcript')
  const originalForm=form.parentElement
  let serial=0,branchCount=0
  const copy=/fixture-child/.test(location.pathname)
  const key='saved:'+location.pathname
  if(!copy)ed.querySelector('p').textContent='先不要发送的临时输入稿'
  document.body.dataset.mistakes='0'
  function add(prompt,answer,token,live){
    const turn=document.createElement('div')
    turn.setAttribute('data-virtualized-turn','')
    turn.innerHTML='<div data-turn-key="row-'+token+'"><div data-turn-transcript><div data-accepted-prompt-id="prompt-'+token+'"><div data-user-message-bubble="true"><div class="whitespace-pre-wrap"></div></div></div><div data-turn-response><div data-final-response data-chatgpt-assistant-response><div data-response-body><div data-dil-source-message-id="reply-'+token+'"><div data-dil-response></div></div></div></div></div></div></div>'
    const content=turn.querySelector('[data-dil-response]')
    turn.querySelector('.whitespace-pre-wrap').textContent=prompt
    if(live)turn.setAttribute('data-talvt-turn-state','in_progress')
    content.innerHTML=answer
    list.append(turn)
    return {turn,content}
  }
  add('初始问题','<h1>一、坐标</h1><p>平面上的每个点都可以用一对坐标描述。</p><p>测试选中文字和原生编辑器。</p><h1>二、长度</h1><p>这是下一页的内容。</p><h1>三、角度</h1><p>原来最后一页的内容。</p>',copy?'copied-initial':'initial')
  if(sessionStorage[key])list.innerHTML=sessionStorage[key]
  if(!copy){
    const turn=list.querySelector('[data-virtualized-turn]')
    if(!turn.querySelector('[data-markdown-copy]'))turn.insertAdjacentHTML('beforeend','<div data-markdown-copy><button id="open" aria-label="更多操作" aria-haspopup="menu" aria-expanded="false">…</button></div>')
    const trigger=turn.querySelector('#open')
    trigger.addEventListener('pointerdown',e=>{
      const menu=document.createElement('div')
      menu.id='native-menu'
      menu.setAttribute('role','menu');menu.setAttribute('aria-labelledby',trigger.id)
      menu.setAttribute('data-state','open')
      trigger.setAttribute('aria-controls',menu.id);trigger.setAttribute('aria-expanded','true')
      menu.innerHTML='<div role="menuitem" data-wrong>重试</div><div role="menuitem" data-real>在新聊天中创建分支</div><div role="menuitem" data-wrong>添加到项目来源</div>'
      menu.style.cssText='position:fixed;top:12px;left:20px;background:white'
      const dismiss=()=>{trigger.setAttribute('aria-expanded','false');menu.remove()}
      for(const wrong of menu.querySelectorAll('[data-wrong]'))wrong.onclick=()=>{document.body.dataset.mistakes='1';dismiss()}
      menu.querySelector('[data-real]').onclick=()=>{
        dismiss()
        const address='/c/fixture-child-'+(++branchCount)
        window.open(address,'_blank','noopener')
      }
      document.body.append(menu)
      menu.tabIndex=-1;menu.focus()
      menu.onkeydown=e=>{if(e.key==='Escape')dismiss()}
    })
  }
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
    const token=location.pathname.split('/').pop()+'-turn-'+serial
    const title='<h2>补充解释 '+serial+'</h2>'
    const answer=title+'<p>来自追问的解释 '+serial+'</p><h3>操作练习</h3><div data-d-component="card"><button data-toggle aria-pressed="false">切换图表</button></div><h2>延伸</h2><p>'+('用于分页的坐标示例。'.repeat(110))+'</p>'
    const {turn,content}=add(value,title,token,true)
    ed.innerHTML='<p><br></p>'
    const stop=form.querySelector('[type=submit]')
    stop.setAttribute('aria-label','停止')
    thread.scrollTop=thread.scrollHeight
    setTimeout(()=>{content.innerHTML=answer},260)
    setTimeout(()=>{
      turn.setAttribute('data-talvt-turn-state','complete')
      stop.setAttribute('aria-label','发送')
      sessionStorage[key]=list.innerHTML
    },630)
  }
  ed.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();post()}})
  form.addEventListener('submit',e=>{e.preventDefault();post()})
  form.addEventListener('input',()=>{form.dataset.contentChanged='true'})
  form.dataset.identity=String(form.parentElement===originalForm)
}
export const fixture='<!doctype html><meta charset=utf-8><style>body{background:white;color:#222}.thread-scroll-container{height:650px;overflow-y:auto}.ProseMirror{min-height:40px;background:#eee}form{display:flex;gap:8px;flex-direction:column;max-width:760px;margin:auto;background:#eee}button{padding:10px}form[data-folio-live] p{margin:4px}</style><main class="thread-scroll-container"><div id="transcript" data-virtualized-turns-below="0"></div><div id="form-holder"><form data-chatgpt-composer data-composer-placement="thread"><div class="ProseMirror" contenteditable="true" role="textbox" aria-label="询问 ChatGPT"><p><br></p></div><div><button type="button" aria-label="添加文件等内容">+</button><button type="button" aria-label="模型">模型</button><button type="button" aria-label="听写">语音</button><button type="submit" aria-label="发送">发送</button></div></form></div></main><script>('+pairedSite.toString()+')()</script>'
