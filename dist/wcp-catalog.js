import {wcpProduct,wcpSku} from './cots-model.js';
// Public catalog reads only. No Onshape or customer credentials are sent to WCP.
async function wcpJson(url,fetcher){
 let response;try{response=await fetcher(url,{method:'GET',credentials:'omit',redirect:'manual',signal:AbortSignal.timeout(12000),headers:{Accept:'application/json'}});}catch(err){console.warn('WCP catalog fetch failed',err.name,err.message);throw Error('WCP catalog connection failed. Try again later.');}
 if(!response.ok)throw Error('WCP could not load this product. Check its link or part number (HTTP '+response.status+').');
 const body=await response.text();if(body.length>2_000_000)throw Error('WCP product response is too large.');try{return JSON.parse(body);}catch{console.warn('WCP catalog non-JSON response',new URL(url).pathname,response.status,response.headers.get('content-type'),body.slice(0,120));throw Error('WCP catalog returned a webpage instead of product data.');}
}
function wcpCatalogProduct(data,handle){
 if(!Array.isArray(data.variants)||data.variants.length>500)throw Error('WCP returned an invalid product.');
 return {title:String(data.title||''),url:'https://wcproducts.com/products/'+handle,variants:data.variants.map(v=>({id:String(v.id),sku:String(v.sku||''),title:String(v.title||''),available:v.available===true}))};
}
export async function wcpProductData(urlString,fetcher=fetch,number=''){
 const product=urlString?wcpProduct(urlString):null,sku=wcpSku(number),visited=new Set();
 const exact=p=>p.variants.filter(v=>v.sku.toUpperCase()===sku);
 async function read(handle){visited.add(handle);return wcpCatalogProduct(await wcpJson('https://wcproducts.com/products/'+handle+'.js',fetcher),handle);}
 // An explicitly selected option is authoritative; never silently replace it.
 if(product?.variant)return {...await read(product.handle),number:sku};
 // Quick Order uses the SKU's purchasable variant, rather than a group placeholder.
 if(sku){try{const p=await read(sku.toLowerCase());if(exact(p).length===1)return {...p,number:sku};}catch{}}
 if(product&&!visited.has(product.handle)){
  try{const p=await read(product.handle);if(!sku||exact(p).length===1)return {...p,number:sku};}catch(err){if(!sku)throw err;}
 }
 if(!sku)throw Error('WCP needs one exact WCP part number or a product link. Check the vendor for REV parts.');
 // Search results can mention a SKU in a kit description. Verify the variant SKU.
 const search=new URL('https://wcproducts.com/search/suggest.json');search.searchParams.set('q',sku);search.searchParams.set('resources[type]','product');search.searchParams.set('resources[limit]','5');
 const data=await wcpJson(search.href,fetcher),products=data.resources?.results?.products;
 if(!Array.isArray(products))throw Error('WCP search is unavailable. Try again later.');
 const found=[];
 for(const handle of [...new Set(products.slice(0,5).map(p=>p.handle))]){
  if(typeof handle!=='string'||!/^([a-z0-9-]+)$/i.test(handle)||visited.has(handle))continue;
  try{const p=await read(handle);if(exact(p).length===1)found.push(p);}catch{}
 }
 if(found.length!==1)throw Error('WCP has no unique purchasable match for this SKU. Add a current product link or check for a discontinued part.');
 return {...found[0],number:sku};
}
