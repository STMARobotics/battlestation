export function awsFetch(fetcher,origin,Compression=globalThis.CompressionStream){
 return async(input,options)=>{
  const url=typeof input==='string'||input instanceof URL?new URL(input,origin):null;
  if(Compression&&url?.origin===origin&&url.pathname.startsWith('/api/')&&['PUT','POST'].includes(options?.method)&&typeof options.body==='string'&&options.body.length>65536){
   const headers=new Headers(options.headers);
   if(headers.get('Content-Type')?.startsWith('application/json')){
    const body=await new Response(new Blob([options.body]).stream().pipeThrough(new Compression('gzip'))).arrayBuffer();
    headers.set('Content-Type','application/octet-stream');headers.set('Content-Encoding','gzip');
    return fetcher(input,{...options,headers,body});
   }
  }
  return fetcher(input,options);
 };
}
