const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function initOnshapeLibrary({root,request,onChange,onStatus}){
 root.innerHTML='<p class="helper">Shows documents accessible to the connected Onshape API account.</p><div class="import-library-search"><label>Library<select data-library-scope><option value="mine">My documents</option><option value="created">Created by me</option><option value="shared">Shared with me</option><option value="recent">Recent documents</option></select></label><label>Search documents<input type="search" data-library-search maxlength="100" placeholder="Document name"></label><button type="button" class="secondary" data-library-find>Search</button></div><label>Onshape document<select data-library-document><option value="">Search or load documents</option></select></label><div class="import-library-pages"><button type="button" class="secondary" data-library-previous disabled>Previous</button><span data-library-page role="status"></span><button type="button" class="secondary" data-library-next disabled>Next</button></div><div class="import-library-tabs"><label>Workspace<select data-library-workspace disabled><option value="">Choose a document first</option></select></label><label>Assembly BOM<select data-library-assembly disabled><option value="">Choose an assembly</option></select></label></div>';
 const $=s=>root.querySelector(s),doc=$('[data-library-document]'),workspace=$('[data-library-workspace]'),assembly=$('[data-library-assembly]');
 let selected='',loaded=false,page=0,next=null,pages=[],documentRequest=0,selectionRequest=0;
 const fill=(el,items,hint)=>{el.innerHTML='<option value="">'+esc(hint)+'</option>'+items.map(item=>'<option value="'+esc(item.url||item.id)+'">'+esc(item.name)+'</option>').join('');el.disabled=!items.length;};
 const clear=()=>{selected='';fill(workspace,[],'Choose a document first');fill(assembly,[],'Choose an assembly');onChange();};
 async function loadDocuments(offset=0,back=false){
  const token=++documentRequest;++selectionRequest;clear();fill(doc,[],'Loading documents…');
  $('[data-library-previous]').disabled=true;$('[data-library-next]').disabled=true;
  onStatus('Loading Onshape documents…');
  try{
   const query=new URLSearchParams({scope:$('[data-library-scope]').value,q:$('[data-library-search]').value.trim(),offset:String(offset)});
   const data=await request('/api/onshape/library?'+query);if(token!==documentRequest)return;
   if(offset===0)pages=[];else if(!back)pages.push(page);
   page=offset;next=data.nextOffset;loaded=true;fill(doc,data.documents||[],'Choose a document');
   $('[data-library-page]').textContent=(data.documents||[]).length+' documents on this page';
   onStatus(data.documents?.length?'Choose a document, workspace and assembly.':'No documents on this page. Try another search or library filter.');
  }catch(error){if(token!==documentRequest)return;loaded=false;fill(doc,[],'Documents unavailable');onStatus(error.message+' You can also paste an assembly BOM link.');}
  finally{if(token===documentRequest){$('[data-library-previous]').disabled=!pages.length;$('[data-library-next]').disabled=next===null||!loaded;}}
 }
 async function loadAssemblies(){
  const token=++selectionRequest;selected='';fill(assembly,[],'Loading assemblies…');onChange();
  if(!doc.value||!workspace.value){fill(assembly,[],'Choose a workspace first');return;}
  onStatus('Loading assembly tabs…');
  try{
   const data=await request('/api/onshape/library/assemblies?'+new URLSearchParams({document:doc.value,workspace:workspace.value}));if(token!==selectionRequest)return;
   fill(assembly,data.assemblies||[],'Choose an assembly BOM');
   if(data.assemblies?.length===1){assembly.value=data.assemblies[0].url;selected=assembly.value;onChange();}
   onStatus(data.assemblies?.length?'Choose the assembly BOM, then find parts.':'This workspace has no assembly tabs. Choose another document or workspace.');
  }catch(error){if(token===selectionRequest){fill(assembly,[],'Assemblies unavailable');onStatus(error.message);}}
 }
 doc.onchange=async()=>{
  const token=++selectionRequest;clear();if(!doc.value)return;
  fill(workspace,[],'Loading workspaces…');onStatus('Loading workspaces…');
  try{
   const data=await request('/api/onshape/library/workspaces?'+new URLSearchParams({document:doc.value}));if(token!==selectionRequest)return;
   fill(workspace,data.workspaces||[],'Choose a workspace');
   if(data.workspaces?.length){const first=data.workspaces.find(w=>w.name.toLowerCase()==='main')||data.workspaces[0];workspace.value=first.id;await loadAssemblies();}
   else onStatus('This document has no accessible workspaces.');
  }catch(error){if(token===selectionRequest){fill(workspace,[],'Workspaces unavailable');onStatus(error.message);}}
 };
 workspace.onchange=loadAssemblies;
 assembly.onchange=()=>{selected=assembly.value;onChange();onStatus(selected?'Ready to find parts in the selected BOM.':'Choose an assembly BOM.');};
 $('[data-library-find]').onclick=()=>loadDocuments();
 $('[data-library-scope]').onchange=()=>loadDocuments();
 $('[data-library-search]').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();loadDocuments();}};
 $('[data-library-previous]').onclick=()=>loadDocuments(pages.pop()||0,true);
 $('[data-library-next]').onclick=()=>{if(next!==null)loadDocuments(next);};
 return {get source(){return selected;},open(){if(!loaded)return loadDocuments();},reset(){++documentRequest;++selectionRequest;loaded=false;clear();}};
}
