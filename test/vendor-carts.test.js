import test from 'node:test';
import assert from 'node:assert/strict';
import {vendorName} from '../dist/cots-model.js';
import {cotsTable} from '../dist/cots.js';
import {vendorCartMode,vendorCartLink,revCartLink,prepareVendorOrder,selectVendorVariant} from '../dist/vendor-cart.js';
import {vendorProductData} from '../dist/vendor-catalog.js';
import {createNetlifyApi} from '../server/netlify-api.js';
const item=(vendor='AndyMark',patch={})=>({id:'part',name:'Bearing',vendor,number:'am-1234',needed:12,ordered:3,received:1,stock:2,packSize:5,url:'https://andymark.com/products/bearing',eta:'',reference:'',notes:'',...patch});
const product=(patch={})=>({title:'Bearing',url:'https://andymark.com/products/bearing',variants:[{id:'123',sku:'am-1234',available:true}],...patch});
test('REV, AndyMark, SDS and WCP have row cart buttons only for outstanding demand',()=>{
 assert.equal(vendorName('Andy Mark'),'AndyMark');assert.equal(vendorName('Swerve Drive Specialties'),'SDS');assert.equal(vendorCartMode('REV Robotics'),'individual');assert.equal(vendorCartMode('McMaster Carr'),'');
 const html=cotsTable(['REV','AndyMark','SDS','WCP','McMaster-Carr'].map((vendor,n)=>item(vendor,{id:String(n)})));
 assert.equal((html.match(/data-cots-cart=/g)||[]).length,4);assert.ok(!cotsTable([item('REV',{ordered:12})]).includes('data-cots-cart'));
});
test('bulk vendor carts aggregate exact option IDs and reject malformed or overflowing quantities',()=>{
 assert.equal(vendorCartLink('AndyMark',[{variant:'123',quantity:2},{variant:'123',quantity:3}]),'https://andymark.com/cart/123:5?storefront=true');
 assert.equal(vendorCartLink('SDS',[{variant:'456',quantity:4}]),'https://www.swervedrivespecialties.com/cart/456:4?storefront=true');
 for(const lines of [[],[{variant:'evil',quantity:2}],[{variant:'123',quantity:0}],[{variant:'123',quantity:Number.MAX_SAFE_INTEGER},{variant:'123',quantity:1}]])assert.throws(()=>vendorCartLink('AndyMark',lines));
 assert.throws(()=>vendorCartLink('REV',[{variant:'123',quantity:1}]));assert.equal(revCartLink('602',3),'https://www.revrobotics.com/cart.php?action=add&product_id=602&qty=3');assert.throws(()=>revCartLink('not-id',3));
});
test('prepared carts use vendor packs, exclude unavailable or mismatched products and preserve purchasing records',async()=>{
 const items=[item(),item('AndyMark',{id:'unavailable',number:'am-2'}),item('AndyMark',{id:'mismatch',number:'am-3'})],before=structuredClone(items);
 const r=await prepareVendorOrder('AndyMark',items,async i=>i.id==='part'?product():i.id==='unavailable'?product({variants:[{id:'2',sku:'am-2',available:false}]}):product());
 assert.equal(r.ready.length,1);assert.equal(r.ready[0].quantity,2);assert.equal(r.review.length,2);assert.deepEqual(items,before);
});
test('SDS options with no vendor SKU require an explicit option link rather than selecting the first',()=>{
 const data=product({variants:[{id:'1',sku:'',available:true},{id:'2',sku:'',available:true}]});
 assert.throws(()=>selectVendorVariant('SDS',data,{number:'N/A',url:'https://www.swervedrivespecialties.com/products/module'}));
 assert.equal(selectVendorVariant('SDS',data,{number:'N/A',url:'https://www.swervedrivespecialties.com/products/module?variant=2'}).id,'2');
 assert.throws(()=>selectVendorVariant('AndyMark',product(),{number:'am-OTHER',url:'https://andymark.com/products/bearing?variant=123'}));
});
test('public Shopify lookups stay on allowlisted hosts, use GET without credentials and verify exact SKU matches',async()=>{
 const calls=[];const fetcher=async(url,options)=>{calls.push(String(url));assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');assert.equal(options.redirect,'manual');assert.equal(options.headers.Authorization,undefined);return String(url).includes('/search/')?Response.json({resources:{results:{products:[{handle:'bearing'},{handle:'kit'}]}}}):Response.json(String(url).includes('/bearing.js')?product():product({variants:[{id:9,sku:'am-9999',available:true}]}));};
 const r=await vendorProductData('AndyMark','','am-1234',fetcher);assert.equal(r.variants[0].id,'123');assert.equal(calls.length,3);
 for(const url of ['https://evil.example/products/x','http://andymark.com/products/x','https://andymark.com:444/products/x','https://user:pw@andymark.com/products/x','https://andymark.com/cart/add'])await assert.rejects(()=>vendorProductData('AndyMark',url,'',()=>{throw Error('Must not fetch');}));
 await assert.rejects(()=>vendorProductData('Unknown','','part',fetcher));
});
const revHtml=(patch='')=>'<meta property="og:title" content="Power Distribution Hub"><dd data-product-sku>REV-11-1850</dd><input name="product_id" value="602"><button id="form-action-addToCart" '+patch+'>Add</button>';
test('REV links use a verified simple product ID and quantity; configurable and wrong-SKU products need review',async()=>{
 const fetcher=async(url,options)=>{assert.equal(url,'https://www.revrobotics.com/rev-11-1850/');assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');return new Response(revHtml());};
 const data=await vendorProductData('REV','','REV-11-1850',fetcher);assert.equal(data.productId,'602');
 const r=await prepareVendorOrder('REV',[item('REV',{number:'REV-11-1850',url:'',packSize:1,needed:3,ordered:0,received:0,stock:0})],async()=>data);assert.ok(r.ready[0].cartUrl.endsWith('product_id=602&qty=3'));
 await assert.rejects(()=>vendorProductData('REV','','REV-11-1850',async()=>new Response(revHtml('disabled'))),/unavailable/);
 await assert.rejects(()=>vendorProductData('REV','','REV-11-1850',async()=>new Response(revHtml()+'<select name="attribute[123]"></select>')),/options/);
 await assert.rejects(()=>vendorProductData('REV','','REV-11-1850',async()=>new Response(revHtml().replace('REV-11-1850','REV-11-9999'))),/match/);
});
test('new Netlify catalog routes require sign-in, allow read-only calls and retain safe errors',async()=>{
 let calls=0;const create=user=>createNetlifyApi({getUser:async()=>user,getDatabase:()=>{throw Error('No database needed');},getEnv:()=>({}),readCatalog:async(v,url,number)=>{calls++;assert.equal(v,'REV');assert.equal(number,'REV-11-1850');return {productId:'602'};}});
 const url='https://app.test/api/vendors/product?vendor=REV&number=REV-11-1850';
 assert.equal((await create(null)(new Request(url))).status,401);assert.equal(calls,0);
 const api=create({id:'member',email:'student@test',roles:['member']});assert.equal((await api(new Request(url))).status,200);assert.equal(calls,1);
 assert.equal((await api(new Request(url,{method:'POST',headers:{Origin:'https://app.test'}}))).status,405);assert.equal(calls,1);
});
