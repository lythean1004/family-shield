/**
 * 화면 맞추기 (2026-11-30, 사용자 피드백): 어르신·함께 보기·30~40대 부모·만 14세 이상 본인이
 * 한 화면에서 글자 크기와 고대비를 고른다. 선택은 이 기기에만 저장한다.
 */
import { useContext } from 'react'
import { ContrastContext } from '../data/contrast-pref.js'

const SIZES = [
  ['large', '크게'],
  ['normal', '보통'],
]

export default function DisplayOptions() {
  const { highContrast, toggleContrast, textSize, setTextSize } = useContext(ContrastContext)
  return (
    <section className="display-options" aria-labelledby="display-options-title">
      <h2 className="display-options__title" id="display-options-title">화면 맞추기</h2>
      <p className="display-options__hint">보는 분에게 맞게 고르세요. 이 기기에만 저장돼요.</p>
      <p className="display-options__label" id="text-size-label">글자 크기</p>
      <div className="display-options__seg" role="group" aria-labelledby="text-size-label">
        {SIZES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={textSize === value}
            className={`display-options__size${textSize === value ? ' display-options__size--on' : ''}`}
            onClick={() => setTextSize(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="settings-toggle-row">
        <span className="display-options__label" id="contrast-label">고대비로 보기</span>
        <button
          type="button"
          role="switch"
          aria-checked={highContrast}
          aria-labelledby="contrast-label"
          className={`settings-toggle${highContrast ? ' settings-toggle--on' : ''}`}
          onClick={toggleContrast}
        >
          <span className="settings-toggle__thumb" />
        </button>
      </div>
    </section>
  )
}
