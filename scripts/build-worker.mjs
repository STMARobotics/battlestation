import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises';
import path from 'node:path';
const assets={};
for(const file of await readdir('dist')){if(!/\.(html|js|css)$/.test(file))continue;assets['/'+file]={body:await readFile(path.join('dist',file),'utf8'),type:({'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8'}[path.extname(file)])};}
const domain=(await Promise.all(['dist/planning.js','dist/machines.js','dist/attendance-links.js','dist/part-revisions.js','dist/subsystem-rules.js','dist/part-colors.js','dist/operations.js','dist/manufacturing.js','dist/cots-model.js','dist/projects.js','dist/prototypes-model.js','dist/design-model.js','dist/model.js','dist/stage-requests.js','dist/scrap.js','worker/machine-actions.js','worker/workspace-api.js'].map(p=>readFile(p,'utf8')))).map(s=>s.replace(/^import .*;\r?\n/gm,'').replaceAll('export ','')).join('\n');
const shared=(await readFile('dist/onshape-import.js','utf8')).replace(/^import .*;\r?\n/gm,'').replaceAll('export ','');
const api=(await readFile('worker/onshape-api.js','utf8')).replace(/^import .*;\r?\n/gm,'').replaceAll('export ','');
const vendors=(await Promise.all(['dist/wcp-catalog.js','dist/vendor-cart.js','dist/vendor-catalog.js'].map(p=>readFile(p,'utf8')))).map(s=>s.replace(/^import .*;\r?\n/gm,'').replaceAll('export ','')).join('\n');
const worker=(await readFile('worker/index.js','utf8')).replace(/^import .*;\r?\n/gm,'');
await mkdir('dist/server',{recursive:true});await mkdir('dist/.openai',{recursive:true});
await writeFile('dist/server/index.js',`const STATIC_FILES=${JSON.stringify(assets)};\n${domain}\n${shared}\n${api}\n${vendors}\n${worker}`);
await writeFile('dist/.openai/hosting.json',await readFile('.openai/hosting.json','utf8'));
console.log('Built Worker with embedded browser assets.');
