import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildInviteUrl, buildJoinUrl, readInviteHash, readSetupHash } from '../data/invite.js'

describe('심사위원 등록 링크(#join=)', () => {
  it('참여 코드는 보호자 역할로 읽는다', () => {
    assert.equal(buildJoinUrl('https://familyshield.kr', '11223344'), 'https://familyshield.kr/setup#join=11223344')
    assert.deepEqual(readSetupHash('#join=11223344'), { role: 'guardian', code: '11223344' })
  })
  it('초대 코드는 부모님 역할로 읽는다', () => {
    assert.deepEqual(readSetupHash('#invite=87654321'), { role: 'parent', code: '87654321' })
  })
  it('형식이 틀리면 null', () => {
    for (const bad of ['', '#join=123', '#join=abcdefgh', '#joinx=11223344', null]) assert.equal(readSetupHash(bad), null, String(bad))
  })
})

describe('초대 링크·QR (12/4 시험 의견)', () => {
  it('코드는 # 뒤에 넣어 서버 접속 기록에 남지 않는다', () => {
    assert.equal(buildInviteUrl('https://familyshield.kr', '12345678'), 'https://familyshield.kr/setup#invite=12345678')
    assert.equal(buildInviteUrl('https://familyshield.kr/', '12345678'), 'https://familyshield.kr/setup#invite=12345678')
  })
  it('8자리 숫자가 아니면 링크를 만들지 않는다', () => {
    for (const bad of ['1234567', '123456789', 'abcdefgh', '', null, undefined]) {
      assert.throws(() => buildInviteUrl('https://familyshield.kr', bad))
    }
  })
  it('링크로 들어오면 코드를 꺼낸다', () => {
    assert.equal(readInviteHash('#invite=87654321'), '87654321')
    assert.equal(readInviteHash('#x=1&invite=87654321'), '87654321')
  })
  it('형식이 틀리거나 없으면 null', () => {
    for (const bad of ['', '#', '#invite=', '#invite=1234', '#invite=12345678x', '#invite=<script>', '#code=12345678', null]) {
      assert.equal(readInviteHash(bad), null, String(bad))
    }
  })
})
