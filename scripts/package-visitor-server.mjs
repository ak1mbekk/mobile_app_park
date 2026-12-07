import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {create as createTar} from 'tar';
import '../public/demo/audio-stops.js';

const [output, locations] = process.argv.slice(2);
assert(output && output.endsWith('.tar.gz') && process.argv.length <= 4,
  'Usage: node scripts/package-visitor-server.mjs <new.tar.gz> [verified-species-locations.json]');
const repo = fileURLToPath(new URL('../', import.meta.url));
const archive = resolve(output);
const parent = dirname(archive);
assert(!existsSync(archive), 'Choose a new archive filename');
mkdirSync(parent, {recursive:true});
const stage = mkdtempSync(join(parent, '.guide-package-'));
const payload = join(stage, 'package');
mkdirSync(payload);

function nodeScript(name, ...args) {
  return execFileSync(process.execPath, [join(repo, 'scripts', name), ...args], {cwd:repo, encoding:'utf8'}).trim();
}

function checksums(directory) {
  const hashes = [];
  for (const entry of readdirSync(directory, {withFileTypes:true}).sort((a,b) => a.name.localeCompare(b.name, 'en'))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) hashes.push(...checksums(path));
    else {
      assert(entry.isFile(), 'Unexpected non-file in release');
      const name = relative(payload, path).split(sep).join('/');
      const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
      hashes.push(digest + '  ' + name);
    }
  }
  return hashes;
}

try {
  const web = nodeScript('build-visitor.mjs', 'web');
  cpSync(join(web, 'demo'), join(payload, 'public', 'demo'), {recursive:true});
  for (const path of ['server/Cargo.toml','server/Cargo.lock','server/src','scripts/publish-guide-content.mjs',
    'docs/guide-data-source.md','deploy']) {
    cpSync(join(repo, path), join(payload, path), {recursive:true});
  }
  copyFileSync(join(repo, 'deploy', 'README.md'), join(payload, 'README.md'));
  writeFileSync(join(payload, 'package.json'), '{"private":true,"type":"module"}\n');
  if (locations) {
    const bytes = readFileSync(resolve(locations));
    const config = JSON.parse(bytes);
    assert(config.raster && Array.isArray(config.species) && Array.isArray(config.enclosures)
      && Object.keys(config).every(key => ['raster','species','enclosures','canonicalEnclosures'].includes(key)),
      'Expected the verified enclosure mapping, not a credentials file');
    mkdirSync(join(payload, 'private'), {mode:0o700});
    writeFileSync(join(payload, 'private', 'species-locations.json'), bytes, {mode:0o600});
  }
  const content = join(payload, 'content');
  nodeScript('publish-guide-content.mjs', content, 'transport');
  for (const {file} of Object.values(globalThis.parkAudioStops)) {
    nodeScript('publish-guide-content.mjs', content, 'audio', file, join(payload, 'public/demo/assets/audio', file + '.mp3'));
  }
  const commit = execFileSync('git', ['rev-parse','HEAD'], {cwd:repo,encoding:'utf8'}).trim();
  const changes = execFileSync('git', ['status','--porcelain'], {cwd:repo,encoding:'utf8'}).trim();
  writeFileSync(join(payload, 'BUILDINFO.txt'), `Park guide 3.0\nGit: ${commit}\nWorkspace: ${changes ? 'modified' : 'clean'}\n`);
  writeFileSync(join(payload, 'SHA256SUMS'), checksums(payload).join('\n') + '\n');
  const tempArchive = join(stage, 'release.tar.gz');
  await createTar({
    cwd:payload, file:tempArchive, gzip:true, portable:true,
    onWriteEntry(entry) {
      const path = entry.path.replace(/^\.\//, '');
      const privateEntry = path === 'private' || path.startsWith('private/');
      // Set Unix permissions explicitly when the archive is made on Windows.
      if (entry.type === 'Directory') entry.stat.mode = privateEntry ? 0o700 : 0o755;
      else entry.stat.mode = privateEntry ? 0o600 : 0o644;
    },
  }, ['.']);
  copyFileSync(tempArchive, archive, constants.COPYFILE_EXCL);
  console.log(archive);
} finally {
  // Only remove the direct child created by this invocation.
  if (dirname(stage) === parent && basename(stage).startsWith('.guide-package-')) rmSync(stage, {recursive:true,force:true});
}
