'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {createWrongBookMatcher} = require('../personal/matcher');

const privateOpen = '<script id="questionWallPrivateWrongData" type="application/json">';
const dataOpen = '<script id="questionData" type="application/json">';

function jsonBlock(html, tag) {
  const start = html.indexOf(tag);
  const content = start + tag.length;
  const end = html.indexOf('</script>', content);
  if (start < 0 || end < 0 || start !== html.lastIndexOf(tag)) {
    throw new Error('真题墙缺少有效的题库或错题数据位置。');
  }
  return {content, end};
}

function obsidianRoot(directory) {
  for (let candidate = directory; ; candidate = path.dirname(candidate)) {
    if (fs.existsSync(path.join(candidate, '.obsidian'))) return candidate;
    if (candidate === path.dirname(candidate)) return null;
  }
}

function* readNotes(directory, vault) {
  for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
    if (entry.name.startsWith('.')) continue;
    const pathname = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* readNotes(pathname, vault);
    } else if (entry.isFile() && /\.md$/iu.test(entry.name)) {
      const card = vault ? {
        vault: path.basename(vault),
        file: path.relative(vault, pathname).split(path.sep).join('/').replace(/\.md$/iu, ''),
      } : null;
      yield {name: entry.name, text: fs.readFileSync(pathname, 'utf8'), card};
    }
  }
}

function privateOutput(requested) {
  if (path.extname(requested).toLowerCase() !== '.html') throw new Error('个人版输出文件需要以 .html 结尾。');
  const directory = fs.realpathSync(path.dirname(requested));
  for (let parent = directory; ; parent = path.dirname(parent)) {
    if (fs.existsSync(path.join(parent, '.git'))) {
      throw new Error('请选择 Git 工作区外的个人版输出位置。');
    }
    if (parent === path.dirname(parent)) break;
  }

  return path.join(directory, path.basename(requested));
}

function writePrivatePage(output, html, previous) {
  const temp = path.join(path.dirname(output), '.' + path.basename(output) + '.' + randomUUID());
  try {
    fs.writeFileSync(temp, html, {flag: 'wx', mode: 0o600});
    const current = fs.lstatSync(output, {throwIfNoEntry: false});
    if (current?.ino !== previous?.ino || current?.mtimeMs !== previous?.mtimeMs || current?.size !== previous?.size) {
      throw new Error('网页在扫描期间已更新，请重新运行刷新。');
    }
    fs.renameSync(temp, output);
  } finally {
    fs.rmSync(temp, {force: true});
  }
}

function sync(notebook, requested, refresh) {
  const output = privateOutput(requested);
  const previous = fs.lstatSync(output, {throwIfNoEntry: false});
  if (previous && !previous.isFile()) throw new Error('个人版输出位置已有其他文件类型。');
  const existing = previous && fs.readFileSync(output, 'utf8');
  if (!refresh && previous && !existing.includes(privateOpen + '{')) {
    throw new Error('请选择新文件或此前生成的个人版，避免覆盖已有网页。');
  }
  if (refresh && !existing) throw new Error('请指定已有的本地 408 真题墙。');
  const html = refresh ? existing : fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  const payload = jsonBlock(html, dataOpen);
  const slot = jsonBlock(html, privateOpen);
  if (!refresh && html.slice(slot.content, slot.end) !== 'null') {
    throw new Error('生成个人版需要使用空索引的发布模板。');
  }
  const matcher = createWrongBookMatcher(JSON.parse(html.slice(payload.content, payload.end)));
  const directory = fs.realpathSync(notebook);
  const snapshot = matcher.scan(readNotes(directory, obsidianRoot(directory)));
  if (!snapshot.summary.cards) throw new Error('没有找到 408 错题卡，请指定错题本下的 408 文件夹。');

  const json = JSON.stringify(snapshot).replace(/</g, '\\u003c');
  writePrivatePage(output, html.slice(0, slot.content) + json + html.slice(slot.end), previous);
  console.log('已扫描 ' + snapshot.summary.cards + ' 张 408 错题卡，标记 ' + snapshot.ids.length +
    ' 道真题，待核对 ' + snapshot.pending.length + ' 张。');
}

try {
  const args = process.argv.slice(2);
  const refresh = args[0] === '--refresh';
  if (refresh) args.shift();
  if (args.length !== 2) {
    throw new Error('用法：node scripts/sync-wrongs.cjs [--refresh] "<错题本/408>" "<个人版.html>"');
  }
  sync(args[0], args[1], refresh);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
