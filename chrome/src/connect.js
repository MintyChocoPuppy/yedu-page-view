const site={origins:['https://chatgpt.com/*']}
const button=document.getElementById('toggle')
const statusText=document.getElementById('status')
const back=document.getElementById('back')
const backLabel=document.getElementById('back-label')
let closeOnly=false
async function goBack(){
  if(back.disabled)return
  if(closeOnly){window.close();return}
  back.disabled=true
  try{
    const result=await chrome.runtime.sendMessage({scope:'folio-settings-1',op:'return'})
    if(result?.ok){window.close();return}
  }catch{}
  statusText.textContent='原书页已关闭或已切换到其他对话。可以关闭设置，阅读位置已保留。'
  backLabel.textContent='关闭设置'
  closeOnly=true
  back.disabled=false
}
back.addEventListener('click',goBack)
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.isComposing&&!e.repeat){e.preventDefault();void goBack()}
})
void chrome.runtime.sendMessage({scope:'folio-settings-1',op:'source'}).then(r=>{
  if(!r?.ok){closeOnly=true;backLabel.textContent='关闭设置'}
}).catch(()=>{closeOnly=true;backLabel.textContent='关闭设置'})
let enabled=false
async function render(){
  enabled=await chrome.permissions.contains(site)
  button.textContent=enabled?'关闭自动衔接':'开启自动衔接'
  button.classList.toggle('off',enabled)
  document.getElementById('label').textContent=enabled?'已开启自动接入':'手动点击接入'
  button.disabled=false
}
button.addEventListener('click',async()=>{
  button.disabled=true
  try{
    const ok=await (enabled?chrome.permissions.remove(site):chrome.permissions.request(site))
    statusText.textContent=ok?(closeOnly?'设置已保存。':'设置已保存。点击「返回原书页」或按 Esc 继续阅读。'):'权限没有改变，仍可手动接入。'
  }catch{statusText.textContent='设置未能更改。可在分支标签页手动点击页读。'}
  await render()
})
window.addEventListener('focus',render)
void render()
