// Only these project/target pairs can initiate a download.
export const projects = new Map([
  ['macubernetes', {
    name: 'Macubernetes', channel: 'preview',
    iconUrl: 'https://raw.githubusercontent.com/vibecodingworks/macubernetes/main/docs/macubernetes.png',
    packages: {
      'macos-arm64': ['macOS · Apple 芯片', /^Macubernetes-[\w.+-]+-macOS-arm64\.dmg$/i],
      'macos-x64': ['macOS · Intel', /^Macubernetes-[\w.+-]+-macOS-x86_64\.dmg$/i],
    },
  }],
  ['open-clipboard', {
    name: 'Open Clipboard', icon: 'clipboard', channel: 'stable',
    packages: {
      'macos': ['macOS · Universal', /^Open-Clipboard-[\w.+-]+-macOS-universal\.zip$/i],
    },
  }],
  ['open-clipboard-for-windows', {
    name: 'Open Clipboard', icon: 'clipboard-windows',
    packages: {
      'windows-x64': ['Windows x64 · MSI', /^Open-Clipboard-[\w.+-]+-Windows-x64\.msi$/i],
      'windows-x64-zip': ['Windows x64 · ZIP', /^Open-Clipboard-[\w.+-]+-Windows-x64\.zip$/i],
    },
  }],
  ['screenmesh', {
    name: 'ScreenMesh', icon: 'screenmesh', channel: 'preview',
    packages: {
      'windows-x64-preview': ['Windows x64', /^ScreenMesh-Windows-x64-Setup\.exe$/i],
      'macos-preview': ['macOS · Universal', /^ScreenMesh-macOS-Universal\.dmg$/i],
    },
  }],
  ['opennavicat', {
    name: 'OpenNavicat', icon: 'navicat',
    packages: {
      'windows-x64': ['Windows x64', /^OpenNavicat-[\w.+-]+-windows-(?:amd64|x64)-setup\.exe$/i],
      'windows-arm64': ['Windows ARM64', /^OpenNavicat-[\w.+-]+-windows-arm64-setup\.exe$/i],
      'macos-x64': ['macOS · Intel', /^OpenNavicat-[\w.+-]+-macos-(?:amd64|x64)\.dmg$/i],
      'macos-arm64': ['macOS · Apple 芯片', /^OpenNavicat-[\w.+-]+-macos-arm64\.dmg$/i],
      'linux-x64': ['Linux x64 · DEB', /^OpenNavicat-[\w.+-]+-linux-(?:amd64|x64)\.deb$/i],
      'linux-arm64': ['Linux ARM64 · DEB', /^OpenNavicat-[\w.+-]+-linux-arm64\.deb$/i],
      'checksums': ['SHA-256', /^SHA256SUMS$/],
      'build-manifests': ['构建与安装验证清单', /^build-manifests\.json$/],
    },
  }],
  ['opengoland', {
    name: 'OpenGoLand', icon: 'goland',
    packages: {
      'windows-x64': ['Windows x64', /^open-?Goland-[\w.+-]+-windows-(?:x64|amd64)-setup\.exe$/i],
      'macos-x64': ['macOS · Intel', /^open-?Goland-[\w.+-]+-macos-(?:x64|amd64)\.dmg$/i],
      'macos-arm64': ['macOS · Apple 芯片', /^open-?Goland-[\w.+-]+-macos-arm64\.dmg$/i],
      'checksums': ['SHA-256', /^SHA256SUMS$/],
    },
  }],
  ['openpycharm', {
    name: 'OpenPyCharm', icon: 'pycharm',
    packages: {
      'windows-x64': ['Windows x64', /^OpenPyCharm-[\w.+-]+-windows-(?:x64|amd64)-setup\.exe$/i],
      'macos-arm64': ['macOS · Apple 芯片', /^OpenPyCharm-[\w.+-]+-macos-arm64\.dmg$/i],
      'checksums': ['SHA-256', /^SHA256SUMS\.txt$/],
    },
  }],
]);

export function getTarget(key) {
  const [repo, platform, ...extra] = (key || '').split('/');
  const project = projects.get(repo);
  if (!project || extra.length || !Object.prototype.hasOwnProperty.call(project.packages, platform)) return;
  const [label, pattern] = project.packages[platform];
  return {
    key, repo, label, pattern, name: project.name, channel: project.channel,
    iconUrl: project.iconUrl ?? `https://raw.githubusercontent.com/vibecodingworks/.github/main/profile/assets/${project.icon}.svg`,
    releases: `https://github.com/vibecodingworks/${repo}/releases`,
  };
}

export function selectAsset(target, releases) {
  const candidates = releases.filter(r => r.draft === false && Number.isFinite(Date.parse(r.published_at))
    && typeof r.tag_name === 'string' && /^[\w.+-]+$/.test(r.tag_name) && !['.', '..'].includes(r.tag_name)
    && (target.channel !== 'preview' || r.prerelease === true)
    && (target.channel !== 'stable' || r.prerelease === false));
  candidates.sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));

  for (const release of candidates) {
    const matches = release.assets.filter(a => a.state === 'uploaded' && a.size > 0 && target.pattern.test(a.name));
    if (!matches.length) continue;
    if (matches.length !== 1) throw new Error('ambiguous');
    const [asset] = matches;
    const expected = `${target.releases}/download/${release.tag_name}/${asset.name}`;
    const url = asset.browser_download_url;
    if (url.replace(/%2b/gi, '+') !== expected) throw new Error('invalid URL');
    return { asset, release, url };
  }
}

export async function latest(target, signal) {
  const base = `https://api.github.com/repos/vibecodingworks/${target.repo}/releases`;
  // The original clipboard repo also contains many older Windows previews.
  const stable = target.channel === 'stable';
  for (let page = 1; page <= 3; page++) {
    const url = stable ? base + '/latest' : `${base}?per_page=30&page=${page}`;
    const response = await fetch(url, { signal, credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw new Error(String(response.status));
    const data = await response.json();
    const match = selectAsset(target, stable ? [data] : data);
    if (match) return match;
    if (stable || data.length < 30) break;
  }
  throw new Error('missing');
}

// Never replace a missing, ambiguous or withdrawn installer with a cached one.
export async function resolveDownload(target, signal) {
  try {
    return await latest(target, signal);
  } catch (error) {
    if (!/^(403|429|5\d\d)$/.test(error.message) &&
        !['AbortError', 'TypeError'].includes(error.name)) throw error;
    const response = await fetch('./downloads.json', { credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw error;
    const { generated, entries } = await response.json();
    const age = Date.now() - generated;
    if (!Number.isFinite(age) || age < -300000 || age > 86400000) throw error;
    const entry = entries[target.key];
    const match = entry && selectAsset(target, [entry]);
    if (!match) throw error;
    return { ...match, cachedAt: generated };
  }
}
