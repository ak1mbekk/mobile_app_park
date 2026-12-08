import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const lock = readFileSync(new URL('../server/Cargo.lock', import.meta.url), 'utf8');
const queries = lock.split('[[package]]').slice(1).flatMap(entry => {
  if (!entry.includes('source = "registry+https://github.com/rust-lang/crates.io-index"')) return [];
  const name = entry.match(/^name = "([^"]+)"/m)?.[1];
  const version = entry.match(/^version = "([^"]+)"/m)?.[1];
  assert(name && version, 'Missing package name or version in Cargo.lock');
  return [{package:{ecosystem:'crates.io', name}, version}];
});
assert(queries.length > 0, 'No public dependencies in Cargo.lock');

const response = await fetch('https://api.osv.dev/v1/querybatch', {
  method:'POST', headers:{'content-type':'application/json'},
  body:JSON.stringify({queries}), signal:AbortSignal.timeout(20000),
});
assert(response.ok, 'OSV request failed: HTTP ' + response.status);
const {results} = await response.json();
assert.equal(results?.length, queries.length, 'Incomplete results from OSV');
let findings = 0;
for (const [index, result] of results.entries()) {
  const {package:{name}, version} = queries[index];
  for (const {id} of result.vulns ?? []) {
    console.error(`${name}@${version} — https://osv.dev/vulnerability/${id}`);
    findings++;
  }
}
console.log(`Checked ${queries.length} Rust dependencies against OSV. Advisories: ${findings}.`);
if (findings) process.exitCode = 1;
