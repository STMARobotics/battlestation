import {cartVendor,vendorProductLink,cartSku,selectVendorVariant,andyMarkSku} from './vendor-cart.js';
async function vendorCatalogRead(url,fetcher,json=true){
 const r=await fetcher(url,{method:'GET',credentials:'omit',redirect:'manual',signal:AbortSignal.timeout(12000),headers:{Accept:json?'application/json':'text/html'}});
 if(!r.ok)throw Error('The vendor could not load this product. Check its link or try again later.');
 const body=await r.text();if(body.length>2_000_000)throw Error('The vendor response is too large.');
 if(!json)return body;try{return JSON.parse(body);}catch{throw Error('The vendor did not return product data.');}
}
function vendorShopifyProduct(data,config,handle){
 if(!Array.isArray(data.variants)||!data.variants.length||data.variants.length>500)throw Error('The vendor returned invalid product options.');
 const variants=data.variants.map(v=>({id:String(v.id),sku:String(v.sku||''),title:String(v.title||''),available:v.available===true}));
 if(variants.some(v=>!/^\d+$/.test(v.id)))throw Error('The vendor returned invalid option identifiers.');
 return {title:String(data.title||''),url:config.origin+'/products/'+handle,variants};
}
const vendorHtmlText=value=>String(value||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
async function revProductData(urlString,number,fetcher){
 const sku=cartSku(number).toUpperCase();if(!/^REV-\d{2}-\d{4}(?:-[A-Z0-9]+)?$/.test(sku))throw Error('Add one exact REV part number.');
 let path='/'+sku.toLowerCase()+'/';
 if(urlString){const {url}=vendorProductLink('REV',urlString);if(!/^\/[a-z0-9-]+\/?$/i.test(url.pathname))throw Error('Use a REV product page link.');path=url.pathname;}
 const url='https://www.revrobotics.com'+path,html=await vendorCatalogRead(url,fetcher,false);
 const foundSku=vendorHtmlText(html.match(/data-product-sku[^>]*>([^<]+)/i)?.[1]);
 const id=html.match(/name=["']product_id["'][^>]*value=["'](\d+)/i)?.[1];
 if(foundSku.toUpperCase()!==sku||!id)throw Error('REV’s product does not match this part number. Check the product link.');
 if(/<(?:select|input|textarea)\b[^>]*name=["']attribute\[/i.test(html))throw Error('Choose this product’s options directly on REV before adding it.');
 const button=html.match(/<(?:button|input)\b[^>]*id=["']form-action-addToCart["'][^>]*>/i)?.[0];
 if(!button||/\bdisabled(?:\s|=|>)/i.test(button))throw Error('This REV product is unavailable for direct cart addition.');
 const title=vendorHtmlText(html.match(/property=["']og:title["'][^>]*content=["']([^"']+)/i)?.[1])||sku;
 return {title,url,sku,productId:id};
}
async function andyMarkProductData(urlString,number,fetcher){
 const config=cartVendor('AndyMark'),link=urlString?vendorProductLink('AndyMark',urlString).url:null,sku=andyMarkSku(number),visited=new Set();
 const handle=link?.pathname.match(/(?:^|\/)products\/([a-z0-9-]+)(?:\.html?)?\/?$/i)?.[1];
 async function read(value){visited.add(value);return vendorShopifyProduct(await vendorCatalogRead(config.origin+'/products/'+value+'.js',fetcher),config,value);}
 // Explicit option links must match the requested SKU; never switch their variant.
 if(link?.searchParams.has('variant')){if(!handle)throw Error('Use an AndyMark product page link.');const p=await read(handle);selectVendorVariant('AndyMark',p,{number:sku,url:urlString});return p;}
 if(handle){try{const p=await read(handle);selectVendorVariant('AndyMark',p,{number:sku,url:''});return p;}catch(err){if(!sku)throw err;}}
 if(!sku)throw Error('Add an exact AndyMark part number or current product link.');
 const search=new URL(config.origin+'/search/suggest.json');search.searchParams.set('q',sku);search.searchParams.set('resources[type]','product');search.searchParams.set('resources[limit]','5');
 const data=await vendorCatalogRead(search.href,fetcher),products=data.resources?.results?.products;
 if(!Array.isArray(products))throw Error('AndyMark search is unavailable. Try Quick Order or add a current product link.');
 const found=[];
 for(const value of [...new Set(products.slice(0,5).map(p=>p.handle))]){
  if(typeof value!=='string'||!/^[a-z0-9-]+$/i.test(value)||visited.has(value))continue;
  try{const p=await read(value);selectVendorVariant('AndyMark',p,{number:sku,url:''});found.push(p);}catch{}
 }
 if(found.length!==1)throw Error('No unique AndyMark product matches this SKU. Check the part number or use AndyMark Quick Order.');
 return found[0];
}
export async function vendorProductData(vendor,urlString='',number='',fetcher=fetch){
 if(typeof urlString!=='string'||urlString.length>3000||typeof number!=='string'||number.length>100)throw Error('Use a short product link and one exact part number.');
 const config=cartVendor(vendor);
 if(config.mode==='individual')return revProductData(urlString,number,fetcher);
 if(config.name==='AndyMark')return andyMarkProductData(urlString,number,fetcher);
 if(urlString){const {url}=vendorProductLink(vendor,urlString),match=url.pathname.match(/(?:^|\/)products\/([a-z0-9-]+)\/?$/i);if(!match)throw Error('Use a '+config.name+' product page link.');return vendorShopifyProduct(await vendorCatalogRead(config.origin+'/products/'+match[1]+'.js',fetcher),config,match[1]);}
 const sku=cartSku(number);if(!sku||sku.length>100||! /^[a-z0-9][a-z0-9_.-]*$/i.test(sku))throw Error('Add an exact part number or product link for '+config.name+'.');
 const search=new URL(config.origin+'/search/suggest.json');search.searchParams.set('q',sku);search.searchParams.set('resources[type]','product');search.searchParams.set('resources[limit]','5');
 const data=await vendorCatalogRead(search.href,fetcher),products=data.resources?.results?.products;if(!Array.isArray(products))throw Error('The vendor search is unavailable. Add a product link.');
 const found=[];
 for(const handle of [...new Set(products.slice(0,5).map(p=>p.handle))]){
  if(typeof handle!=='string'||! /^[a-z0-9-]+$/i.test(handle))continue;
  try{const p=vendorShopifyProduct(await vendorCatalogRead(config.origin+'/products/'+handle+'.js',fetcher),config,handle);selectVendorVariant(vendor,p,{number:sku,url:''});found.push(p);}catch{}
 }
 if(found.length!==1)throw Error('No unique product matches this part number. Add the exact product option link.');
 return found[0];
}
