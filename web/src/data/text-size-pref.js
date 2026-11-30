// 화면 맞추기: 글자 크기. 이 기기(localStorage)에만 저장하고 서버로 보내지 않는다.
// large = 부모님 화면 150%(기본, 어르신·함께 보기), normal = 20px 본문(30~40대·만 14세 이상 본인)
export const TEXT_SIZE_KEY = 'fs-text-size'

export function readTextSize(storage) {
  try {
    return storage?.getItem(TEXT_SIZE_KEY) === 'normal' ? 'normal' : 'large'
  } catch {
    return 'large'
  }
}

export function applyTextSize(doc, size) {
  doc.documentElement.setAttribute('data-text-size', size)
}
