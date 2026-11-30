import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { applyTextSize, readTextSize, TEXT_SIZE_KEY } from '../data/text-size-pref.js'

// 기대값(운영자 결정 2026-11-30): 기본은 '크게'(어르신 150%), '보통'은 30~40대·14세 이상 본인용
describe('기기에 저장한 글자 크기', () => {
  for (const [value, expected] of [[null, 'large'], ['invalid', 'large'], ['large', 'large'], ['normal', 'normal']]) {
    it(`저장값 ${value} → ${expected}`, () => {
      const storage = { getItem(key) { assert.equal(key, 'fs-text-size'); return value } }
      assert.equal(readTextSize(storage), expected)
    })
  }

  it('저장소를 읽을 수 없으면 크게 보기', () => {
    assert.equal(readTextSize({ getItem() { throw new Error('접근 제한') } }), 'large')
    assert.equal(readTextSize(null), 'large')
  })

  it('키 이름이 대비 설정과 겹치지 않는다', () => {
    assert.equal(TEXT_SIZE_KEY, 'fs-text-size')
  })

  it('문서 루트에 글자 크기를 적용한다', () => {
    const attrs = new Map()
    const doc = { documentElement: { setAttribute: (key, value) => attrs.set(key, value) } }
    for (const size of ['large', 'normal']) {
      applyTextSize(doc, size)
      assert.equal(attrs.get('data-text-size'), size)
    }
  })
})

describe('글자 크기 CSS', () => {
  const css = readFileSync(new URL('../index.css', import.meta.url), 'utf8')
  it('보통 크기는 부모님 화면 토큰을 20px 본문으로 덮어쓴다', () => {
    const block = css.match(/\[data-text-size="normal"\]\s*\.mode-parent\s*\{([^}]*)\}/)
    assert.ok(block, '보통 크기 블록이 있어야 한다')
    assert.match(block[1], /--fs-body:\s*1\.25rem/)
    assert.match(block[1], /--fs-small:\s*1rem/)
  })
  it('크게(기본)는 기존 150% 값을 유지한다', () => {
    const block = css.match(/\n\.mode-parent\s*\{([^}]*)\}/)
    assert.match(block[1], /--fs-body:\s*1\.875rem/)
  })
})
