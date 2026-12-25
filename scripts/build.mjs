import {cpSync,mkdirSync,readdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
mkdirSync('public/engine',{recursive:true});
for(const ext of ['js','wasm'])cpSync('node_modules/stockfish/bin/stockfish-19-lite-single.'+ext,'public/engine/stockfish.'+ext);
cpSync('node_modules/stockfish/Copying.txt','public/engine/COPYING.txt');
writeFileSync('public/engine/SOURCE.txt','Stockfish 19 lite single-thread WASM, distributed under GPLv3. Source and build instructions: https://github.com/nmrugg/stockfish.js/tree/v19.0.2 and https://github.com/official-stockfish/Stockfish/tree/sf_19 . The npm source package is stockfish@19.0.2.\n');
execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build','--base',process.env.BASE_PATH||'./'],{stdio:'inherit'});
writeFileSync('dist/.nojekyll','');
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(dir+'/'+e.name):[dir+'/'+e.name])}
const files=walk('dist').filter(f=>!f.endsWith('sw.js')&&!f.endsWith('/.nojekyll')).sort();const version=createHash('sha256').update(readFileSync('scripts/build.mjs')).update(Buffer.concat(files.map(f=>readFileSync(f)))).digest('hex').slice(0,12);
const urls=['./',...files.map(f=>'./'+f.slice(5))];
writeFileSync('dist/sw.js',`const SCOPE=new URL(self.registration.scope),PREFIX='gozie-'+SCOPE.pathname+':',CACHE=PREFIX+'${version}',URLS=${JSON.stringify(urls)};self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(URLS)).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>(k.startsWith(PREFIX)||SCOPE.pathname==='/'&&/^gozie-[a-f0-9]{12}$/.test(k))&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==SCOPE.origin||!u.pathname.startsWith(SCOPE.pathname)||u.pathname.startsWith('/__/'))return;if(e.request.mode==='navigate'){e.respondWith(fetch(e.request,{cache:'no-store'}).catch(()=>caches.open(CACHE).then(c=>c.match(new URL('./index.html',self.registration.scope),{ignoreVary:true}))));return}e.respondWith(caches.open(CACHE).then(c=>c.match(e.request,{ignoreVary:true})).then(r=>r||fetch(e.request)))})`);
