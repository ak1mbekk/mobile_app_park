import fs from 'node:fs';
import { refineAnimal } from './refine-animal.mjs';
const source=new URL('../art-source/ar-animals/raccoon/Raccoon-Base.glb',import.meta.url);
const bytes=fs.readFileSync(source);
const result=refineAnimal(bytes,'raccoon');
fs.writeFileSync(new URL('../public/demo/assets/ar/raccoon.glb',import.meta.url),result);
console.log('Raccoon 200000 body triangles,',result.length,'bytes');

