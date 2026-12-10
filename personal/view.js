
function mountPersonalWrongs({data, escape: esc, tone, onChange, onScope, onReview, inAnalysis}) {
  const $ = id => document.getElementById(id);
  const matcher = createWrongBookMatcher(data);
  const storageKey = '408-wall-personal-wrongs-v1';
  const topicById = new Map(data.topics.map(t => [t.id, t]));
  const questions = new Map(data.questions.map(q => [q.id, q]));
  let snapshot;
  let markerIds = new Set();
  let active = false;
  let onlyWrong = false;
  let reviewFilter = '';
  let reviewQueue = [];
  let busy = false;
  let renderedSnapshot = null;
  let distribution;

  function decode(raw) {
    try { return matcher.validateSnapshot(JSON.parse(raw || 'null')); } catch { return null; }
  }

  let stored;
  try { stored = decode(localStorage.getItem(storageKey)); } catch {}
  const embedded = decode($('questionWallPrivateWrongData').textContent);
  snapshot = stored && (!embedded || ((stored.profiles || !embedded.profiles) && stored.scannedAt > embedded.scannedAt))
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

  function todayKey() {
    const now = new Date();
    const twoDigits = value => String(value).padStart(2, '0');
    return now.getFullYear() + '-' + twoDigits(now.getMonth() + 1) + '-' + twoDigits(now.getDate());
  }

  const priority = {'不会': 0, '半会': 1, '会': 2};
  const profile = id => isWrong(id) ? snapshot.profiles?.[id] : undefined;
  const isDue = (entry, today) => !!entry?.nextReview && entry.nextReview <= today;

  function reviewCode(id) {
    return WRONG_STATES[profile(id)?.status] || '';
  }

  function dueLabel(next, today) {
    if (!next) return '';
    if (next === today) return '今天到期';
    return next < today ? '已超期' : '下次复习 ' + next;
  }

  function description(id) {
    if (!isWrong(id)) return '';
    const entry = profile(id);
    return ['曾做错', entry?.status, dueLabel(entry?.nextReview, todayKey())].filter(Boolean).join(' · ');
  }

  function reviewMatches(id) {
    if (!reviewFilter) return true;
    const entry = profile(id);
    return reviewFilter === 'due' ? isDue(entry, todayKey()) : entry?.status === reviewFilter;
  }

  function renderReview(eligible, matched) {
    const reviewDay = todayKey();
    const current = matched.filter(q => markerIds.has(q.id)).map(q => q.id);
    const available = eligible.filter(q => markerIds.has(q.id)).map(q => q.id);
    const today = available.filter(id => profile(id)?.nextReview === reviewDay).length;
    const due = available.filter(id => isDue(profile(id), reviewDay)).length;
    const counts = new Map([['due', due]]);
    for (const id of available) {
      const status = profile(id)?.status;
      if (status) counts.set(status, (counts.get(status) || 0) + 1);
    }

    const hasProfiles = !!snapshot.profiles;
    for (const button of $('wrongReview').querySelectorAll('[data-wr-review]')) {
      const status = button.dataset.wrReview;
      const selected = status === reviewFilter;
      const count = counts.get(status) || 0;
      button.querySelector('b').textContent = count;
      button.setAttribute('aria-pressed', String(selected));
      button.hidden = !hasProfiles;
      button.disabled = !count && !selected;
    }
    $('wrongDueSummary').textContent = due ? '今天 ' + today + ' · 超期 ' + (due - today) : '';
    const dueToday = current.filter(id => profile(id)?.nextReview === reviewDay);
    const startToday = !reviewFilter && dueToday.length > 0;
    const items = startToday ? dueToday : current;
    reviewQueue = items.sort((a, b) => compareReview(a, b, reviewDay));
    $('wrongStart').disabled = reviewQueue.length === 0;
    $('wrongStart').textContent = reviewQueue.length
      ? (startToday ? '复习今日到期' : '开始复习') + ' · ' + reviewQueue.length + ' 题'
      : '开始复习';
  }

  function compareReview(a, b, today) {
    const left = profile(a);
    const right = profile(b);
    const phase = entry => {
      if (entry?.nextReview === today) return 0;
      return isDue(entry, today) ? 1 : 2;
    };
    return phase(left) - phase(right)
      || (priority[left?.status] ?? 3) - (priority[right?.status] ?? 3)
      || (left?.nextReview || '9999').localeCompare(right?.nextReview || '9999');
  }

  function renderReader(id) {
    const container = $('readerWrongRecord');
    const entry = profile(id);
    container.hidden = !entry;
    if (!entry) {
      container.replaceChildren();
      return;
    }
    const {status, nextReview, lastReview, wrongCount, history, card} = entry;
    const today = todayKey();
    const schedule = nextReview && (nextReview <= today ? nextReview + ' · ' + dueLabel(nextReview, today) : nextReview);
    const info = [
      status && ['卡片状态', status],
      wrongCount !== null && ['记录做错', wrongCount + ' 次'],
      lastReview && ['最近记录', lastReview],
      nextReview && ['下次复习', schedule],
    ].filter(Boolean);
    let green = 0;
    for (let i = history.length - 1; i >= 0 && history[i].status === '会'; i--) green++;
    const content = history.slice().reverse().map(item =>
      '<li><time datetime="' + esc(item.day) + '">' + esc(item.day) + '</time>' +
      '<span class="wr-state" data-wr-state="' + WRONG_STATES[item.status] + '">' + esc(item.status) + '</span>' +
      (item.comment ? '<p>' + esc(item.comment) + '</p>' : '') + '</li>').join('');
    const uri = card ? 'obsidian://open?vault=' + encodeURIComponent(card.vault) + '&file=' + encodeURIComponent(card.file) : '';
    container.innerHTML = '<details class="wr-record"><summary>我的作答记录 ' +
      (history.length ? '<span>' + history.length + ' 条</span>' : '') + '</summary>' +
      '<dl>' + info.map(([label, value]) => '<div><dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd></div>').join('') + '</dl>' +
      (history.length
        ? '<p class="wr-help">连绿 ' + Math.min(green, 3) + ' / 3 · ' + (green >= 3 ? '本题已过关' : '待巩固') + '</p><ol class="wr-history">' + content + '</ol>'
        : '<p class="wr-help">这张卡暂无作答历史。</p>') +
      (uri ? '<a class="wr-card-link" href="' + esc(uri) + '">在 Obsidian 打开原卡 ↗</a>' : '') +
      '</details>';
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

  function render(matched, eligible) {
    const visible = active && !inAnalysis();
    $('wrongBookPanel').hidden = !visible;
    $('wrongModeToggle').setAttribute('aria-pressed', String(visible));
    if (!visible) return;
    $('wrongOnly').disabled = !markerIds.size;
    $('wrongOnly').checked = only();
    $('wrongBookSubjects').hidden = !markerIds.size;
    $('wrongBreakdown').hidden = !snapshot;
    $('wrongReview').hidden = !markerIds.size;
    $('wrongLegacyHint').hidden = !snapshot || !markerIds.size || !!snapshot.profiles;
    $('wrongImport').textContent = snapshot ? '重新扫描错题本' : '选择错题本';
    if (!snapshot) return;

    renderReview(eligible, matched);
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
        ({name: file.name, text: await file.text()})));
      notes.push(...batch);
    }
    return matcher.scan(notes);
  }

  $('wrongModeToggle').addEventListener('click', () => {
    active = inAnalysis() || !active;
    if (!active) resetFilters();
    onChange(active);
  });

  $('wrongOnly').addEventListener('change', event => {
    onlyWrong = !!markerIds.size && event.target.checked;
    if (!onlyWrong) reviewFilter = '';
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
    message('正在读取错题本的作答记录…');
    try {
      const incoming = await readSelection(files);
      if (!incoming.summary.cards) {
        message('没找到 408 错题卡，请选择错题本下的 408 文件夹。原标记仍在。');
        return;
      }
      snapshot = incoming;
      markerIds = new Set(snapshot.ids);
      onlyWrong = onlyWrong && !!markerIds.size;
      if (!onlyWrong) reviewFilter = '';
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
    const review = event.target.closest('[data-wr-review]');
    if (review) {
      reviewFilter = reviewFilter === review.dataset.wrReview ? '' : review.dataset.wrReview;
      onlyWrong = true;
      onChange(false);
      return;
    }
    const button = event.target.closest('button[data-wr-subject], button[data-wr-chapter], button[data-wr-year]');
    if (!button) return;
    if (button.dataset.wrSubject) focusScope({subject: button.dataset.wrSubject});
    else if (button.dataset.wrChapter) focusScope({chapter: button.dataset.wrChapter});
    else focusScope({year: Number(button.dataset.wrYear)});
  });

  $('wrongStart').addEventListener('click', () => {
    if (reviewQueue.length) onReview(reviewQueue.slice());
  });

  function resetFilters() {
    onlyWrong = false;
    reviewFilter = '';
  }

  return {
    hasMarks: () => active && markerIds.size > 0,
    only,
    isWrong,
    render,
    description,
    reviewCode,
    reviewMatches,
    renderReader,
    resetFilters,
  };
}
