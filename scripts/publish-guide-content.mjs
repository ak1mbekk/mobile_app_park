import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { bundledTransport } from '../public/demo/park-transfer.js';
import { validTransport } from '../public/demo/guide-transport.js';

const [destination,mode,...args] = process.argv.slice(2);
assert(destination && (mode === 'transport' ? args.length <= 1 : mode === 'audio' && args.length === 2),
  'Usage: node scripts/publish-guide-content.mjs <directory> transport [from.json] | audio <recording-id> <from.mp3>');

const root = resolve(destination);
mkdirSync(root,{recursive:true});

function replace(file,body) {
  const pending = join(dirname(file),'.' + randomUUID() + '.tmp');
  try {
    writeFileSync(pending,body,{flag:'wx'});
    renameSync(pending,file);
  } finally { rmSync(pending,{force:true}); }
}

function publish(name,update) {
  const file = join(root,name);
  const lock = file + '.lock';
  const handle = openSync(lock,'wx');
  try {
    const previous = existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : null;
    const revision = Math.max(Date.now(),(previous?.revision || 0) + 1);
    assert(Number.isSafeInteger(revision),'Invalid publication revision');
    const next = update(previous,revision);
    replace(file,JSON.stringify(next,null,2) + '\n');
    console.log(file,revision);
  } finally {
    closeSync(handle);
    rmSync(lock);
  }
}

if (mode === 'transport') {
  const data = args[0] ? JSON.parse(readFileSync(resolve(args[0]),'utf8')) : bundledTransport;
  assert(validTransport(data),'Invalid transport data');
  publish('transport.json',(_previous,revision) => ({...data,revision}));
} else {
  const [file,input] = args;
  assert(/^[a-z0-9-]{1,64}$/.test(file),'Invalid recording ID');
  const source = resolve(input);
  assert(statSync(source).size <= 16 * 1024 * 1024,'MP3 must be at most 16 MiB');
  const body = readFileSync(source);
  assert(body.length >= 128 && (body.subarray(0,3).toString() === 'ID3' ||
    (body[0] === 255 && (body[1] & 224) === 224)), 'Expected an MP3 recording');
  const sha256 = createHash('sha256').update(body).digest('hex');
  publish('audio.json',(previous,revision) => {
    const tracks = new Map((previous?.tracks ?? []).map(track => [track.file,track]));
    tracks.set(file,{file,sha256,bytes:body.length});
    assert(tracks.size <= 256,'Too many recordings in the catalogue');
    const directory = join(root,'audio');
    mkdirSync(directory,{recursive:true});
    const path = join(directory,sha256 + '.mp3');
    // Publish the file before exposing its digest in the public catalogue.
    replace(path,body);
    return {schema:1,revision,tracks:[...tracks.values()]};
  });
}
