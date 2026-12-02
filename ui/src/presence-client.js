// Attendance is short-lived display data. Never persist it with the workspace.
export function presenceClient({fetcher=fetch,now=()=>performance.now(),changed=()=>{}}={}){
 let sample=null,expires=0,error='',active=false,pending=false,generation=0,lastAttempt=-Infinity;
 const clear=message=>{sample=null;expires=0;error=message;changed();};
 async function refresh(){
  if(!active||pending)return;pending=true;lastAttempt=now();const started=now(),token=generation;
  try{
   const response=await fetcher('/api/attendance',{cache:'no-store',signal:AbortSignal.timeout(10000)});const data=await response.json();
   if(token!==generation||!active)return;
   if(!response.ok)throw Error(data.error||'Attendance is unavailable.');
   const ttl=Math.min(15000,Date.parse(data.validUntil)-Date.parse(data.asOf))-(now()-started);
   if(!(ttl>0)||data.source!=='approved-attendance-api'||!Array.isArray(data.presentStudentIds)||!data.presentStudentIds.every(id=>typeof id==='string')||!Array.isArray(data.unlinked)||!data.unlinked.every(p=>typeof p.name==='string'))throw Error('Attendance could not be confirmed.');
   sample=data;expires=now()+ttl;error='';changed();
  }catch(e){if(token===generation&&active)clear(e.name==='TimeoutError'?'Attendance timed out. Reconnecting…':e.message||'Attendance unavailable.');}
  finally{pending=false;}
 }
 return {
  setActive(value){if(active===value)return;active=value;generation++;if(!value)clear('');else refresh();},
  refresh,
  tick(){if(!active)return;if(sample&&now()>=expires)clear('Attendance expired. Reconnecting…');if(now()-lastAttempt>=10000)refresh();},
  get state(){return sample&&now()<expires?{sample,error:''}:{sample:null,error};}
 };
}
