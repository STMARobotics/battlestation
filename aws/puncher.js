import {DynamoDBClient,GetItemCommand,QueryCommand} from '@aws-sdk/client-dynamodb';

export function puncherTable(arn){
 const match=String(arn||'').match(/^arn:aws:dynamodb:([a-z]{2}-[a-z]+-\d):(\d{12}):table\/([A-Za-z0-9_.-]{3,255})$/);
 if(!match)throw Error('Configure the exact Puncher table ARN.');
 return {arn,region:match[1],account:match[2],name:match[3]};
}
const nativeId=value=>typeof value==='string'&&/^[A-Za-z0-9:_-]{1,200}$/.test(value);
const plain=item=>Object.fromEntries(Object.entries(item||{}).map(([k,v])=>[k,v.S??(v.N!==undefined?Number(v.N):v.BOOL)]));
export function createPuncherReader({tableArn,client,clock=()=>new Date()}){
 const table=puncherTable(tableArn);client??=new DynamoDBClient({region:table.region,maxAttempts:2});
 async function get(pk,sk,fields){
  const names=Object.fromEntries(fields.map((field,n)=>['#f'+n,field]));
  const result=await client.send(new GetItemCommand({TableName:table.arn,Key:{pk:{S:pk},sk:{S:sk}},ConsistentRead:true,ProjectionExpression:Object.keys(names).join(','),ExpressionAttributeNames:names}));
  return result.Item?plain(result.Item):null;
 }
 async function schema(){const meta=await get('APP#PUNCHER','SCHEMA',['schemaVersion','timezone','durationUnit']);if(meta?.schemaVersion!==2||meta.timezone!=='America/Chicago'||meta.durationUnit!=='seconds')throw Error('Puncher attendance schema is unavailable or unsupported.');}
 async function query(partition,fields,index){
  const items=[];let cursor;const seen=new Set();
  do{
   const names={'#partition':index?'gsi1pk':'pk',...Object.fromEntries(fields.map((field,n)=>['#f'+n,field]))};
   const result=await client.send(new QueryCommand({TableName:table.arn,...(index?{IndexName:index}:{}),ConsistentRead:!index,KeyConditionExpression:'#partition = :partition',ExpressionAttributeNames:names,ExpressionAttributeValues:{':partition':{S:partition}},ProjectionExpression:fields.map((_,n)=>'#f'+n).join(','),...(cursor?{ExclusiveStartKey:cursor}:{})}));
   items.push(...(result.Items||[]).map(plain));if(items.length>1000)throw Error('Puncher roster exceeds the supported team size.');
   cursor=result.LastEvaluatedKey;if(cursor){const encoded=JSON.stringify(cursor);if(seen.has(encoded))throw Error('Puncher pagination did not advance.');seen.add(encoded);}
  }while(cursor);
  return items;
 }
 const activeMember=member=>member?.active===true&&member.role==='STUDENT'&&nativeId(member.memberId)&&typeof member.displayName==='string'&&member.displayName.trim()&&member.displayName.length<=200;
 async function members(){
  await schema();const rows=await query('USERS',['memberId','displayName','active','role'],'GSI1');
  const members=[];
  // Recheck index results against authoritative member records before offering a link.
  for(let i=0;i<rows.length;i+=4){const group=await Promise.all(rows.slice(i,i+4).filter(row=>nativeId(row.memberId)).map(row=>get('USER#'+row.memberId,'METADATA',['memberId','displayName','active','role'])));for(const member of group)if(activeMember(member))members.push({id:member.memberId,name:member.displayName.trim()});}
  return [...new Map(members.map(member=>[member.id,member])).values()].sort((a,b)=>a.name.localeCompare(b.name));
 }
 async function presence(workspace){
  const started=clock();await schema();const rows=await query('ACTIVE',['memberId','sessionId','cutoffAt']);const present=[];
  for(let i=0;i<rows.length;i+=4){
   const group=await Promise.all(rows.slice(i,i+4).map(async entry=>{
    const now=clock().toISOString();if(!nativeId(entry.memberId)||!entry.sessionId||!Number.isFinite(Date.parse(entry.cutoffAt))||entry.cutoffAt<=now)return null;
    const current=await get('ATTENDANCE#'+entry.memberId,'CURRENT',['sessionId','sessionSk','cutoffAt']);
    if(current?.sessionId!==entry.sessionId||!current.sessionSk?.startsWith('SHOP#')||!Number.isFinite(Date.parse(current.cutoffAt))||current.cutoffAt<=clock().toISOString())return null;
    const [member,session]=await Promise.all([get('USER#'+entry.memberId,'METADATA',['memberId','displayName','active','role']),get('ATTENDANCE#'+entry.memberId,current.sessionSk,['memberId','sessionId','status','cutoffAt','isMentor'])]);
    if(!activeMember(member)||member.memberId!==entry.memberId||session?.memberId!==entry.memberId||session.sessionId!==current.sessionId||session.status!=='active'||session.isMentor===true||!Number.isFinite(Date.parse(session.cutoffAt))||session.cutoffAt<=clock().toISOString())return null;
    return {id:member.memberId,name:member.displayName.trim(),cutoffAt:[entry.cutoffAt,current.cutoffAt,session.cutoffAt].sort()[0]};
   }));present.push(...group.filter(Boolean));
  }
  const asOf=clock();if(asOf-started>=15000)throw Error('Puncher attendance sample expired.');const unique=[...new Map(present.filter(p=>p.cutoffAt>asOf.toISOString()).map(p=>[p.id,p])).values()];
  const linked=new Map(Object.entries(workspace.attendanceLinks||{}).filter(([id])=>workspace.students.some(s=>s.id===id&&s.active)).map(([id,member])=>[member,id]));
  return {source:'Puncher',asOf:started.toISOString(),validUntil:new Date(Math.min(started.getTime()+15000,...unique.map(p=>Date.parse(p.cutoffAt)))).toISOString(),presentStudentIds:unique.filter(p=>linked.has(p.id)).map(p=>linked.get(p.id)),unlinked:unique.filter(p=>!linked.has(p.id)).map(p=>({name:p.name}))};
 }
 return {presence,members};
}
