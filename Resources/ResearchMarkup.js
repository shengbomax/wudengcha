'use strict'
// Shared by the two packaged, offline views. Dynamic values must still be
// escaped as text by the views. Parse only into an inert template, validate
// the complete fragment and import nodes without a second HTML parse.
const PuerMarkup=(()=>{
  const html=new Set(('article aside b blockquote br button dd details div dl dt fieldset footer form '+
    'h1 h2 h3 h4 header hr img input label legend li nav option p pre progress section select small span '+
    'strong summary textarea ul').split(' '))
  const vector=new Set(['svg','path','rect'])
  const attributes=new Set(('accept alt autocapitalize autocomplete autofocus checked class disabled for hidden '+
    'id inputmode label lang max maxlength min minlength multiple name novalidate open pattern placeholder '+
    'readonly required role rows selected spellcheck step tabindex title translate type value').split(' '))
  const geometry=new Set(['d','height','preserveaspectratio','rx','ry','viewbox','width','x','y'])
  const parser=new DOMParser()
  const invalid=()=>Error('无法安全显示此内容。')
  function check(element){
    const svg=element.namespaceURI==='http://www.w3.org/2000/svg'
    const tag=element.localName
    if(svg?!vector.has(tag):element.namespaceURI!=='http://www.w3.org/1999/xhtml'||!html.has(tag))throw invalid()
    for(const attr of element.attributes){
      const key=attr.name.toLowerCase()
      if(attr.namespaceURI!==null)throw invalid()
      if(attributes.has(key)||/^(?:aria|data)-[a-z0-9-]+$/.test(key))continue
      if(svg&&geometry.has(key))continue
      if(tag==='img'&&key==='src'&&attr.value==='Detective.png')continue
      throw invalid()
    }
  }
  function render(target,markup){
    if(typeof markup!=='string'||!(target instanceof Element))throw invalid()
    if(!markup){target.replaceChildren();return}
    const doc=parser.parseFromString('<!doctype html><body><template>'+markup+'</template>','text/html')
    const template=doc.body?.firstElementChild
    if(!template||template.localName!=='template'||doc.body.childNodes.length!==1)throw invalid()
    for(const element of template.content.querySelectorAll('*'))check(element)
    const fragment=document.importNode(template.content,true)
    target.replaceChildren(fragment)
  }
  return Object.freeze({render})
})()
