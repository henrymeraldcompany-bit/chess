import {readFileSync,writeFileSync} from 'node:fs';
// Stockfish's npm distribution wraps the Emscripten factory in a browser/Node
// worker bootstrap. Extract only the GPL factory; Workers precompile WASM.
const source=readFileSync(new URL('../node_modules/stockfish/bin/stockfish-19-lite-single.js',import.meta.url),'utf8');
const start=source.indexOf('function e(){'),end=source.indexOf('}"undefined"!=typeof globalThis&&"string"==typeof globalThis.name');
if(start<0||end<0)throw Error('Unexpected Stockfish distribution');
let body=source.slice(start,end+1).replace('function e(){','function factory(){');
// Avoid Node-specific require and global environment detection in Workers.
body=body.replace('n=!!globalThis.window,o=!!globalThis.WorkerGlobalScope','n=false,o=false');
body=body.replace('a=globalThis.process?.versions?.node&&"renderer"!=globalThis.process?.type','a=false');
const nodeStart=body.indexOf('"undefined"!=typeof global&&"[object process]"===Object.prototype.toString.call(global.process)');
const nodeEnd=body.indexOf('fetch=null),',nodeStart);
if(nodeStart<0||nodeEnd<0)throw Error('Unexpected Stockfish environment bootstrap');
body=body.slice(0,nodeStart)+body.slice(nodeEnd+'fetch=null),'.length);
writeFileSync(new URL('../worker/stockfish-factory.generated.js',import.meta.url),source.slice(0,source.indexOf('!function()'))+body+'\nexport default factory();\n');
