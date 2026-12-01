import {vendorName,toOrder} from './cots-model.js';
export const CART_VENDORS=Object.freeze({
 'AndyMark':{origin:'https://andymark.com',hosts:['andymark.com','www.andymark.com'],mode:'bulk'},
 'SDS':{origin:'https://www.swervedrivespecialties.com',hosts:['swervedrivespecialties.com','www.swervedrivespecialties.com'],mode:'bulk'},
 'REV':{origin:'https://www.revrobotics.com',hosts:['revrobotics.com','www.revrobotics.com'],mode:'individual'}
});
export const vendorCartMode=vendor=>vendorName(vendor)==='WCP'?'bulk':CART_VENDORS[vendorName(vendor)]?.mode||'';
export function cartVendor(vendor){const name=vendorName(vendor),config=CART_VENDORS[name];if(!config)throw Error('This vendor does not support direct carts.');return {name,...config};}
export function vendorProductLink(vendor,value){
 const config=cartVendor(vendor),url=new URL(value);
 if(url.protocol!=='https:'||!config.hosts.includes(url.hostname)||url.port||url.username||url.password)throw Error('Use a '+config.name+' product link.');
 return {config,url};
}
export const cartSku=value=>/^(?:n\/?a|null|none|undefined|-)?$/i.test(String(value||'').trim())?'':String(value).trim();
export function andyMarkSku(value){
 const raw=cartSku(value);if(!raw)return '';
 const text=raw.toLowerCase().replace(/[‐‑‒–—−]/g,'-'),skus=[...new Set(text.match(/\bam-\d{4,6}[a-z0-9]*(?:[._-][a-z0-9]+)*\b/g)||[])];
 if(skus.length!==1)throw Error('Add one exact AndyMark part number, for example am-0209.');return skus[0];
}
export function andyMarkQuickOrderList(items){
 const quantities=new Map();
 for(const item of items){const remaining=toOrder(item);if(!remaining)continue;const sku=andyMarkSku(item.number),quantity=Math.ceil(remaining/(item.packSize||1));if(!sku)throw Error('Add an exact AndyMark part number for '+item.name+'.');if(!Number.isSafeInteger(quantity)||quantity<1)throw Error('Invalid AndyMark order quantity.');const total=(quantities.get(sku)||0)+quantity;if(!Number.isSafeInteger(total))throw Error('Cart quantity is too large.');quantities.set(sku,total);}
 if(!quantities.size)throw Error('No items need ordering.');return [...quantities].map(([sku,quantity])=>sku+'\t'+quantity).join('\n');
}
export function selectVendorVariant(vendor,data,item){
 const {name}=cartVendor(vendor);const sku=name==='AndyMark'?andyMarkSku(item.number):cartSku(item.number),variants=data.variants;
 if(!Array.isArray(variants))throw Error('The product options could not be read.');
 const explicit=item.url?new URL(item.url).searchParams.get('variant'):'';
 if(explicit){
  if(!/^\d+$/.test(explicit))throw Error('Use the link for the exact product option.');
  const v=variants.find(v=>v.id===explicit);if(!v)throw Error('The linked product option no longer exists.');
  if(sku&&v.sku&&sku.toLowerCase()!==v.sku.toLowerCase()||sku&&!v.sku&&name!=='SDS')throw Error('The part number does not match the selected product option.');
  return v;
 }
 const exact=sku?variants.filter(v=>v.sku&&v.sku.toLowerCase()===sku.toLowerCase()):[];
 if(exact.length===1)return exact[0];
 if(!sku&&variants.length===1)return variants[0];
 throw Error('Add an exact part number or a product link with the selected option.');
}
export function vendorCartLink(vendor,lines){
 const config=cartVendor(vendor);if(config.mode!=='bulk')throw Error('Add this vendor’s products individually.');
 const quantities=new Map();
 for(const line of lines){if(!/^\d+$/.test(line.variant)||!Number.isSafeInteger(line.quantity)||line.quantity<1)throw Error('Invalid cart item.');const qty=(quantities.get(line.variant)||0)+line.quantity;if(!Number.isSafeInteger(qty))throw Error('Cart quantity is too large.');quantities.set(line.variant,qty);}
 if(!quantities.size)throw Error('No items need ordering.');
 const url=config.origin+'/cart/'+[...quantities].map(([id,qty])=>id+':'+qty).join(',')+'?storefront=true';
 if(url.length>1900)throw Error('This order is too large for one cart link. Add smaller groups of parts.');return url;
}
export function revCartLink(productId,quantity){
 if(!/^\d+$/.test(String(productId))||!Number.isSafeInteger(quantity)||quantity<1)throw Error('Invalid REV cart item.');
 return 'https://www.revrobotics.com/cart.php?'+new URLSearchParams({action:'add',product_id:String(productId),qty:String(quantity)});
}
export async function prepareVendorOrder(vendor,items,resolve){
 const config=cartVendor(vendor),results=new Array(items.length);let next=0;
 async function work(){while(next<items.length){const index=next++,item=items[index];try{
  const quantity=Math.ceil(toOrder(item)/(item.packSize||1));if(!Number.isSafeInteger(quantity)||quantity<1)throw Error('This part does not need ordering.');
  const data=await resolve(item);let line;
  if(config.mode==='individual'){if(data.sku?.toLowerCase()!==cartSku(item.number).toLowerCase())throw Error('REV’s product does not match the part number.');line={productId:data.productId,cartUrl:revCartLink(data.productId,quantity)};}
  else{const variant=selectVendorVariant(vendor,data,item);if(!variant.available)throw Error('This product option is unavailable.');line={variant:variant.id,option:variant.title&&variant.title!=='Default Title'?variant.title:''};line.cartUrl=vendorCartLink(vendor,[{variant:variant.id,quantity}]);}
  results[index]={item,quantity,title:data.title||item.name,url:data.url,...line};
 }catch(err){results[index]={item,message:err.message};}}}
 await Promise.all(Array.from({length:Math.min(4,items.length)},work));return {ready:results.filter(r=>!r.message),review:results.filter(r=>r.message)};
}
