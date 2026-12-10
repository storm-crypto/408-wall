'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {createWrongBookMatcher} = require('./matcher');

const matcher = createWrongBookMatcher({
  topics: [{id: 'co:cache', subject: 'co'}, {id: 'os:pages', subject: 'os'}],
  questions: [
    {id: '2023-18', year: 2023, number: 18, type: 'choice', subject: 'co', topics: ['co:cache']},
    {id: '2024-44', year: 2024, number: 44, type: 'comprehensive', subject: 'os', topics: ['os:pages']},
  ],
});
const time = '2026-04-01T12:00:00.000Z';

function card(overrides = {}) {
  const fields = {
    question_id: 'qid-abc012',
    chapter_id: '408:co:cache',
    source: '23年真题',
    question_number: '18',
    question_type: '选择题',
    wrong_count: '1',
    ...overrides,
  };
  return {
    name: '错题卡.md',
    text: '\uFEFF---\r\n' + Object.entries(fields).map(([key, value]) => key + ': ' + value).join('\r\n')
      + '\r\n---\r\n\nsource: 2009年408真题 第1题',
  };
}

test('matches current source forms, using the official number from the card or source', () => {
  assert.deepEqual(matcher.match(card()), {kind: 'matched', id: '2023-18', crossSubject: false});
  assert.deepEqual(matcher.match(card({source: '"2023年408真题 第１８题"', question_number: ''})),
    {kind: 'matched', id: '2023-18', crossSubject: false});
  assert.equal(matcher.match(card({source: '408真题', question_number: ''})).reason, 'identity');
  assert.equal(matcher.match(card({source: '2023年408真题 第19题'})).reason, 'conflict');
  assert.equal(matcher.match(card({source: '2025年408真题'})).reason, 'unavailable');
});

test('excludes specialty sources and zero wrongs, and checks the original question type and subject', () => {
  for (const source of ['老汤计组专项训练第18题', '23年真题改编', '2023年408模拟卷']) {
    assert.equal(matcher.match(card({source})).kind, 'exercise');
  }
  assert.equal(matcher.match(card({wrong_count: '0'})).kind, 'zero');
  assert.equal(matcher.match(card({question_type: '综合题'})).reason, 'type');
  assert.equal(matcher.match(card({chapter_id: '408:os:pages'})).reason, 'subject');
  assert.equal(matcher.match(card({chapter_id: 'math:gs:1'})).kind, 'ignored');
});

test('maps comprehensive questions by original identity and deduplicates cards on each scan', () => {
  const comprehensive = card({source: '2024年408真题 第44题', question_number: '', question_type: '综合题'});
  const scan = matcher.scan([card(), card(), comprehensive, card({source: '408真题'})], time);
  assert.deepEqual(scan.ids, ['2024-44', '2023-18']);
  assert.deepEqual(scan.summary, {cards: 4, matchedCards: 3, exercises: 0, zero: 0, crossSubject: 1});
  assert.equal(scan.pending[0].reason, 'identity');
  assert.deepEqual(matcher.validateSnapshot(scan), scan);
  assert.equal(matcher.validateSnapshot({...scan, ids: ['1900-1']}), null);
  assert.equal(matcher.validateSnapshot({...scan, pending: [{reason: '__proto__'}]}), null);
  assert.deepEqual(matcher.scan([comprehensive], time).ids, ['2024-44']);
});

test('keeps card status, real outcomes, schedule and the original card reference separate', () => {
  const recorded = card({status: '半会', last_review_at: '2026-12-09', next_review: '2026-12-10', wrong_count: '2'});
  recorded.card = {vault: '考试库', file: '错题本/408/测试卡'};
  recorded.text += [
    '',
    '- 2026-12-07 - 会 - 正文示例，历史以小节里的行计数',
    '### 历史记录',
    '- 2026-12-08 - 不会 - 当时选了 A',
    '- 2026-12-08 - 更新：只修订解析',
    '- 2026-02-30 - 会 - 不存在的日期',
    '- 2026-12-09 - 半会 - 提示后完成',
    '- 2026-12-09 - 会 - 同天第二条真实记录',
    '### 相关题目',
    '- 2026-12-10 - 不会 - 来自另一个小节',
  ].join('\r\n');
  const parsed = matcher.scan([recorded], time);
  const profile = parsed.profiles['2023-18'];
  assert.equal(profile.status, '半会');
  assert.equal(profile.wrongCount, 2);
  assert.equal(profile.lastReview, '2026-12-09');
  assert.equal(profile.nextReview, '2026-12-10');
  assert.deepEqual(profile.history.map(item => [item.day, item.status]), [
    ['2026-12-08', '不会'], ['2026-12-09', '半会'], ['2026-12-09', '会'],
  ]);
  assert.equal(profile.history[1].comment, '提示后完成');
  assert.deepEqual(profile.card, recorded.card);
  assert.deepEqual(matcher.validateSnapshot(parsed), parsed);
});

test('retains old bookmarks without fabricating review status or history', () => {
  const scan = matcher.scan([card()], time);
  const {profiles, ...old} = scan;
  assert.deepEqual(matcher.validateSnapshot(old).ids, scan.ids);
  assert.equal(matcher.validateSnapshot(old).profiles, null);
  assert.deepEqual(profiles['2023-18'].history, []);
  assert.equal(profiles['2023-18'].nextReview, '');
  assert.equal(profiles['2023-18'].status, '');
});

test('uses the newer card for a duplicate rather than counting both histories', () => {
  const initial = card({status: '不会', last_review_at: '2026-11-25'});
  const recent = card({status: '会', last_review_at: '2026-12-01'});
  recent.text += '\r\n### 历史记录\r\n- 2026-12-01 - 会 - 复习记录';
  const scan = matcher.scan([recent, initial], time);
  assert.equal(scan.summary.matchedCards, 2);
  assert.deepEqual(scan.ids, ['2023-18']);
  assert.equal(scan.profiles['2023-18'].status, '会');
  assert.equal(scan.profiles['2023-18'].history.length, 1);
});
