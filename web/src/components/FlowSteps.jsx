/**
 * FlowSteps — 가족 확인이 어디까지 됐는지 3단계로 보여 준다 (2026-12-03 개선안)
 * current: 1(결과) | 2(가족에게 묻기) | 3(가족의 답)
 */
export const FLOW_STEPS = ['결과', '가족에게 묻기', '가족의 답']

export default function FlowSteps({ current }) {
  return (
    <ol className="flow-steps" aria-label={`가족 확인 3단계 중 ${current}단계: ${FLOW_STEPS[current - 1]}`}>
      {FLOW_STEPS.map((label, i) => {
        const n = i + 1
        const state = n < current ? 'done' : n === current ? 'now' : 'todo'
        return (
          <li key={label} className={`flow-steps__item flow-steps__item--${state}`} aria-current={state === 'now' ? 'step' : undefined}>
            <span className="flow-steps__dot" aria-hidden="true">{state === 'done' ? '✓' : n}</span>
            <span className="flow-steps__label">{label}</span>
          </li>
        )
      })}
    </ol>
  )
}
