// 운영자용 코드 발급 옵션 읽기. 기본은 1개·10분(D-기존). 심사용으로만 개수와 만료를 늘린다.
// node issue-demo-code.mjs /abs/out.txt [--count 1~5] [--until 2026-12-14T23:59:00+09:00]
const MAX_COUNT = 5
const MAX_DAYS = 14
const DEFAULT_MS = 10 * 60 * 1000

export function parseIssueOptions(argv, now = new Date()) {
  const [output, ...rest] = argv
  if (!output || !output.startsWith('/')) throw new Error('absolute output path required')
  let count = 1
  let expiresAt = new Date(now.getTime() + DEFAULT_MS)
  for (let i = 0; i < rest.length; i += 2) {
    const [key, value] = [rest[i], rest[i + 1]]
    if (value === undefined) throw new Error(`missing value for ${key}`)
    if (key === '--count') {
      if (!/^\d+$/.test(value)) throw new Error('count must be a whole number')
      count = Number(value)
      if (count < 1 || count > MAX_COUNT) throw new Error(`count must be 1-${MAX_COUNT}`)
    } else if (key === '--until') {
      // 시간대(+09:00 또는 Z)가 없으면 서버 시간대에 따라 뜻이 바뀌므로 받지 않는다
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error('until needs a time zone')
      expiresAt = new Date(value)
      if (Number.isNaN(expiresAt.getTime())) throw new Error('invalid until')
      if (expiresAt <= now) throw new Error('until is in the past')
      if (expiresAt - now > MAX_DAYS * 24 * 60 * 60 * 1000) throw new Error(`until must be within ${MAX_DAYS} days`)
    } else throw new Error(`unknown option ${key}`)
  }
  return { output, count, expiresAt }
}
