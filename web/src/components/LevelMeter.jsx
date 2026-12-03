/**
 * LevelMeter — 위험 단계 3칸 표시 (2026-12-03 개선안)
 * 색만이 아니라 위치(왼쪽→오른쪽)와 모양(동그라미·세모·팔각형)으로도 단계를 구분한다.
 * 단계는 규칙 코드가 정한 값을 그대로 보여 줄 뿐, 여기서 정하지 않는다.
 * level: 'danger' | 'caution' | 'check'
 */
export const LEVELS = [
  { key: 'check', label: '확인 필요' },
  { key: 'caution', label: '주의' },
  { key: 'danger', label: '위험' },
]

const SHAPES = {
  check: <circle cx="12" cy="12" r="9" />,
  caution: <path d="M12 3 22 20H2z" />,
  danger: <path d="M8 2h8l6 6v8l-6 6H8l-6-6V8z" />,
}

export default function LevelMeter({ level }) {
  const current = LEVELS.find((l) => l.key === level) ?? LEVELS[0]
  return (
    <ol className="level-meter" aria-label={`위험 단계: 3단계 중 ${current.label}`}>
      {LEVELS.map((l) => {
        const on = l.key === current.key
        return (
          <li
            key={l.key}
            className={`level-meter__seg level-meter__seg--${l.key}${on ? ' level-meter__seg--on' : ''}`}
            aria-current={on ? 'true' : undefined}
          >
            {on && (
              <svg className="level-meter__shape" viewBox="0 0 24 24" aria-hidden="true">
                {SHAPES[l.key]}
              </svg>
            )}
            {l.label}
          </li>
        )
      })}
    </ol>
  )
}
