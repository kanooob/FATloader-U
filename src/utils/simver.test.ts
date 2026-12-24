import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SIMVER_CRITERIA, evaluateSimVer } from './simver';
import { buildZipBytes, crc32 } from './zipBuilder';

test('evaluateSimVer keeps MAJOR at 0 until hardware gates pass', () => {
  const res = evaluateSimVer(DEFAULT_SIMVER_CRITERIA);
  assert.equal(res.major, 0);
  assert.equal(res.version, '0.11.4');
  assert.equal(res.stage, 'beta');
  assert.equal(res.majorBlockers.length, 2);
  assert.match(res.version, /^0\.\d+\.\d+$/);
  assert.match(res.changelogMarkdown, /## \[0\.11\.4\]/);
});

test('evaluateSimVer promotes to 1.0.0 stable once all criteria pass', () => {
  const allPassed = DEFAULT_SIMVER_CRITERIA.map((c) => ({ ...c, passed: true }));
  const res = evaluateSimVer(allPassed);
  assert.equal(res.major, 1);
  assert.equal(res.version, '1.0.0');
  assert.equal(res.stage, 'stable');
  assert.equal(res.readinessPercent, 100);
  assert.equal(res.majorBlockers.length, 0);
});

test('buildZipBytes writes valid PKZIP headers, normalized paths, and CRC-32 checksum', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const zip = buildZipBytes([
    { path: 'VERSION', content: '0.11.4\n' },
    { path: 'src\\main.cpp', content: 'int main() { return 0; }\n' },
  ]);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // Local file header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // End of central directory signature PK\x05\x06 at tail
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 12, true), 2);
  const zipText = new TextDecoder().decode(zip);
  assert.ok(zipText.includes('src/main.cpp'));
  assert.ok(!zipText.includes('src\\main.cpp'));
});

