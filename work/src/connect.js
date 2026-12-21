const site={origins:['https://chatgpt.com/*']}
const button=document.getElementById('toggle')
const statusText=document.getElementById('status')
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
    statusText.textContent=ok?'已更新。请返回原书页继续。':'权限没有改变，仍可手动接入。'
  }catch{statusText.textContent='设置未能更改。可在分支标签页手动点击页读。'}
  await render()
})
window.addEventListener('focus',render)
void render()
