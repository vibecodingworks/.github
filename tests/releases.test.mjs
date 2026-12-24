// Run with Node 22 or newer: node --test tests/releases.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { getTarget, selectAsset, latest, resolveDownload } from '../docs/releases.js';

const win = getTarget('opennavicat/windows-x64');
function release(n, filename, base = win.releases) {
  const tag = 'v' + n;
  const name = filename ?? `OpenNavicat-${n}-windows-amd64-setup.exe`;
  return {
    tag_name: tag, draft: false, prerelease: true,
    published_at: new Date(n * 1000).toISOString(),
    assets: [{ name, size: 500, state: 'uploaded', browser_download_url: `${base}/download/${tag}/${name}` }],
  };
}

test('matches only supported project/platform combinations', () => {
  for (const key of ['bad/windows-x64', 'opennavicat/__proto__', 'opennavicat/macos-x64/extra',
    'openpycharm/macos-x64', 'https://example.org/', null]) assert.equal(getTarget(key), undefined);
});

test('selects latest published asset even if results are reordered or include drafts', () => {
  const releases = [release(2), { ...release(10), draft: true }, release(9), release(7)];
  assert.equal(selectAsset(win, releases).release.tag_name, 'v9');
  releases.push({ ...release(11), prerelease: false });
  assert.equal(selectAsset(win, releases).release.tag_name, 'v11');
});

test('does not confuse architectures, OSes, checksums, failed uploads or incomplete releases', () => {
  const incomplete = release(3);
  incomplete.assets[0].state = 'starter';
  const releases = [incomplete, release(4, 'OpenNavicat-4-windows-arm64-setup.exe'),
    release(5, 'OpenNavicat-5-macos-amd64.dmg'), release(6, 'OpenNavicat-6-windows-amd64-setup.exe.sha256')];
  assert.equal(selectAsset(win, releases), undefined);
  assert.equal(selectAsset(win, [...releases, release(2)]).release.tag_name, 'v2');
  assert.equal(selectAsset(getTarget('opennavicat/windows-arm64'), releases).release.tag_name, 'v4');
  assert.equal(selectAsset(getTarget('opennavicat/macos-x64'), releases).release.tag_name, 'v5');
});

test('selects stable Macubernetes DMGs by architecture and ignores newer previews', () => {
  const apple = getTarget('macubernetes/macos-arm64');
  const intel = getTarget('macubernetes/macos-x64');
  const armDmg = release(1, 'Macubernetes-0.4.2-macOS-arm64.dmg', apple.releases);
  const intelDmg = release(1, 'Macubernetes-0.4.2-macOS-x86_64.dmg', intel.releases);
  const stable = { ...armDmg, prerelease: false, assets: [...armDmg.assets, ...intelDmg.assets] };
  const preview = release(2, 'Macubernetes-0.4.3-rc.1-macOS-arm64.dmg', apple.releases);
  assert.equal(selectAsset(apple, [preview, stable]).asset, armDmg.assets[0]);
  assert.equal(selectAsset(intel, [preview, stable]).asset, intelDmg.assets[0]);
  assert.equal(selectAsset(apple, [preview]), undefined);
});

test('accepts GitHub percent-encoding for build metadata', () => {
  const build = release(1, 'OpenNavicat-1+2-windows-amd64-setup.exe');
  build.assets[0].browser_download_url = build.assets[0].browser_download_url.replace('+', '%2B');
  assert.equal(selectAsset(win, [build]).url, build.assets[0].browser_download_url);
});

test('checks stable and preview channels independently', () => {
  const mac = getTarget('open-clipboard/macos');
  const preview = getTarget('screenmesh/macos-preview');
  const macPkg = release(1, 'Open-Clipboard-1-macOS-universal.zip', mac.releases);
  const meshPkg = release(2, 'ScreenMesh-macOS-Universal.dmg', preview.releases);
  assert.equal(selectAsset(mac, [macPkg]), undefined);
  assert.equal(selectAsset(mac, [{ ...macPkg, prerelease: false }]).asset, macPkg.assets[0]);
  assert.equal(selectAsset(preview, [meshPkg]).asset, meshPkg.assets[0]);
  assert.equal(selectAsset(preview, [{ ...meshPkg, prerelease: false }]), undefined);
});

test('rejects cross-repo URLs, ambiguous builds and unsafe tags', () => {
  assert.throws(() => selectAsset(win, [release(1, null, 'https://example.org')]), /invalid URL/);
  const dup = release(2);
  dup.assets.push({ ...dup.assets[0] });
  assert.throws(() => selectAsset(win, [dup]), /ambiguous/);
  assert.equal(selectAsset(win, [{ ...release(3), tag_name: '..' }]), undefined);
});

test('queries the next page if necessary, and handles API limits', async t => {
  const pages = [Array(30).fill(release(7, 'other.txt')), [release(6)]];
  t.mock.method(globalThis, 'fetch', async () => {
    return pages.length ? Response.json(pages.shift()) : new Response(null, { status: 403 });
  });
  assert.equal((await latest(win)).release.tag_name, 'v6');
  await assert.rejects(latest(win), /403/);
});

test('uses a recent validated snapshot on rate limit only, never when a package is withdrawn', async t => {
  let status = 403;
  let generated = Date.now();
  const entries = { [win.key]: release(2) };
  t.mock.method(globalThis, 'fetch', async url => {
    if (url === './downloads.json') return Response.json({ generated, entries });
    return status === 200 ? Response.json([]) : new Response(null, { status });
  });
  assert.equal((await resolveDownload(win)).cachedAt, generated);
  status = 200;
  await assert.rejects(resolveDownload(win), /missing/);
  status = 404;
  await assert.rejects(resolveDownload(win), /404/);
  status = 429;
  generated -= 25 * 3600000;
  await assert.rejects(resolveDownload(win), /429/);
});

test('matches only the exact checksum and build manifest names for each project', () => {
  const names = {
    'opennavicat/checksums': 'SHA256SUMS',
    'opennavicat/build-manifests': 'build-manifests.json',
    'opengoland/checksums': 'SHA256SUMS',
    'openpycharm/checksums': 'SHA256SUMS.txt',
  };
  for (const [key, name] of Object.entries(names)) {
    const target = getTarget(key);
    const files = [release(2, name, target.releases), release(3, name + '.sig', target.releases)];
    assert.equal(selectAsset(target, files).asset.name, name);
    assert.equal(selectAsset(target, [files[1]]), undefined);
  }
  assert.equal(getTarget('opengoland/build-manifests'), undefined);
  assert.equal(getTarget('openpycharm/build-manifests'), undefined);
});
