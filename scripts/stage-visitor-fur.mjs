import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {build} from 'esbuild';

// Compile the same deterministic grooming code used by the browser fallback.
// Only the staged native app receives these extra files and their version tags.
export async function stageVisitorFur(root,demo) {
  const {outputFiles}=await build({
    absWorkingDir:root, bundle:true, write:false, platform:'node', format:'esm',
    stdin:{resolveDir:root,contents:`
      export {parse} from './src/ar-raccoon-rig';
      export {furRoots,furVersion} from './src/ar-fur-cache';
      export {fibreAtlas} from './src/ar-fur';
    `},
  });
  const api=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
  const dir=join(demo,'assets','ar');
  const page=join(demo,'ar-animals.html');
  let html=readFileSync(page,'utf8');
  assert(/<body\b/.test(html)&&!html.includes('data-fur-'),'Missing AR page or duplicate coat data');
  function emit(name,bytes,model='') {
    const version=model+api.furVersion(bytes);
    writeFileSync(join(dir,`fur-${name}.${version}.bin`),new Uint8Array(bytes));
    html=html.replace(/<body\b/,`<body data-fur-${name}="${version}"`);
  }
  emit('atlas',api.fibreAtlas().buffer);
  for(const name of ['raccoon','caracal','capybara']){
    const file=readFileSync(join(dir,name+'.glb'));
    const bytes=file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength);
    const data=api.parse(bytes);
    assert.equal(data.capybara?'capybara':data.caracal?'caracal':'raccoon',name);
    const roots=api.furRoots(data);
    assert(roots.length>0&&roots.length%20===0&&roots.every(Number.isFinite));
    emit(name,roots.slice().buffer,api.furVersion(bytes)+'.');
  }
  writeFileSync(page,html);
}
