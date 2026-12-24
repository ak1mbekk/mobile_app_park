import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [target = 'web', ...options] = process.argv.slice(2);
const offline = options.includes('--offline');
const release = options.includes('--release');
const bundle = options.includes('--bundle');
const previewUpdate = options.includes('--preview-update');
assert(['web', 'android', 'ios'].includes(target) && options.every(option => ['--offline', '--release', '--bundle', '--preview-update'].includes(option))
  && (target === 'android' || options.length === 0) && (!bundle || release) && (!previewUpdate || !release),
  'Usage: build-visitor.mjs web|android|ios [--offline] [--preview-update | --release [--bundle]]');

function visitorConfig() {
  if (target === 'web') return {mode:'web'};
  const value = process.env.PARK_GUIDE_API_ORIGIN?.trim();
  assert(!release || value, 'Set PARK_GUIDE_API_ORIGIN to a public HTTPS origin for a pilot APK');
  if (!value) return {mode:'bundled'};
  const url = URL.canParse(value) ? new URL(value) : null;
  assert(url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && url.pathname === '/',
    'PARK_GUIDE_API_ORIGIN must be a public HTTPS origin');
  return {mode:'api', origin:url.origin};
}

function androidVersionCode() {
  if (target !== 'android') return;
  const value = process.env.PARK_GUIDE_VERSION_CODE;
  if (value === undefined && !release && !previewUpdate) return;
  assert(/^[1-9][0-9]{0,9}$/.test(value ?? '') && Number(value) <= 2100000000,
    'Set PARK_GUIDE_VERSION_CODE to an integer from 1 to 2100000000');
  return Number(value);
}

function previewSigning(versionCode) {
  if (!previewUpdate) return;
  assert(versionCode > 23, 'An update for the preview channel requires PARK_GUIDE_VERSION_CODE of at least 24');
  const {PARK_GUIDE_PREVIEW_KEYSTORE: keyStore, PARK_GUIDE_PREVIEW_KEY_ALIAS: keyAlias,
    PARK_GUIDE_PREVIEW_STORE_PASSWORD: storePassword, PARK_GUIDE_PREVIEW_KEY_PASSWORD: keyPassword} = process.env;
  assert(keyStore && keyAlias && storePassword && keyPassword,
    'Set all four PARK_GUIDE_PREVIEW_* signing variables for an Android preview update');
  return {keyStore: resolve(keyStore), keyAlias};
}

function telegramPack(key) {
  const url = process.env[key];
  assert(url === undefined || (url === url.trim() && /^https:\/\/t\.me\/addstickers\/[A-Za-z0-9_]+\/?$/.test(url)),
    key + ' must be an https://t.me/addstickers/ link');
  return url;
}

const config = visitorConfig();
if (release) {
  const keyStore = process.env.PARK_GUIDE_ANDROID_KEYSTORE;
  assert(keyStore && isAbsolute(keyStore), 'Set PARK_GUIDE_ANDROID_KEYSTORE to an absolute path outside the repository');
  const path = relative(realpathSync(root), realpathSync(keyStore));
  assert(isAbsolute(path) || path.startsWith('..' + sep), 'Use a release keystore outside the repository');
}
const telegramPacks = {
  'data-telegram-pack': telegramPack('PARK_VISITOR_TELEGRAM_PACK_URL'),
  'data-caracal-telegram-pack': telegramPack('PARK_VISITOR_CARACAL_TELEGRAM_PACK_URL'),
  'data-capybara-telegram-pack': telegramPack('PARK_VISITOR_CAPYBARA_TELEGRAM_PACK_URL'),
};
const signIn = process.env.PARK_GUIDE_TICKET_SIGN_IN_URL?.trim();
const tickets = process.env.PARK_GUIDE_MY_TICKETS_URL?.trim();
if (signIn || tickets) {
  // Only public entry points may be embedded in the visitor app.
  for (const address of [signIn, tickets]) {
    const url = address && URL.canParse(address) ? new URL(address) : null;
    assert(url?.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash,
      'Set both ticket portal URLs to public HTTPS entry points without credentials, query strings or fragments');
  }
  config.ticketPortal = {signIn, tickets};
}
const requestedVersionCode = androidVersionCode();
const previewKey = previewSigning(requestedVersionCode);
const output = join(root, 'dist', 'visitor');
mkdirSync(output, {recursive:true});
const stage = mkdtempSync(join(output, target + '-'));
const web = join(stage, 'web');
const demo = realpathSync(join(root, 'public', 'demo'));
const visitorFiles = readFileSync(join(root, 'server', 'src', 'visitor-files.txt'), 'utf8').trim().split(/\r?\n/);
for (const file of visitorFiles) {
  assert(/^[a-zA-Z0-9._/-]+$/.test(file) && file.split('/').every(part => part && !part.startsWith('.')),
    'Invalid visitor file name: ' + file);
  const source = join(demo, file);
  assert.equal(realpathSync(source), source, 'Visitor file must live directly in the public directory tree: ' + file);
  const destination = join(web, 'demo', file);
  mkdirSync(dirname(destination), {recursive:true});
  copyFileSync(source, destination);
}

// Old service workers ignore URL query strings when matching cached files.
// AR documents therefore reference content-addressed paths at the same directory depth.
function stageArAssets() {
  const arPage = join(web, 'demo', 'ar-animals.html');
  const worker = join(web, 'demo', 'guide-worker.js');
  let html = readFileSync(arPage, 'utf8');
  const files = readFileSync(join(root, 'server', 'src', 'ar-release-assets.txt'), 'utf8').trim().split(/\r?\n/);
  const resources = files.map(file => {
    assert(visitorFiles.includes(file) && /^[a-z0-9-]+\.(?:css|js)$/.test(file), 'Invalid AR resource: ' + file);
    const source = join(web, 'demo', file);
    const bytes = readFileSync(source);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const name = file.replace(/\.(css|js)$/, `.${hash}.$1`);
    const reference = `="${file}"`;
    assert(html.includes(reference), 'Missing AR resource reference: ' + file);
    html = html.replace(reference, `="${name}"`);
    writeFileSync(join(web, 'demo', name), bytes);
    return name;
  });
  for (const [attribute, url] of Object.entries(telegramPacks)) {
    if (!url) continue;
    assert(/<body\b/.test(html) && !html.includes(attribute+'='), 'Duplicate or missing reward configuration');
    html = html.replace(/<body\b/, `<body ${attribute}="${url}"`);
  }
  writeFileSync(arPage, html);
  const template = readFileSync(worker, 'utf8');
  const assetList = /^const arPageAssets = \[[^\r\n]*\];$/m;
  assert(assetList.test(template), 'Missing AR resource list in the service worker');
  writeFileSync(worker, template.replace(assetList, `const arPageAssets = ${JSON.stringify(resources)};`));
}

stageArAssets();
if (target !== 'web') {
  const {stageVisitorFur} = await import('./stage-visitor-fur.mjs');
  await stageVisitorFur(root, join(web, 'demo'));
}
const policy = readFileSync(join(root, 'server', 'src', 'visitor-csp.txt'), 'utf8').trim();
const nativePolicy = config.origin ? policy.replace("connect-src 'self'", "connect-src 'self' " + config.origin) : policy;
for (const page of ['index.html', 'map.html', 'ar-animals.html']) {
  const path = join(web, 'demo', page);
  const html = readFileSync(path, 'utf8');
  const charset = '<meta charset="utf-8">';
  assert(html.includes(charset), 'Missing charset in ' + page);
  // Permit compiling the bundled Rust bytes only on the encounter page.
  // Keep JavaScript eval disabled and the other pages unchanged.
  const pagePolicy = page === 'ar-animals.html'
    ? nativePolicy.replace("script-src 'self';", "script-src 'self' 'wasm-unsafe-eval';") : nativePolicy;
  writeFileSync(path, html.replace(charset, `${charset}\n<meta http-equiv="Content-Security-Policy" content="${pagePolicy}">`));
}
writeFileSync(join(web, 'demo', 'guide-config.js'), `window.parkGuideConfig = Object.freeze(${JSON.stringify(config)});\n`);
writeFileSync(join(web, 'index.html'), `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0;url=demo/index.html#park">
  <title>Парк животных</title>
</head>
<body><a href="demo/index.html#park">Открыть путеводитель</a></body>
</html>
`);

function run(command, args, cwd = stage) {
  execFileSync(command, args, {cwd, stdio:'inherit'});
}

function prepareNative() {
  const native = join(root, target);
  cpSync(native, join(stage, target), {recursive:true, filter(file) {
    return !relative(native, file).split(sep).some(name => [
      '.gradle', '.swiftpm', 'build', 'local.properties', 'google-services.json', 'GoogleService-Info.plist',
      'capacitor-cordova-android-plugins', 'capacitor-cordova-ios-plugins', 'public', 'Pods', 'DerivedData', 'xcuserdata',
    ].includes(name) || /\.(apk|aab|jks|keystore|p12|mobileprovision)$/i.test(name));
  }});
  const dependencies = {};
  const modules = join(stage, 'node_modules', '@capacitor');
  mkdirSync(modules, {recursive:true});
  for (const name of [target, 'core', 'preferences']) {
    const module = join(root, 'node_modules', '@capacitor', name);
    dependencies['@capacitor/' + name] = JSON.parse(readFileSync(join(module, 'package.json'), 'utf8')).version;
    cpSync(module, join(modules, name), {recursive:true});
  }
  writeFileSync(join(stage, 'package.json'), JSON.stringify({name:'park-visitor', version:'3.0.0', private:true, dependencies}));
  writeFileSync(join(stage, 'capacitor.config.json'), JSON.stringify({
    appId:'by.animalpark.mapmodule', appName:'Парк животных', webDir:'web',
    server:{hostname:'localhost', androidScheme:'https', iosScheme:'capacitor', cleartext:false},
    android:{webContentsDebuggingEnabled:false, allowMixedContent:false},
    ios:{webContentsDebuggingEnabled:false},
  }));
  const cli = join(root, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor');
  run(process.execPath, [cli, target === 'android' ? 'sync' : 'copy', target]);
}

function buildAndroid() {
  const windows = process.platform === 'win32';
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  assert(sdk, 'Set ANDROID_HOME to the Android SDK with platform 36 and build-tools 36.0.0');
  const android = join(stage, 'android');
  const gradle = process.env.PARK_GUIDE_GRADLE_HOME
    ? ['-jar', join(process.env.PARK_GUIDE_GRADLE_HOME, 'lib', 'gradle-gradle-cli-main-8.14.3.jar')]
    : ['-cp', 'gradle/wrapper/gradle-wrapper.jar', 'org.gradle.wrapper.GradleWrapperMain'];
  const variant = release ? 'release' : 'debug';
  const task = bundle ? ':app:bundleRelease' : release ? ':app:assembleRelease' : ':app:assembleDebug';
  run(java, [...gradle, task, '-PparkVisitorBuild', '--console=plain',
    ...(release ? ['-PparkVisitorRelease'] : []), ...(offline ? ['--offline'] : []),
    ...(requestedVersionCode === undefined ? [] : [`-PparkVisitorVersionCode=${requestedVersionCode}`]),
    ...(windows ? ['-Pandroid.overridePathCheck=true'] : []),
  ], android);

  const artifacts = join(root, 'release', 'android');
  if (bundle) {
    const archive = join(android, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
    run(java, [join(root, 'scripts', 'VerifyVisitorAssets.java'), archive, web]);
    mkdirSync(artifacts, {recursive:true});
    const result = join(artifacts, `AnimalPark-3.0.0-play-r${requestedVersionCode}.aab`);
    copyFileSync(archive, result);
    console.log(result);
    return;
  }
  const built = join(android, 'app', 'build', 'outputs', 'apk', variant);
  const {applicationId, elements} = JSON.parse(readFileSync(join(built, 'output-metadata.json'), 'utf8'));
  assert.equal(applicationId, release ? 'by.animalpark.mapmodule' : 'by.animalpark.mapmodule.preview');
  assert.equal(elements.length, 1);
  const {outputFile, versionCode, versionName} = elements[0];
  if (requestedVersionCode !== undefined) assert.equal(versionCode, requestedVersionCode);
  const apk = join(built, outputFile);
  const tools = join(resolve(sdk), 'build-tools', '36.0.0');
  const dump = (...args) => execFileSync(join(tools, windows ? 'aapt2.exe' : 'aapt2'), ['dump', ...args], {encoding:'utf8'});
  const manifest = dump('badging', apk);
  assert(!manifest.includes('application-debuggable'), 'Visitor APK must not be debuggable');
  // AAPT2 can shorten the archive name (e.g. res/8K.xml) while retaining the resource ID.
  const providerPaths = dump('resources', apk).match(/\bxml\/file_paths\s+\(\)\s+\(file\)\s+(res\/[\w./-]+\.xml)\s+type=XML/);
  assert(providerPaths, 'Missing FileProvider resource xml/file_paths');
  const paths = dump('xmltree', apk, '--file', providerPaths[1]);
  assert.deepEqual([...paths.matchAll(/^\s*E: (\S+)/gm)].map(match => match[1]), ['paths', 'cache-path']);
  assert.match(paths, /A: path="visitor-exports\/"/, 'FileProvider must only expose the visitor export directory');
  assert(manifest.includes(`name='${applicationId}' versionCode='${versionCode}' versionName='${versionName}'`));
  const signer = ['-jar', join(tools, 'lib', 'apksigner.jar')];
  let signedApk = apk;
  if (previewKey) {
    signedApk = join(stage, 'signed-preview.apk');
    run(java, [...signer, 'sign', '--ks', previewKey.keyStore, '--ks-key-alias', previewKey.keyAlias,
      '--ks-pass', 'env:PARK_GUIDE_PREVIEW_STORE_PASSWORD', '--key-pass', 'env:PARK_GUIDE_PREVIEW_KEY_PASSWORD',
      '--v4-signing-enabled', 'false', '--out', signedApk, apk]);
  }
  const certificates = execFileSync(java, [...signer, 'verify', '--print-certs', signedApk], {encoding:'utf8'});
  console.log(certificates.trim());
  if (previewKey) {
    const signers = [...certificates.matchAll(/certificate SHA-256 digest: ([a-f0-9]{64})/gi)];
    assert.equal(signers.length, 1, 'Android preview must have one signer');
    assert.equal(signers[0][1].toLowerCase(), 'b5a0ef99df79de0bb9f59090f768cc1ac0613d34d290c70f3ccadf82903b6b4d',
      'Preview signer differs from the certificate of already installed previews');
  }
  run(java, [join(root, 'scripts', 'VerifyVisitorAssets.java'), signedApk, web]);
  mkdirSync(artifacts, {recursive:true});
  const name = release ? `AnimalPark-${versionName}-pilot-r${versionCode}`
    : `AnimalPark-3.0-${previewUpdate ? 'preview' : 'test'}-r${versionCode}`;
  const result = join(artifacts, `${name}${config.mode === 'api' ? '-api' : ''}.apk`);
  copyFileSync(signedApk, result);
  console.log(result);
}

if (target !== 'web') prepareNative();
if (target === 'android') buildAndroid();
else console.log(target === 'ios' ? join(stage, 'ios') : web);
