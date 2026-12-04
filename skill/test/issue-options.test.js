// 심사용 확인 코드 발급 옵션(2026-12-04). 기대값은 사람이 정한 규칙:
// 기본은 1개·10분, 개수는 1~5개, 만료는 지금보다 뒤이면서 14일 안, 시간대가 적힌 시각만 받는다.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseIssueOptions } from '../src/issue-options.js'

const NOW = new Date('2026-12-04T10:00:00+09:00')

test('기본값: 코드 1개, 10분 뒤 만료', () => {
  const o = parseIssueOptions(['/home/fsops/c.txt'], NOW)
  assert.equal(o.output, '/home/fsops/c.txt')
  assert.equal(o.count, 1)
  assert.equal(o.expiresAt.toISOString(), '2026-12-04T01:10:00.000Z')
})

test('심사용: 3개, 12/14 밤까지', () => {
  const o = parseIssueOptions(['/home/fsops/c.txt', '--count', '3', '--until', '2026-12-14T23:59:00+09:00'], NOW)
  assert.equal(o.count, 3)
  assert.equal(o.expiresAt.toISOString(), '2026-12-14T14:59:00.000Z')
})

test('잘못된 값은 막는다', () => {
  const bad = [
    [],                                                              // 출력 파일 없음
    ['relative.txt'],                                                // 절대 경로 아님
    ['/x', '--count', '0'], ['/x', '--count', '6'], ['/x', '--count', '2.5'], ['/x', '--count'],
    ['/x', '--until', '2026-12-03T23:00:00+09:00'],                  // 이미 지남
    ['/x', '--until', '2026-12-19T10:00:01+09:00'],                  // 14일 넘음
    ['/x', '--until', '2026-12-14T23:59:00'],                        // 시간대 없음
    ['/x', '--until', 'tomorrow'],
    ['/x', '--what', '1'],                                           // 모르는 옵션
  ]
  for (const argv of bad) assert.throws(() => parseIssueOptions(argv, NOW), undefined, JSON.stringify(argv))
})
