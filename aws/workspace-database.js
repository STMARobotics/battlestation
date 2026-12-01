import {GetItemCommand,PutItemCommand,UpdateItemCommand} from '@aws-sdk/client-dynamodb';
import {GetObjectCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import {createHash,randomUUID} from 'node:crypto';

const digest=value=>createHash('sha256').update(value).digest('hex');
export function awsWorkspaceDatabase({dynamo,s3,table,bucket,namespace}){
 if(!table||!bucket||!/^manufacturing:(preview|production)$/.test(namespace))throw Error('Invalid AWS workspace configuration.');
 const key={id:{S:'workspace:'+namespace}},prefix=namespace.replaceAll(':','/')+'/';
 // Construct one adapter per HTTP request. Reuse that request's consistent snapshot.
 let read;
 const load=()=>read??=(async()=>{
  const {Item}=await dynamo.send(new GetItemCommand({TableName:table,Key:key,ConsistentRead:true}));
  if(!Item)return null;
  const objectKey=Item.objectKey?.S,revision=Number(Item.revision?.N);
  if(!objectKey?.startsWith(prefix)||!Number.isSafeInteger(revision)||revision<1)throw Error('Invalid workspace pointer.');
  const object=await s3.send(new GetObjectCommand({Bucket:bucket,Key:objectKey}));
  const state_json=await object.Body.transformToString();
  if(digest(state_json)!==Item.sha256?.S)throw Error('Workspace snapshot integrity check failed.');
  return {state_json,revision};
 })();
 return {prepare(sql){
  const select=sql==='SELECT state_json, revision FROM workspace_state WHERE id = ?';
  const insert=sql==='INSERT OR IGNORE INTO workspace_state (id,state_json,revision) VALUES (?,?,?)';
  const update=sql==='UPDATE workspace_state SET state_json = ?, revision = ? WHERE id = ? AND revision = ?';
  if(!select&&!insert&&!update)throw Error('Unsupported workspace query.');
  let values;
  return {bind(...args){values=args;return this;},async first(){if(!select||values?.[0]!=='team')throw Error('Invalid workspace read.');return load();},async run(){
   if(select)throw Error('Invalid workspace write.');
   const [id,state_json,revision,expected]=insert?[values[0],values[1],values[2],0]:[values[2],values[0],values[1],values[3]];
   if(id!=='team'||!Number.isSafeInteger(expected)||expected<0||revision!==expected+1||typeof state_json!=='string'||Buffer.byteLength(state_json)>8_000_000)throw Error('Invalid workspace write.');
   const objectKey=prefix+revision+'/'+randomUUID()+'.json',sha256=digest(state_json);
   // Publish the immutable object first. Only the revision-checked pointer makes it visible.
   await s3.send(new PutObjectCommand({Bucket:bucket,Key:objectKey,Body:state_json,ContentType:'application/json',ServerSideEncryption:'AES256',IfNoneMatch:'*'}));
   try{
    if(insert)await dynamo.send(new PutItemCommand({TableName:table,Item:{...key,revision:{N:String(revision)},objectKey:{S:objectKey},sha256:{S:sha256}},ConditionExpression:'attribute_not_exists(id)'}));
    else await dynamo.send(new UpdateItemCommand({TableName:table,Key:key,UpdateExpression:'SET revision = :next, objectKey = :object, sha256 = :hash',ConditionExpression:'revision = :expected',ExpressionAttributeValues:{':expected':{N:String(expected)},':next':{N:String(revision)},':object':{S:objectKey},':hash':{S:sha256}}}));
    read=Promise.resolve({state_json,revision});return {meta:{changes:1}};
   }catch(error){if(error.name==='ConditionalCheckFailedException')return {meta:{changes:0}};throw error;}
   // Unpublished objects from failed/conflicting writes are retained for recovery.
  }};
 }};
}
