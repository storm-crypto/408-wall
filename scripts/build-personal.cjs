'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const index = path.join(root, 'index.html');
const read = name => fs.readFileSync(path.join(root, 'personal', name), 'utf8').trim();

const css = read('style.css');
const panel = read('panel.html').split('\n').map(line => '      ' + line).join('\n');
const code = [read('matcher.js'), read('view.js')].join('\n\n');
if (/<\/script[\s>]/iu.test(code)) throw new Error('内联脚本中出现了结束标签。');

function fill(html, begin, end, content) {
  const start = html.indexOf(begin);
  const finish = html.indexOf(end);
  if (start < 0 || finish < start || html.lastIndexOf(begin) !== start || html.lastIndexOf(end) !== finish) {
    throw new Error('index.html 中的构建位置不唯一：' + begin);
  }
  return html.slice(0, start + begin.length) + '\n' + content + '\n' + html.slice(finish);
}

const original = fs.readFileSync(index, 'utf8');
const privateSlot = '<script id="questionWallPrivateWrongData" type="application/json">';
if (original.split(privateSlot).length !== 2 || !original.includes(privateSlot + 'null</script>')) {
  throw new Error('发布模板需要保留空错题索引。请使用干净的公开版 HTML 构建。');
}
let built = fill(original, '/* BEGIN PERSONAL WRONG CSS */', '/* END PERSONAL WRONG CSS */', css);
built = fill(built, '      <!-- BEGIN PERSONAL WRONG PANEL -->', '      <!-- END PERSONAL WRONG PANEL -->', panel);
built = fill(built, '/* BEGIN PERSONAL WRONG JS */', '/* END PERSONAL WRONG JS */',
  'const mountPersonalWrongs = (() => {\n' + code + '\nreturn mountPersonalWrongs;\n})();');
if (built !== original) fs.writeFileSync(index, built);
