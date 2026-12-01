import {mkdir,readdir,copyFile,readFile,writeFile,unlink} from 'node:fs/promises';
import {build} from 'esbuild';
import path from 'node:path';
// These generated directories contain no local databases or server credentials.
const workspaceRoot=path.resolve('.');
for(const output of ['aws-public','aws-build']){const target=path.resolve(workspaceRoot,output);if(!target.startsWith(workspaceRoot+path.sep)||path.dirname(target)!==workspaceRoot)throw Error('Build output must stay inside the workspace.');await mkdir(target,{recursive:true});}
const browserFiles=(await readdir('dist')).filter(file=>/\.(js|css|html)$/.test(file));
const allowedBrowserFiles=new Set([...browserFiles,'app-shell.html','hosting-auth.js']);
for(const item of await readdir('aws-public',{withFileTypes:true})){if(item.isDirectory())throw Error('Unexpected directory in the browser output.');if(!allowedBrowserFiles.has(item.name))await unlink(path.resolve('aws-public',item.name));}
for(const file of browserFiles)await copyFile('dist/'+file,'aws-public/'+file);
let html=await readFile('dist/index.html','utf8');
const body=html.match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
await writeFile('aws-public/app-shell.html',body);
html=html.replace(/<body>[\s\S]*<\/body>/,'<body><noscript>Enable JavaScript to use the 7028 manufacturing board.</noscript><script type="module" src="hosting-auth.js"></script></body>');
await writeFile('aws-public/index.html',html);
await build({entryPoints:['aws/browser-auth.js'],outfile:'aws-public/hosting-auth.js',bundle:true,external:['./app.js'],format:'esm',platform:'browser',target:'es2022',minify:true});
await mkdir('aws-build/lambda',{recursive:true});
await build({entryPoints:['aws/lambda.js'],outfile:'aws-build/lambda/index.mjs',bundle:true,platform:'node',target:'node24',format:'esm',banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"}});
console.log('Built AWS browser assets and Lambda API. No cloud resources changed.');
