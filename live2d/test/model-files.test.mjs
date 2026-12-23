import test from 'node:test';
import assert from 'node:assert/strict';
import {validateModelFiles,localPath} from '../model-files.mjs';
const file=(path,content='data')=>{const f=new File([content],path.split('/').at(-1));Object.defineProperty(f,'webkitRelativePath',{value:path});return f;};
const settings={Version:3,FileReferences:{Moc:'pet.moc3',Textures:['textures/00.png'],Motions:{Idle:[{File:'motion/idle.motion3.json'}],Landing:[{File:'motion/land.motion3.json',Sound:'sounds/land.wav'}]},Expressions:[{Name:'Happy',File:'face/happy.exp3.json'}],Physics:'pet.physics3.json'}};
function fixture(value=settings){return[file('export/nested/pet.model3.json',JSON.stringify(value)),file('export/nested/pet.moc3','MOC3test'),file('export/nested/textures/00.png'),file('export/nested/motion/idle.motion3.json','{}'),file('export/nested/motion/land.motion3.json','{}'),file('export/nested/sounds/land.wav'),file('export/nested/face/happy.exp3.json','{}'),file('export/nested/pet.physics3.json','{}'),file('export/private.txt','ignored')]}
test('a nested model package returns only referenced local files, actual motion groups and expressions',async()=>{
 const info=await validateModelFiles(fixture());assert.equal(info.name,'pet');assert.equal(info.files.length,8);assert.deepEqual(info.motions.map(x=>x.group),['Idle','Landing']);assert.equal(info.expressions[0].name,'Happy');assert.equal(info.files[0].name,'pet.model3.json');
});
test('missing textures, sound or moc are rejected',async()=>{
 for(const name of ['00.png','land.wav','pet.moc3'])await assert.rejects(validateModelFiles(fixture().filter(f=>f.name!==name)),/Missing/);
});
test('remote, traversal, encoded and absolute paths are rejected',async()=>{
 for(const path of ['https://example.com/moc.moc3','../pet.moc3','/pet.moc3','%2e%2e/pet.moc3','folder\\pet.moc3','foo?bar.moc3','data:text/plain,MOC3','foo//bar.moc3'])assert.throws(()=>localPath(path));
 for(const ref of ['https://example.com/a.png','../a.png','/a.png','data:image/png;base64,a']){const s=structuredClone(settings);s.FileReferences.Textures=[ref];await assert.rejects(validateModelFiles(fixture(s)),/path/i);}
});
test('invalid MOC, multiple manifests, invalid JSON and absent directory are rejected',async()=>{
 const f=fixture();f[1]=file('export/nested/pet.moc3','bad!');await assert.rejects(validateModelFiles(f),/MOC3 header/);
 await assert.rejects(validateModelFiles([...fixture(),file('export/second.model3.json','{}')]),/exactly one/);
 const g=fixture();g[0]=file('export/nested/pet.model3.json','broken');await assert.rejects(validateModelFiles(g),/JSON/);
 await assert.rejects(validateModelFiles([new File(['{}'],'pet.model3.json')]),/entire exported/);
});
test('oversize sets and unrecognized settings are rejected',async()=>{
 await assert.rejects(validateModelFiles(Array.from({length:501},(_,i)=>file('export/'+i+'.png'))),/Limit/);
 await assert.rejects(validateModelFiles(fixture({Version:2})),/Cubism/);
});
