import { StrictMode, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { captureSharedText } from './data/share.js'
import { applyContrast, CONTRAST_KEY, ContrastContext, nextPref, readPref, resolveContrast } from './data/contrast-pref.js'
import { applyTextSize, readTextSize, TEXT_SIZE_KEY } from './data/text-size-pref.js'

// 공유받은 문자 원문(/share?text=…)을 화면을 그리기 전에 메모리로 옮기고 주소창·방문 기록에서 지운다(보안 점검 #153)
captureSharedText()

const more = window.matchMedia?.('(prefers-contrast: more)')
const forced = window.matchMedia?.('(forced-colors: active)')
function subscribeToDevice(callback) {
  more?.addEventListener('change', callback)
  forced?.addEventListener('change', callback)
  return () => {
    more?.removeEventListener('change', callback)
    forced?.removeEventListener('change', callback)
  }
}

function deviceMode(pref) {
  return resolveContrast(pref, { prefersMore: more?.matches, forcedColors: forced?.matches })
}

function readDevicePref() {
  try { return readPref(window.localStorage) } catch { return 'auto' }
}

const initialPref = readDevicePref()
applyContrast(document, deviceMode(initialPref))

function readDeviceTextSize() {
  try { return readTextSize(window.localStorage) } catch { return 'large' }
}
const initialTextSize = readDeviceTextSize()
applyTextSize(document, initialTextSize)

function AppWithContrast() {
  const [pref, setPref] = useState(initialPref)
  const mode = useSyncExternalStore(subscribeToDevice, () => deviceMode(pref))
  const [textSize, setTextSizeState] = useState(initialTextSize)
  useLayoutEffect(() => { applyContrast(document, mode) }, [mode])
  useLayoutEffect(() => { applyTextSize(document, textSize) }, [textSize])
  useEffect(() => {
    function sync(event) {
      if (event.key === CONTRAST_KEY || event.key === null) setPref(readDevicePref())
      if (event.key === TEXT_SIZE_KEY || event.key === null) setTextSizeState(readDeviceTextSize())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  function toggleContrast() {
    const next = nextPref(mode)
    setPref(next)
    try { window.localStorage.setItem(CONTRAST_KEY, next) } catch { /* 이번 탭에서만 적용 */ }
  }

  function setTextSize(size) {
    const next = size === 'normal' ? 'normal' : 'large'
    setTextSizeState(next)
    try { window.localStorage.setItem(TEXT_SIZE_KEY, next) } catch { /* 이번 탭에서만 적용 */ }
  }

  return (
    <ContrastContext.Provider value={{ highContrast: mode === 'high', toggleContrast, textSize, setTextSize }}>
      <App />
    </ContrastContext.Provider>
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppWithContrast />
  </StrictMode>,
)
