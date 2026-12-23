import {copyFile,mkdir,access} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url)),dest=resolve(root,'vendor');
await mkdir(dest,{recursive:true});
await copyFile(resolve(root,'node_modules/pixi.js/dist/browser/pixi.min.js'),resolve(dest,'pixi.min.js'));
await copyFile(resolve(root,'node_modules/pixi-live2d-display/dist/cubism4.min.js'),resolve(dest,'cubism4.min.js'));
console.log('Local PixiJS and Cubism 4 bridge prepared.');
try{await access(resolve(dest,'live2dcubismcore.min.js'));console.log('Local Cubism Core file found (version not checked).');}catch{console.log('Download the official Cubism SDK for Web after reviewing its license and copy Core/live2dcubismcore.min.js into live2d/vendor/.');}
