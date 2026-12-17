import { getTarget, resolveDownload } from './releases.js';

const byId = id => document.getElementById(id);
const target = getTarget(new URLSearchParams(location.search).get('latest'));

async function download() {
  document.title = `${target.name} · ${target.label} · Vibe Coding Works.`;
  byId('project').textContent = target.name;
  byId('platform').textContent = target.label;
  byId('releases').href = target.releases;
  byId('releases').hidden = false;
  byId('icon').src = `https://raw.githubusercontent.com/vibecodingworks/.github/main/profile/assets/${target.icon}.svg`;
  byId('icon').onload = () => { byId('icon').hidden = false; };
  byId('status').textContent = '正在查找最新文件…';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const { asset, release, url, cachedAt } = await resolveDownload(target, controller.signal);
    const channel = release.prerelease ? '预览版' : '稳定版';
    const size = asset.size < 1024 ? `${asset.size} B`
      : asset.size < 1048576 ? `${(asset.size / 1024).toFixed(1)} KiB`
      : `${(asset.size / 1048576).toFixed(1)} MiB`;
    byId('version').textContent = `${release.tag_name} · ${channel} · ${size}`;
    byId('filename').textContent = asset.name;
    byId('details').hidden = false;
    const source = cachedAt ? '实时查询暂不可用，已采用 ' + new Date(cachedAt).toLocaleString('zh-CN') + ' 的发布记录。' : '';
    byId('status').textContent = source + '如果下载没有自动开始，请点击下方按钮。';
    byId('download').href = url;
    byId('download').hidden = false;
    location.replace(url);
  } catch (error) {
    const reason = ['403', '429'].includes(error.message)
      ? 'GitHub 暂时限制了查询次数。' : '暂时无法获取对应的文件。';
    byId('status').textContent = reason + '请重试，或到「所有版本」手动下载。';
    byId('retry').hidden = false;
  } finally {
    clearTimeout(timeout);
  }
}

if (target && window.top === window.self) download();
