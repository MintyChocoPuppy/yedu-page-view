export const output=new URL(process.env.FOLIO_STAGE==='1'?'../stage/':'../../outputs/',import.meta.url)
// Navigate through real UI surfaces. The controls live inside the on-demand
// strip, and destructive commands require opening the note menu first.
export async function hitControl(root,key,leaf=false,touch=false){
  const action=touch?'tap':'click'
  const target=root.locator('[data-'+(leaf?'leaf':'act')+'="'+key+'"]').first()
  if(['home','latest','prev','next','overview-count'].includes(key)){
    const panel=root.locator(leaf?'.leaf':'.stage')
    if(!await target.isVisible())await panel.locator(':scope > .phone [data-locator]')[action]()
  }
  if(['read-note','remove-note'].includes(key)&&!await target.isVisible()){
    await root.locator('[data-act=note-menu]')[action]()
  }
  await target[action]()
}
