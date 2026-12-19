import { hasAsciiControl } from './ascii-control';
import {eventLines,eventLink} from './event-content';
export interface EventMark {type:string;attrs?:{href:string}}
export interface EventNode {type:string;text?:string;attrs?:{level?:number;start?:number;colspan?:number;rowspan?:number;colwidth?:null};marks?:Array<EventMark>;content?:Array<EventNode>}
const block=['paragraph','heading','bulletList','orderedList','table'];
const children:Record<string,Array<string>>={doc:block,paragraph:['text','hardBreak'],heading:['text','hardBreak'],bulletList:['listItem'],orderedList:['listItem'],listItem:['paragraph','bulletList','orderedList'],table:['tableRow'],tableRow:['tableCell','tableHeader'],tableCell:['paragraph','heading','bulletList','orderedList'],tableHeader:['paragraph','heading','bulletList','orderedList']};
function object(value:unknown):value is object{return !!value&&typeof value==='object'&&!Array.isArray(value);}
// Rebuild an allowlisted document; never trust attributes from the browser editor.
export function validateEventDocument(raw:unknown):EventNode {
 let nodes=0,characters=0;
 if(JSON.stringify(raw)?.length>48_000){throw Error('Description is too large');}
 function parse(value:unknown,parent:string,depth:number):EventNode{
  if(!object(value)||++nodes>800||depth>12||!('type' in value)||typeof value.type!=='string'||!children[parent]?.includes(value.type)){throw Error('Unsupported description structure');}
  const type=value.type;
  if(Object.keys(value).some(k=>!['type','text','attrs','marks','content'].includes(k))){throw Error('Unsupported description properties');}
  const {attrs, text, marks, content:inputContent}=readNodeFields(value);
  if(attrs!==undefined&&!object(attrs)){throw Error('Invalid description attributes');}
  const allowed=type==='heading'?['level']:type==='orderedList'?['start','type']:['tableCell','tableHeader'].includes(type)?['colspan','rowspan','colwidth','align']:[];
  if(attrs&&Object.keys(attrs).some(k=>!allowed.includes(k))){throw Error('Unsupported description attributes');}
  const result:EventNode={type};
  if(type==='text'){
   if(typeof text!=='string'||!text||hasAsciiControl(text, true)||attrs||inputContent!==undefined){throw Error('Invalid description text');}
   characters+=text.length;if(characters>8000){throw Error('Description text exceeds 8000 characters');}result.text=text;
   if(marks!==undefined){
    if(!Array.isArray(marks)||marks.length>5){throw Error('Invalid formatting');}
    const seen=new Set<string>();result.marks=marks.map((mark:unknown)=>{
     if(!object(mark)||!('type' in mark)||typeof mark.type!=='string'||!['bold','italic','underline','strike','link'].includes(mark.type)||seen.has(mark.type)||Object.keys(mark).some(k=>!['type','attrs'].includes(k))){throw Error('Unsupported formatting');}seen.add(mark.type);
     const markAttrs='attrs' in mark?mark.attrs:undefined;
     if(mark.type==='link'){
      if(!object(markAttrs)||Object.keys(markAttrs).some(k=>!['href','target','rel','class','title'].includes(k))||!('href' in markAttrs)||typeof markAttrs.href!=='string'||markAttrs.href.length>2048){throw Error('Use an HTTP(S) link without credentials');}
      const href=eventLink(markAttrs.href);
      if(!href){throw Error('Use an HTTP(S) link without credentials');}
      return {type:'link',attrs:{href}};
     }
     if(markAttrs!==undefined){throw Error('Unsupported formatting attributes');}return {type:mark.type};
    });
   }
   return result;
  }
  if(type==='hardBreak'){
   if(inputContent!==undefined||text!==undefined){throw Error('Invalid line break');}
   if(marks!==undefined){result.marks=parse({type:'text',text:' ',marks},'paragraph',depth+1).marks;}
   return result;
  }
  if(text!==undefined||marks!==undefined){throw Error('Invalid block text');}
  if(type==='heading'){const level=Number(attrs&&'level'in attrs?attrs.level:undefined);if(![2,3,4].includes(level)){throw Error('Invalid heading');}result.attrs={level};}
  if(type==='orderedList'){
   const start=(attrs&&'start'in attrs?attrs.start:undefined)??1,listType=attrs&&'type'in attrs?attrs.type:undefined;
   if(typeof start!=='number'||!Number.isSafeInteger(start)||start<1||start>1000||(listType!==null&&listType!==undefined)){throw Error('Invalid numbered list');}
   result.attrs={start};
  }
  if(['tableCell','tableHeader'].includes(type)){
   const colspan=attrs&&'colspan'in attrs?attrs.colspan:undefined,rowspan=attrs&&'rowspan'in attrs?attrs.rowspan:undefined;
   const colwidth=attrs&&'colwidth'in attrs?attrs.colwidth:undefined,align=attrs&&'align'in attrs?attrs.align:undefined;
   if((colspan??1)!==1||(rowspan??1)!==1||(colwidth!==null&&colwidth!==undefined)||(align!==null&&align!==undefined)){throw Error('Only simple table cells are supported');}
   result.attrs={colspan:1,rowspan:1,colwidth:null};
  }
  const content=inputContent??[];if(!Array.isArray(content)||content.length>100){throw Error('Invalid description content');}
  result.content=content.map((child:unknown)=>parse(child,type,depth+1));
  if(!['paragraph','heading'].includes(type)&&!result.content.length){throw Error('Empty structural block');}
  if(type==='listItem'&&result.content[0].type!=='paragraph'){throw Error('List item needs a paragraph');}
  if(type==='table'){
   const widths=result.content.map(row=>row.content?.length??0);if(widths.length>20||widths[0]>10||widths.some(w=>w!==widths[0])){throw Error('Use a rectangular table up to 20 rows and 10 columns');}
  }
  return result;
 }
 const root=parse(raw,'root',0);return root;
}
function readNodeFields(value:object){
 return {attrs:'attrs'in value?value.attrs:undefined,text:'text'in value?value.text:undefined,marks:'marks'in value?value.marks:undefined,content:'content'in value?value.content:undefined};
}
// Root is intentionally separate from editor-supplied block types.
children.root=['doc'];
function legacyInline(source:string):Array<EventNode>{
 return source.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^\s)]+\))/g).filter(Boolean).map(part=>{
  if(part.startsWith('**')&&part.endsWith('**')){return {type:'text',text:part.slice(2,-2),marks:[{type:'bold'}]};}
  if(part.startsWith('*')&&part.endsWith('*')){return {type:'text',text:part.slice(1,-1),marks:[{type:'italic'}]};}
  const link=/^\[([^\]]+)\]\(([^\s)]+)\)$/.exec(part),href=link?eventLink(link[2]):null;
  return link&&href?{type:'text',text:link[1],marks:[{type:'link',attrs:{href}}]}:{type:'text',text:part};
 });
}
export function eventDocument(source:string):EventNode{
 try{const value:unknown=JSON.parse(source);if(object(value)&&'type'in value&&value.type==='doc'){return validateEventDocument(value);}}catch{/* Historical plain descriptions remain text, never HTML. */}
 const content:Array<EventNode>=[];
 for(const line of eventLines(source)){
  const paragraph:EventNode={type:'paragraph',content:legacyInline(line.text)};
  if(line.kind==='bullet'||line.kind==='number'){
   const type=line.kind==='bullet'?'bulletList':'orderedList',last=content.at(-1),item:EventNode={type:'listItem',content:[paragraph]};
   if(last?.type===type&&last.content){last.content.push(item);}else {content.push({type,content:[item]});}
  }else {content.push(line.kind==='heading'?{type:'heading',attrs:{level:line.level+1},content:legacyInline(line.text)}:paragraph);}
 }
 return {type:'doc',content:content.length?content:[{type:'paragraph',content:[]}]};
}
