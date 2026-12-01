export function validDesignCad(value){
 if(typeof value!=='string'||value.length>2048)return false;
 if(!value)return true;
 try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!!url.hostname&&!url.username&&!url.password;}catch{return false;}
}

export function validDesigns(w){
 if(w.designs===undefined)return true;
 const text=(value,max,required=false)=>typeof value==='string'&&value.length<=max&&(!required||!!value.trim());
 const date=value=>typeof value==='string'&&(!value||/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value);
 return Array.isArray(w.designs)&&w.designs.length<=1000&&new Set(w.designs.map(d=>d?.id)).size===w.designs.length&&w.designs.every(d=>
  d&&text(d.id,100,true)&&text(d.name,100,true)&&validDesignCad(d.cad)&&text(d.responsibleId,100)&&(!d.responsibleId||(w.students||[]).some(s=>s.id===d.responsibleId))&&
  text(d.reviewNotes,10000)&&date(d.lastReview)&&(!d.reviewNotes.trim()||!!d.lastReview)
 );
}
