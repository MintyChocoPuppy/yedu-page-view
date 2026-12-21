// Invoked only by the user. No always-on host permission, messaging, or data storage.
chrome.action.onClicked.addListener(async tab => {
  if (tab.id == null) return
  const tabId = tab.id
  const badge = async (text, title) => {
    await chrome.action.setBadgeText({text, tabId})
    await chrome.action.setTitle({title, tabId})
  }
  try {
    if (!/^https:\/\/chatgpt\.com\//.test(tab.url || '')) {
      await badge('GPT','请先打开 chatgpt.com 上的对话，再点击页读')
      return
    }
    await chrome.scripting.executeScript({target:{tabId},files:['reader.js']})
    await badge('', '打开或关闭页读')
  } catch {
    await badge('!', '无法打开该页。请刷新 ChatGPT 对话后再试。').catch(()=>{})
  }
})
