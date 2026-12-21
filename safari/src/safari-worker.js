// Nonpersistent Safari event page. No scripting/documentIds API required.
// The static, top-frame launcher is present only on an authorized chatgpt.com site.
chrome.action?.onClicked?.addListener(async tab=>{
  if(!Number.isInteger(tab.id)||tab.incognito)return
  try{await chrome.tabs.sendMessage(tab.id,{scope:'folio-mobile-1',op:'toggle'})}catch{}
})
async function attachReader(id,path,reloadOnly=false){
  try{
    const result=await chrome.tabs.sendMessage(id,{scope:'folio-mobile-1',op:'attach',path,reload:reloadOnly})
    return !!result?.ok
  }catch{return false}
}
async function mobileEntry(c,m){
  if(m.reload&&await viewFor(c))return {ok:true,start:true}
  const t=ticketFor(c)
  return {ok:true,start:!!(t?.ready&&!t.manual&&(t.expected===c.path||t.candidate===c.tab))}
}
