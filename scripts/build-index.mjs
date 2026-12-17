// Publish only the metadata needed to resolve a download during a GitHub API outage.
import { execFileSync } from 'node:child_process';
import { cpSync, writeFileSync } from 'node:fs';
import { getTarget, projects, selectAsset } from '../docs/releases.js';

const entries = {};
for (const [repo, project] of projects) {
  const stable = project.channel === 'stable';
  const endpoint = 'repos/vibecodingworks/' + repo + '/releases';
  const json = execFileSync('gh', ['api', endpoint + (stable ? '/latest' : '?per_page=100')],
    { maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' });
  const data = JSON.parse(json);
  for (const platform of Object.keys(project.packages)) {
    const key = repo + '/' + platform;
    const match = selectAsset(getTarget(key), stable ? [data] : data);
    if (!match) throw new Error('No published installer for ' + key);
    const { tag_name, published_at, prerelease, draft } = match.release;
    const { name, size, state, browser_download_url } = match.asset;
    entries[key] = {
      tag_name, published_at, prerelease, draft,
      assets: [{ name, size, state, browser_download_url }],
    };
  }
}
cpSync('docs', '_site', { recursive: true });
writeFileSync('_site/downloads.json', JSON.stringify({ generated: Date.now(), entries }));
console.log('Published package metadata prepared for', Object.keys(entries).length, 'targets');
