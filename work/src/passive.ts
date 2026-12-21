// Passive, bounded DOM trees shared by the short-lived paper and local notes.
// No source HTML, handlers, external resource URLs, arbitrary styles or forms.
export type Part=string|[string,[string,string][],Part[]]
const tags=new Set('div span b i em strong cite sub sup mark small u del s kbd br hr blockquote pre code ol ul li dl dt dd p table thead tbody tfoot tr th td caption figure figcaption h1 h2 h3 h4 h5 h6 details summary img svg g path rect circle ellipse text tspan polyline polygon line'.split(' '))
const svgTags=new Set('svg g path rect circle ellipse text tspan polyline polygon line'.split(' '))
const attrs=/^(class|alt|dir|open|rowspan|colspan|start|data-(k|level|diagram|edge|align|justify|fill|weight|sized|tone|connector|open)|d|x|y|dx|dy|cx|cy|r|rx|ry|viewBox|width|height|points|transform|stroke-linecap|stroke-linejoin|stroke-dasharray|preserveAspectRatio|fill-opacity|dominant-baseline|font-weight|stroke-width|fill|stroke|opacity|font-size|text-anchor|x1|y1|x2|y2)$/
const inline=/^(height|width|aspect-ratio|background-color|color|--columns)$/
export function encode(n:Node,mini:boolean,note=false,depth=0):Part{
  if(depth>64){if(note)throw Error('depth');return ''}
  if(n.nodeType===3)return n.textContent||''
  if(!(n instanceof Element)||!tags.has(n.localName))return ''
  if(note&&n instanceof HTMLImageElement&&!/^data:image\/(png|jpeg|webp|avif|gif|svg\+xml)[;,]/i.test(n.src))return ['span',[['class','placeholder']],[n.alt||'原图 · 点击查看']]
  const a:[string,string][]=[]
  for(const attr of n.attributes)if(attrs.test(attr.name)&&(!note||attr.name!=='data-open'))a.push([attr.name,attr.value])
  if(n instanceof HTMLElement)for(const k of n.style)if(inline.test(k))a.push(['~'+k,n.style.getPropertyValue(k)])
  if(note&&n instanceof HTMLImageElement&&n.src.length>48000)return ['span',[['class','placeholder']],[n.alt||'原图 · 点击查看']]
  if(!mini&&n instanceof HTMLImageElement&&n.src.length<350000&&n.src.startsWith('data:image/'))a.push(['src',n.src])
  return [n.localName,a,[...n.childNodes].map(c=>encode(c,mini,note,depth+1))]
}
export function decode(part:Part,depth=0):Node{
  if(depth>64)throw Error("depth")
  if(typeof part==='string')return document.createTextNode(part)
  const [name,properties,children]=part
  if(!tags.has(name))return document.createTextNode('')
  const n=svgTags.has(name)?document.createElementNS('http://www.w3.org/2000/svg',name):document.createElement(name)
  for(const [k,v] of properties){
    if(k==='src'&&name==='img'&&/^data:image\/(png|jpeg|webp|avif|gif|svg\+xml)[;,]/i.test(v)){n.setAttribute(k,v);continue}
    if(/[<>\\]|url\s*\(|var\s*\(/i.test(v))continue
    if(k.startsWith('~')&&inline.test(k.slice(1)))n.style.setProperty(k.slice(1),v)
    else if(attrs.test(k))n.setAttribute(k,v)
  }
  for(const child of children)n.append(decode(child,depth+1))
  return n
}
