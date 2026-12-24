// Checks procedural instances against the real, skinned model files.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {groom,fibreAtlas,atlasWidth,atlasHeight} from '../src/ar-fur.ts';
import {parse,skeleton} from '../src/ar-raccoon-rig.ts';
const atlas=fibreAtlas();
assert.equal(atlas.length,atlasWidth*atlasHeight*2);
assert.equal(atlasWidth/8,128);
assert.equal(atlasHeight/2,256);
assert.deepEqual(fibreAtlas(),atlas);
for(let i=0;i<atlas.length;i+=2)assert(atlas[i+1]<=atlas[i]);
// Each patch must resolve into separate strands and clear its borders.
for(let tile=0;tile<16;tile++){
  const start=(tile%8)*128+(tile>>3)*256*atlasWidth;
  const sample=(x,y)=>atlas[2*(start+atlasWidth*y+x)];
  let splits=0;
  for(let i=0;i<256;i++){
    assert.equal(sample(0,i)+sample(127,i),0);
    if(i<128){
      assert.equal(sample(i,0)+sample(i,255),0);
      if(i&&sample(i,92)>128&&sample(i-1,92)<=128)splits++;
    }
  }
  assert(splits>=4,'Missing separation between fibres in tile '+tile);
}
for(const name of ['caracal','raccoon','capybara']){
  const bytes=fs.readFileSync(new URL('../public/demo/assets/ar/'+name+'.glb',import.meta.url));
  const data=parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const fur=groom(data),rig=skeleton(data);
  assert(fur.every(Number.isFinite));
  assert.equal(fur.length%20,0);
  assert.deepEqual(fur,groom(data));
  let whiskers=0;
  for(let o=0;o<fur.length;o+=20){
    let sum=0;
    for(let k=0;k<4;k++){
      const id=fur[o+8+k];
      assert(Number.isInteger(id)&&id>=0&&id<rig.palette.length/16);
      sum+=fur[o+12+k];
    }
    assert(Math.abs(sum-1)<1e-5);
    assert(Math.abs(Math.hypot(...fur.slice(o+3,o+6))-1)<1e-4);
    if(fur[o+19]<0)whiskers++;
    else{
      assert(!whiskers&&fur[o+19]>0);
      const length=Math.hypot(...fur.subarray(o+16,o+19));
      assert(length>0&&length<.08);
      if(name==='caracal'&&fur[o+2]>.338){
        const x=(Math.abs(fur[o])-.00837)/.005,y=(fur[o+1]-.48545)/.0045;
        assert(Math.hypot(x,y)>=1,'Clump in a nasal opening');
      }
    }
  }
  assert.equal(whiskers,name==='caracal'?0:28);
  assert(fur.length/20>24000);
  console.log(name,fur.length/20-whiskers,'tufts,',whiskers,'additional whiskers,',fur.byteLength,'bytes');
}
