import questions from '../../../data/navigation-questions.json' with {type:'json'};

function key(text:string){
 return text.normalize('NFKC').toLowerCase()
  .replace(/^\s*(?:스\s*탐(?:아|야)?|stam\b)[\s,，:]*/i,'')
  .replace(/^(?:잡담\s*[,，:]?\s*|(?:let[’']s chat|chat)\b[\s,，:]*)/i,'')
  .replace(/[^\p{L}\p{N}]/gu,'').replace(/(?:알려주세요|알려줄래요?|알려조)$/,'알려줘');
}
const aliases=new Map<string,string>();
for(const row of questions){
 for(const phrase of [...(row.koPrompts??[]),...(row.enPrompts??[])])aliases.set(key(phrase),row.kind);
}
function edits(a:string,b:string){
 let prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const row=[i];
  for(let j=1;j<=b.length;j++)row[j]=Math.min(prev[j]!+1,row[j-1]!+1,prev[j-1]!+Number(a[i-1]!==b[j-1]));
  prev=row;
 }
 return prev[b.length]!;
}
export function navigationQuestion(text:string){
 const q=key(text),exact=aliases.get(q);
 if(exact)return exact;
 if(q.length<5||q.length>48||/\d|하지마|지마|말아|말고|삭제|요청|완료|추가|취소|dont|donot|cancel|delete/.test(q))return;
 const limit=q.length>=10?2:1;
 let best=limit+1,winner:string|undefined;
 for(const [phrase,topic] of aliases){
  if(Math.abs(phrase.length-q.length)>limit)continue;
  const diff=edits(q,phrase);
  if(diff>limit)continue;
  if(diff<best){best=diff;winner=topic;}
  else if(diff===best&&winner!==topic)winner=undefined;
 }
 return winner;
}
