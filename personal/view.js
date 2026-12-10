
function mountPersonalWrongs({data, escape: esc, tone, onChange, onScope, inAnalysis}) {
  const $ = id => document.getElementById(id);
  const matcher = createWrongBookMatcher(data);
  const storageKey = '408-wall-personal-wrongs-v1';
  const topicById = new Map(data.topics.map(t => [t.id, t]));
  const questions = new Map(data.questions.map(q => [q.id, q]));
  let snapshot;
  let markerIds = new Set();
  let active = false;
  let onlyWrong = false;
  let busy = false;
  let renderedSnapshot = null;
  let distribution;

  function decode(raw) {
    try { return matcher.validateSnapshot(JSON.parse(raw || 'null')); } catch { return null; }
  }

  let stored;
  try { stored = decode(localStorage.getItem(storageKey)); } catch {}
  const embedded = decode($('questionWallPrivateWrongData').textContent);
  snapshot = stored && (!embedded || Date.parse(stored.scannedAt) > Date.parse(embedded.scannedAt))
    ? stored : embedded;
  if (snapshot) {
    active = true;
    markerIds = new Set(snapshot.ids);
  }

  function message(text) {
    const status = $('wrongBookStatus');
    status.hidden = !text;
    status.textContent = text || '';
  }

  function isWrong(id) {
    return active && markerIds.has(id);
  }

  function only() {
    return active && onlyWrong;
  }

  function focusScope(scope) {
    onlyWrong = true;
    onScope(scope);
  }

  function rowButton(item, kind, label, value, max) {
    const bar = max > 0 ? Math.round(value / max * 100) : 0;
    return `<button class="wr-rank" type="button" data-wr-${kind}="${esc(item)}">
      <span>${esc(label)}</span><i aria-hidden="true" style="--wr-width:${bar}%"></i><b>${value} 题</b>
    </button>`;
  }

  function distribute() {
    const counts = new Map(data.subjects.map(s => [s.id, 0]));
    const byYear = new Map();
    const byChapter = new Map();
    for (const id of markerIds) {
      const question = questions.get(id);
      counts.set(question.subject, counts.get(question.subject) + 1);
      byYear.set(question.year, (byYear.get(question.year) || 0) + 1);
      const covered = new Set();
      for (const topicId of question.topics) {
        const t = topicById.get(topicId);
        if (!t) continue;
        const key = `${t.subject}:${t.chapter}`;
        if (covered.has(key)) continue;
        covered.add(key);
        if (!byChapter.has(key)) {
          byChapter.set(key, {label: t.chapterName, subject: t.subject, count: 0});
        }
        byChapter.get(key).count++;
      }
    }
    const chapterList = [...byChapter].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));
    const yearList = [...byYear].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    return {counts, yearList, chapterList};
  }

  function render(matched) {
    const visible = active && !inAnalysis();
    $('wrongBookPanel').hidden = !visible;
    $('wrongModeToggle').setAttribute('aria-pressed', String(visible));
    if (!visible) return;
    $('wrongOnly').disabled = !markerIds.size;
    $('wrongOnly').checked = only();
    $('wrongBookSubjects').hidden = !markerIds.size;
    $('wrongBreakdown').hidden = !snapshot;
    $('wrongImport').textContent = snapshot ? '重新扫描错题本' : '选择错题本';
    if (!snapshot) return;

    if (renderedSnapshot !== snapshot) distribution = distribute();
    const {counts, yearList, chapterList} = distribution;
    const visibleWrong = matched.filter(q => markerIds.has(q.id)).length;
    const scope = !only() && visibleWrong !== markerIds.size ? ` · 当前筛选 ${visibleWrong} 道` : '';
    $('wrongBookSummary').textContent = `${markerIds.size} 道曾做错 · ${yearList.length} 个年份${scope}`;
    if (renderedSnapshot === snapshot) return;
    renderedSnapshot = snapshot;
    const peakSubject = Math.max(0, ...counts.values());
    $('wrongBookSubjects').innerHTML = data.subjects.map(s => {
      const count = counts.get(s.id);
      const span = peakSubject ? Math.round(count / peakSubject * 100) : 0;
      return `<button type="button" class="wr-subject" style="${tone(s.id)};--wr-width:${span}%"
        data-wr-subject="${s.id}" aria-label="${esc(s.name)}错题 ${count} 道" ${count ? '' : 'disabled'}>
        <span><i></i>${esc(s.shortName)}</span><b>${count} 题</b><em aria-hidden="true"></em>
      </button>`;
    }).join('');

    const {summary, pending} = snapshot;
    const duplicateCount = summary.matchedCards - markerIds.size;
    const time = new Intl.DateTimeFormat('zh-CN', {dateStyle:'medium', timeStyle:'short'}).format(new Date(snapshot.scannedAt));
    const subjectNames = new Map(data.subjects.map(s => [s.id, s.shortName]));
    const review = pending.map(item =>
      `<li>${item.name ? `<span>${esc(item.name)}</span> · ` : ''}${esc(WRONG_REASONS[item.reason])}</li>`).join('');
    $('wrongBookBreakdown').innerHTML = `<div class="wr-break-grid">
      <div><h3>错题多的章节</h3>
        ${chapterList.slice(0,8).map(([key, item]) => rowButton(
          key, 'chapter', `${subjectNames.get(item.subject)} · ${item.label}`, item.count, chapterList[0][1].count,
        )).join('') || '<p class="wr-help">当前没有已匹配的错题。</p>'}
      </div>
      <div><h3>错题多的年份</h3>
        ${yearList.slice(0,8).map(([year, count]) =>
          rowButton(year, 'year', `${year} 年`, count, yearList[0][1])).join('') || '<p class="wr-help">当前没有已匹配的错题。</p>'}
      </div>
    </div>
    <p class="wr-help">以错题本当前记录为准。科目按真题墙的归属计数，同一道题可关联多个章节，每个章节内只计一次。</p>
    <div class="wr-audit">
      <h3>扫描记录</h3>
      <p>${time} · 读取 ${summary.cards} 张卡 · 匹配 ${summary.matchedCards} 张 · 专项或其他资料 ${summary.exercises} 张
        ${duplicateCount ? ` · 重复归并 ${duplicateCount} 张` : ''}${summary.zero ? ` · 零次做错 ${summary.zero} 张` : ''} · 待核对 ${pending.length} 张</p>
      ${summary.crossSubject ? `<p>${summary.crossSubject} 张跨科综合题按原卷题号匹配。</p>` : ''}
      ${pending.length ? `<ul>${review}</ul>` : ''}
    </div>`;
  }

  async function readSelection(files) {
    const markdown = files.filter(file => /\.md$/iu.test(file.name)
      && !file.webkitRelativePath.split('/').some(part => part.startsWith('.')));
    const notebook = markdown.filter(file => /(?:^|\/)错题本\/408\//u.test(file.webkitRelativePath));
    const selected = notebook.length ? notebook : markdown;
    const notes = [];
    for (let offset = 0; offset < selected.length; offset += 20) {
      const batch = await Promise.all(selected.slice(offset, offset + 20).map(async file =>
        ({name: file.name, text: await file.slice(0, WRONG_MAX_HEADER).text()})));
      notes.push(...batch);
    }
    return matcher.scan(notes);
  }

  $('wrongModeToggle').addEventListener('click', () => {
    active = inAnalysis() || !active;
    if (!active) onlyWrong = false;
    onChange(active);
  });

  $('wrongOnly').addEventListener('change', event => {
    onlyWrong = !!markerIds.size && event.target.checked;
    onChange(false);
  });

  $('wrongImport').addEventListener('click', () => {
    if (busy) return;
    $('wrongDirectory').value = '';
    $('wrongDirectory').click();
  });

  $('wrongDirectory').addEventListener('change', async event => {
    const files = [...event.target.files];
    if (!files.length || busy) return;
    busy = true;
    $('wrongImport').disabled = true;
    message('正在读取所选目录的 Markdown 元数据…');
    try {
      const incoming = await readSelection(files);
      if (!incoming.summary.cards) {
        message('没找到 408 错题卡，请选择错题本下的 408 文件夹。原标记仍在。');
        return;
      }
      snapshot = incoming;
      markerIds = new Set(snapshot.ids);
      onlyWrong = onlyWrong && !!markerIds.size;
      active = true;
      let saved = true;
      try {
        const persistent = {...snapshot, pending: snapshot.pending.map(({reason}) => ({reason}))};
        localStorage.setItem(storageKey, JSON.stringify(persistent));
      } catch { saved = false; }
      onChange(true);
      message(`已扫描 ${snapshot.summary.cards} 张卡，标出 ${markerIds.size} 道错题。${saved ? '' : '本浏览器没有保存此次导入，关闭页面前可用本地刷新入口生成文件。'}`);
    } catch {
      message('读取目录失败，原标记仍在。检查本地文件是否下载完整后再扫描。');
    } finally {
      busy = false;
      $('wrongImport').disabled = false;
      event.target.value = '';
    }
  });

  $('wrongBookPanel').addEventListener('click', event => {
    const button = event.target.closest('button[data-wr-subject], button[data-wr-chapter], button[data-wr-year]');
    if (!button) return;
    if (button.dataset.wrSubject) focusScope({subject: button.dataset.wrSubject});
    else if (button.dataset.wrChapter) focusScope({chapter: button.dataset.wrChapter});
    else focusScope({year: Number(button.dataset.wrYear)});
  });

  return {
    hasMarks: () => active && markerIds.size > 0,
    only,
    isWrong,
    render,
    resetFilters: () => { onlyWrong = false; },
  };
}
