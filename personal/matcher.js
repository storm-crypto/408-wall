
'use strict';

const WRONG_SCHEMA = 1;
const WRONG_MAX_HEADER = 32 * 1024;
const WRONG_REASONS = Object.freeze({
  identity: '缺少明确的年份或原卷题号',
  conflict: '来源中的题号与卡片题号不一致',
  unavailable: '这一题不在现有真题墙中',
  type: '选择题／综合题与原卷位置不一致',
  subject: '选择题科目与原卷题号不一致',
});

function wrongScalar(raw) {
  const value = String(raw ?? '').trim();
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  if (value.startsWith('"') && value.endsWith('"')) {
    try { return JSON.parse(value); } catch { return value.slice(1, -1); }
  }
  return value.replace(/\s+#.*$/u, '').trim();
}

function wrongFields(text) {
  const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(text);
  if (!header) return null;
  const fields = Object.create(null);
  for (const match of header[1].matchAll(/^([a-z][a-z0-9_]*):[ \t]*([^\r\n]*)$/gm)) {
    fields[match[1]] = wrongScalar(match[2]);
  }
  return /^qid-[0-9a-f]+$/i.test(fields.question_id || '') &&
    /^408:(ds|co|os|cn)(?::|$)/.test(fields.chapter_id || '') ? fields : null;
}

function wrongOfficialSource(source) {
  const label = String(source || '').normalize('NFKC').replace(/\s+/gu, '');
  // The surrounding 408 card context makes forms such as “23年真题” safe.
  // Full anchoring keeps workbook page numbers and mock papers out of the map.
  const match = /^(?:(20\d{2}|\d{2})年)?(?:全国)?(?:408)?(?:计算机学科专业基础)?(?:真题|统考)(?:[-‐‑—·:：]?第(\d{1,2})题)?$/u.exec(label);
  if (!match) return null;
  const year = match[1] ? Number(match[1]) + (match[1].length === 2 ? 2000 : 0) : 0;
  return {year, number: Number(match[2] || 0)};
}

function wrongName(name) {
  return String(name || '错题卡').split(/[\\/]/u).at(-1).replace(/\.md$/iu, '').slice(0, 140);
}

function createWrongBookMatcher(data) {
  const questions = new Map(data.questions.map(question => [question.id, question]));
  const topics = new Map(data.topics.map(topic => [topic.id, topic]));
  const validIds = new Set(questions.keys());

  function match({name, text}) {
    const fields = wrongFields(text);
    if (!fields) return {kind: 'ignored'};
    const source = wrongOfficialSource(fields.source);
    if (!source) return {kind: 'exercise'};
    if (fields.wrong_count !== undefined && /^(?:0|0\.0+)$/u.test(String(fields.wrong_count).trim())) {
      return {kind: 'zero'};
    }
    const pending = reason => ({kind: 'pending', name: wrongName(name), reason});
    const rawNumber = String(fields.question_number || '').normalize('NFKC').trim();
    const fieldNumber = /^(?:第\s*)?(\d{1,2})(?:\s*题)?$/u.exec(rawNumber);
    if (rawNumber && !fieldNumber) return pending('identity');
    const number = Number(fieldNumber?.[1] || 0);
    if (source.number && number && source.number !== number) return pending('conflict');
    const originalNumber = source.number || number;
    if (!source.year || !originalNumber) return pending('identity');

    const id = `${source.year}-${originalNumber}`;
    const question = questions.get(id);
    if (!question) return pending('unavailable');
    const declaredKind = {'选择题': 'choice', '单选题': 'choice', '综合题': 'comprehensive',
      '综合应用题': 'comprehensive', '大题': 'comprehensive'}[fields.question_type];
    if (declaredKind && declaredKind !== question.type) return pending('type');
    const noteSubject = fields.chapter_id.split(':')[1];
    const subjects = new Set([question.subject, ...question.topics.map(t => topics.get(t)?.subject)]);
    const crossSubject = !subjects.has(noteSubject);
    // Some comprehensive questions have both CO and OS content. Their stable
    // identity is the official year and number, even when grouped differently.
    if (crossSubject && question.type === 'choice') return pending('subject');
    return {kind: 'matched', id, crossSubject};
  }

  function scan(notes, scannedAt = new Date().toISOString()) {
    const matched = new Set();
    const pending = [];
    const summary = {cards: 0, matchedCards: 0, exercises: 0, zero: 0, crossSubject: 0};
    for (const note of notes) {
      const result = match(note);
      if (result.kind === 'ignored') continue;
      summary.cards++;
      if (result.kind === 'matched') {
        matched.add(result.id);
        summary.matchedCards++;
        if (result.crossSubject) summary.crossSubject++;
      } else if (result.kind === 'pending') {
        pending.push({name: result.name, reason: result.reason});
      } else if (result.kind === 'exercise') {
        summary.exercises++;
      } else {
        summary.zero++;
      }
    }
    const ids = [...matched].sort((a, b) =>
      questions.get(b).year - questions.get(a).year || questions.get(a).number - questions.get(b).number);
    return {version: WRONG_SCHEMA, scannedAt, ids, summary, pending};
  }

  function validateSnapshot(value) {
    if (!value || value.version !== WRONG_SCHEMA || !Array.isArray(value.ids)) return null;
    if (!Number.isFinite(Date.parse(value.scannedAt)) || !value.summary || !Array.isArray(value.pending)) return null;
    if (value.ids.some(id => typeof id !== 'string' || !validIds.has(id))) return null;
    const ids = [...new Set(value.ids)];
    const fields = ['cards', 'matchedCards', 'exercises', 'zero', 'crossSubject'];
    const summary = Object.fromEntries(fields.map(field => [field, value.summary[field]]));
    if (fields.some(field => !Number.isSafeInteger(summary[field]) || summary[field] < 0)) return null;
    if (summary.matchedCards < ids.length || summary.crossSubject > summary.matchedCards ||
        summary.cards !== summary.matchedCards + summary.exercises + summary.zero + value.pending.length) return null;
    if (value.pending.some(entry => !entry || !Object.hasOwn(WRONG_REASONS, entry.reason))) return null;
    const pending = value.pending.map(entry => ({reason: entry.reason, ...(entry.name ? {name: wrongName(entry.name)} : {})}));
    return {version: WRONG_SCHEMA, scannedAt: new Date(value.scannedAt).toISOString(), ids, summary, pending};
  }

  return {match, scan, validateSnapshot};
}

if (typeof module === 'object' && module.exports) {
  module.exports = {WRONG_MAX_HEADER, WRONG_REASONS, createWrongBookMatcher};
}
