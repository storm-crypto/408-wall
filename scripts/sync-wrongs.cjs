'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {WRONG_MAX_HEADER, createWrongBookMatcher} = require('../personal/matcher');

const privateOpen = '<script id="questionWallPrivateWrongData" type="application/json">';
const baseSlot = privateOpen + 'null</script>';

function* readNotes(directory) {
  const buffer = Buffer.alloc(WRONG_MAX_HEADER);
  for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
    if (entry.name.startsWith('.')) continue;
    const pathname = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      yield* readNotes(pathname);
    } else if (entry.isFile() && /\.md$/iu.test(entry.name)) {
      const fd = fs.openSync(pathname, 'r');
      try {
        const length = fs.readSync(fd, buffer, 0, buffer.length, 0);
        yield {name: entry.name, text: buffer.toString('utf8', 0, length)};
      } finally {
        fs.closeSync(fd);
      }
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

  const output = path.join(directory, path.basename(requested));
  const previous = fs.lstatSync(output, {throwIfNoEntry: false});
  if (previous) {
    if (!previous.isFile()) throw new Error('个人版输出位置已有其他文件类型。');
    const content = fs.readFileSync(output, 'utf8');
    if (!content.includes(privateOpen + '{') || content.includes(baseSlot)) {
      throw new Error('请选择新文件或此前生成的个人版，避免覆盖已有网页。');
    }
  }
  return output;
}

function writePrivatePage(output, html) {
  const temp = path.join(path.dirname(output), '.' + path.basename(output) + '.' + randomUUID());
  try {
    fs.writeFileSync(temp, html, {flag: 'wx', mode: 0o600});
    fs.renameSync(temp, output);
  } finally {
    fs.rmSync(temp, {force: true});
  }
}

function sync(notebook, requested) {
  const output = privateOutput(requested);
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  const dataOpen = '<script id="questionData" type="application/json">';
  const tag = html.indexOf(dataOpen);
  const dataStart = tag + dataOpen.length;
  const dataEnd = html.indexOf('</script>', dataStart);
  if (tag < 0 || dataEnd < 0 || !html.includes(baseSlot) || html.indexOf(baseSlot) !== html.lastIndexOf(baseSlot)) {
    throw new Error('真题墙缺少题库或个人版数据位置。');
  }
  const matcher = createWrongBookMatcher(JSON.parse(html.slice(dataStart, dataEnd)));
  const snapshot = matcher.scan(readNotes(notebook));
  if (!snapshot.summary.cards) throw new Error('没有找到 408 错题卡，请指定错题本下的 408 文件夹。');

  const json = JSON.stringify(snapshot).replace(/</g, '\\u003c');
  writePrivatePage(output, html.replace(baseSlot, () => privateOpen + json + '</script>'));
  console.log('已扫描 ' + snapshot.summary.cards + ' 张 408 错题卡，标记 ' + snapshot.ids.length +
    ' 道真题，待核对 ' + snapshot.pending.length + ' 张。');
}

try {
  const [notebook, output] = process.argv.slice(2);
  if (!notebook || !output) {
    throw new Error('用法：node scripts/sync-wrongs.cjs "<错题本/408>" "<个人版.html>"');
  }
  sync(notebook, output);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
