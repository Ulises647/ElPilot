import {openZip,limit,legacyWord} from './containers.mjs';

const element = name => document.createElement(name);
const hasText = el => Boolean(el.textContent.trim() || el.querySelector('img,hr,table'));
function splitDocument(root) {
  const sections=Array.from(root.children).filter(hasText);
  if(!sections.length) throw Error('invalidDocument');
  limit(sections.length<=2000);
  return sections;
}
function plainWord(bytes) {
  const root=element('main');
  for (const part of legacyWord(bytes).split('\f')) {
    const page=element('article'), text=element('pre');
    text.textContent=part;
    page.append(text);
    root.append(page);
  }
  return splitDocument(root);
}

// A template's document stays inert. Rebuild approved nodes in a new document
// tree. Do not insert input HTML, SVG, CSS rules, event handlers or links.
function staticHtml(bytes) {
  limit(bytes.length<=24*1024*1024);
  const source=element('template');
  source.innerHTML=new TextDecoder().decode(bytes);
  const allow=new Set(('article section main h1 h2 h3 h4 h5 h6 div span p aside pre code blockquote '+
    'em strong b i u s sub sup hr br small kbd mark ul ol li dl dt dd table caption thead tbody tfoot tr th td '+
    'figure figcaption img details summary address header footer').split(' '));
  const ignore=new Set('style title script iframe object embed audio video source noscript template canvas form input button textarea svg math link base meta'.split(' '));
  let count=0;
  function copy(input,out,depth=0) {
    limit(++count<=60000 && depth<90);
    if(input.nodeType===3) {out.append(input.data);return}
    if(input.nodeType!==1 || ignore.has(input.localName) || input.namespaceURI!=='http://www.w3.org/1999/xhtml') return;
    const tag=input.localName;
    const el=allow.has(tag)?element(tag):out;
    if(tag==='img') {
      const data=input.getAttribute('src')||'';
      if(!/^data:image\/(?:png|jpe?g|webp|gif|bmp);base64,[a-z0-9+/=\s]+$/i.test(data)) {
        if(input.alt) out.append(input.alt);
        return;
      }
      el.src=data;
      el.alt=input.alt;
    }
    if(el!==out) {
      if(tag==='details') el.open=true;
      // Copy only explicit, valid signed 32-bit list numbering overrides.
      const numberAttr=tag==='ol'?'start':tag==='li'&&input.parentElement?.localName==='ol'?'value':null;
      if(numberAttr) {
        const value=input.getAttribute(numberAttr)?.trim();
        const number=Number(value);
        if(value && /^[+-]?\d+$/.test(value) && Number.isInteger(number) &&
           number>=-2147483648 && number<=2147483647) el.setAttribute(numberAttr,String(number));
      }
      if(tag==='td'||tag==='th') {
        el.colSpan=Math.min(20, input.colSpan);
        const rows=input.getAttribute('rowspan')?.trim();
        // Zero would extend through the entire row group. Keep the default of one.
        if(rows && /^\d+$/.test(rows)) el.rowSpan=Math.min(20, Number(rows)||1);
        if(tag==='th' && ['row','col','rowgroup','colgroup'].includes(input.scope)) el.scope=input.scope;
      }
      for(const key of ['fontWeight','fontStyle','textAlign','textDecorationLine','verticalAlign']) {
        if(input.style[key] && !input.style[key].includes('(')) el.style[key]=input.style[key];
      }
      if(['rtl','ltr','auto'].includes(input.dir)) el.dir=input.dir;
      out.append(el);
    }
    for(const child of input.childNodes) copy(child,el,depth+1);
  }
  const root=element('main');
  let pages=[...source.content.querySelectorAll('.slide,[data-slide],.slides > section,.page,[data-page]')];
  if(pages.length<2) pages=[...source.content.querySelectorAll('section')];
  limit(pages.length<=4000);
  const breaks=new Set(pages.length>=2 ? pages:[]);
  const wrappers=new Set();
  for(const page of breaks) {
    for(let p=page.parentElement;p && !wrappers.has(p);p=p.parentElement) wrappers.add(p);
  }
  // Retain introductory and closing material outside slide containers.
  let page;
  function segment(node,depth=0) {
    limit(depth<90);
    if(node.nodeType===1 && ignore.has(node.localName)) return;
    if(wrappers.has(node) && !breaks.has(node)) {
      for(const child of node.childNodes) segment(child,depth+1);
      return;
    }
    if(!page || breaks.has(node)) {
      if(node.nodeType===3 && !node.data.trim()) return;
      page=element('article');
      root.append(page);
    }
    copy(node,page);
    if(breaks.has(node)) page=null;
  }
  for(const node of source.content.childNodes) segment(node);
  return splitDocument(root);
}

const attr=(e,name='val')=>e?.getAttribute('w:'+name)??e?.getAttribute(name);
const first=(e,name)=>e.getElementsByTagNameNS('*',name)[0];
const flag=(e,name)=>{
  const node=first(e,name);
  return !!node && !['false','0','off'].includes(attr(node));
};
function xml(bytes) {
  const str=new TextDecoder().decode(bytes);
  if(/<!DOCTYPE|<!ENTITY/i.test(str)) throw Error('invalidDocument');
  const doc=new DOMParser().parseFromString(str,'application/xml');
  if(first(doc,'parsererror')) throw Error('invalidDocument');
  limit(doc.getElementsByTagName('*').length<=130000);
  return doc;
}
const child=(e,name)=>Array.from(e?.children||[]).find(n=>n.localName===name);
function numbering(doc){
  const abstract=new Map(), instances=new Map();
  for(const node of doc.documentElement.children){
    if(node.localName==='abstractNum'){
      const level=Array.from(node.children).find(n=>n.localName==='lvl'&&attr(n,'ilvl')==='0');
      if(level)abstract.set(attr(node,'abstractNumId'),level);
    }else if(node.localName==='num')instances.set(attr(node,'numId'),node);
  }
  const definitions=new Map();
  for(const [id,node] of instances){
    const override=Array.from(node.children).find(n=>n.localName==='lvlOverride'&&attr(n,'ilvl')==='0');
    const level=child(override,'lvl')||abstract.get(attr(child(node,'abstractNumId')));
    const format=attr(child(level,'numFmt'));
    const start=Number(attr(child(override,'startOverride'))??attr(child(level,'start'))??1);
    if((format==='decimal'||format==='bullet')&&Number.isSafeInteger(start)&&start>=0&&start<=2147483647)
      definitions.set(id,{format,start});
  }
  return definitions;
}
async function wordXml(bytes,urls) {
  const zip=openZip(bytes), doc=xml(await zip.read('word/document.xml'));
  const body=first(doc,'body');
  if(!body) throw Error('invalidDocument');
  const definitions=zip.has('word/numbering.xml')?numbering(xml(await zip.read('word/numbering.xml'))):new Map();
  const counters=new Map(), lists=new WeakMap();
  const media=new Map(), cache=new Map();
  const rels='word/_rels/document.xml.rels';
  if(zip.has(rels)) {
    for(const r of xml(await zip.read(rels)).documentElement.children) {
      const target=(r.getAttribute('Target')||'').replace(/^\/word\//,'');
      if(r.getAttribute('TargetMode')!=='External' && /^media\/[^/\\]+\.(png|jpe?g|webp|gif|bmp)$/i.test(target))
        media.set(r.getAttribute('Id'),'word/'+target);
    }
  }
  let imageBytes=0;
  async function image(node) {
    const blip=first(node,'blip');
    const src=media.get(blip?.getAttribute('r:embed'));
    if(!src || !zip.has(src))return null;
    if(!cache.has(src)) {
      const data=await zip.read(src,24*1024*1024);
      limit((imageBytes+=data.length)<=80*1024*1024);
      const mime='image/'+src.split('.').at(-1).toLowerCase().replace(/^jpg$/,'jpeg');
      const url=URL.createObjectURL(new Blob([data],{type:mime}));
      urls.push(url);
      cache.set(src,url);
    }
    const img=element('img');
    img.alt=first(node,'docPr')?.getAttribute('descr')||'';
    const cx=Number(first(node,'extent')?.getAttribute('cx'))/9525;
    if(cx>0 && cx<=6000) img.width=Math.round(cx);
    img.src=cache.get(src);
    return img;
  }
  const root=element('main');
  let page;
  function fresh() {
    if(page && !hasText(page)) return;
    page=element('article');
    root.append(page);
    limit(root.children.length<=2000);
  }
  fresh();
  async function paragraph(p,cell) {
    const style=attr(first(p,'pStyle'))||'';
    const heading=/^heading\s*([1-6])$/i.exec(style);
    const name=heading?'h'+heading[1]:(/^title$/i.test(style)?'h1':'p');
    const align=attr(first(p,'jc'));
    const numPr=child(child(p,'pPr'),'numPr');
    const id=attr(child(numPr,'numId'));
    const level=attr(child(numPr,'ilvl'))??'0';
    const definition=level==='0'&&id!=='0'?definitions.get(id):null;
    let line, firstLine=true;
    function newLine() {
      const parent=cell||page;
      line=element(name);
      if(firstLine&&definition){
        const tag=definition.format==='decimal'?'ol':'ul';
        const count=counters.get(id)??definition.start;
        let list=parent.lastElementChild;
        if(!list||lists.get(list)!==id||list.localName!==tag){
          list=element(tag);
          if(tag==='ol')list.start=count;
          lists.set(list,id);
          parent.append(list);
        }
        const item=element('li');
        item.append(line);
        list.append(item);
        counters.set(id,count+1);
      }else{
        // Unsupported or absent numbering metadata keeps the original text.
        if(firstLine&&numPr&&id!=='0')line.append('• ');
        parent.append(line);
      }
      firstLine=false;
      if(['left','right','center','both'].includes(align)) line.style.textAlign=align==='both'?'justify':align;

    }
    if(!cell && flag(p,'pageBreakBefore')) fresh();
    newLine();
    for(const r of p.getElementsByTagNameNS('*','r')) {
      let span=element('span');
      if(flag(r,'b')) span.style.fontWeight='bold';
      if(flag(r,'i')) span.style.fontStyle='italic';
      if(flag(r,'u')) span.style.textDecoration='underline';
      const vertical=attr(first(r,'vertAlign'));
      if(vertical==='superscript'||vertical==='subscript') {
        span.style.verticalAlign=vertical==='superscript'?'super':'sub';
        span.style.fontSize='0.75em';
      }
      line.append(span);
      for(const el of r.children) {
        if(el.localName==='t') span.append(el.textContent);
        if(el.localName==='tab') span.append('\t');
        if(el.localName==='drawing') {
          const pic=await image(el);
          if(pic) span.append(pic);
        }
        if(el.localName==='br' || el.localName==='cr') {
          if(!cell && attr(el,'type')==='page') {
            fresh();newLine();span=span.cloneNode(false);line.append(span);
          } else span.append(element('br'));
        }
      }
    }
  }
  for(const child of body.children) {
    if(child.localName==='p') await paragraph(child);
    if(child.localName==='tbl') {
      const table=element('table');
      for(const row of child.children) if(row.localName==='tr') {
        const tr=table.insertRow();
        for(const node of row.children) if(node.localName==='tc') {
          const td=tr.insertCell();
          for(const p of node.children) if(p.localName==='p') await paragraph(p,td);
        }
      }
      page.append(table);
    }
  }
  return splitDocument(root);
}
export async function readTextPages(ext,bytes,urls) {
  if(ext==='docx') return wordXml(bytes,urls);
  if(ext==='doc') return plainWord(bytes);
  return staticHtml(bytes);
}
