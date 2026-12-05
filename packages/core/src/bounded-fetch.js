/**
 * 바깥 서비스 호출 공통 제한 (2026-12-04 보안 점검 21·25)
 *
 * - 시간 제한 하나가 응답 머리뿐 아니라 본문을 다 읽을 때까지 걸린다. 넘으면 요청을 끊는다.
 * - 응답 본문은 정한 크기(기본 256KB)까지만 읽는다. 넘으면 읽기를 멈추고 실패로 돌려준다.
 * - 실패는 FetchLimitError(code: timeout | network | too_large | bad_json)로 던진다.
 *   호출하는 쪽은 지금까지처럼 고정 안내·조회 실패로 바꾼다(판정을 낮추지 않음).
 */

export const MAX_RESPONSE_BYTES = 256 * 1024;

export class FetchLimitError extends Error {
  /** @param {"timeout"|"network"|"too_large"|"bad_json"} code */
  constructor(code, message = code) {
    super(message);
    this.name = "FetchLimitError";
    this.code = code;
  }
}

function discardBody(res) {
  try { res?.body?.cancel?.().catch?.(() => {}); } catch { /* 이미 닫힘 */ }
}

/** 본문을 maxBytes까지만 읽어 문자열로. 스트림이 없는 가짜 응답(시험용)은 text()/json()으로 읽는다. */
async function readLimitedText(res, maxBytes) {
  const declared = Number(res.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    discardBody(res);
    throw new FetchLimitError("too_large");
  }
  const reader = res.body?.getReader?.();
  if (reader) {
    const decoder = new TextDecoder();
    let size = 0;
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        reader.cancel().catch(() => {});
        throw new FetchLimitError("too_large");
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  }
  if (typeof res.text === "function") {
    const text = String(await res.text());
    if (Buffer.byteLength(text) > maxBytes) throw new FetchLimitError("too_large");
    return text;
  }
  return null; // json()만 있는 가짜 응답
}

/**
 * @param {typeof fetch} fetchImpl
 * @param {string} url
 * @param {RequestInit} init
 * @param {{ timeoutMs: number, maxBytes?: number, readBody?: (res: Response) => boolean }} opts
 *   readBody: 본문을 읽을지(기본: res.ok일 때만). 읽지 않는 본문은 버린다.
 * @returns {Promise<{ res: Response, json?: any }>}
 */
export async function fetchJsonLimited(fetchImpl, url, init, { timeoutMs, maxBytes = MAX_RESPONSE_BYTES, readBody = (res) => res.ok } = {}) {
  const controller = new AbortController();
  let timer;
  // 가짜 fetch가 signal을 무시해도 시간 제한이 걸리도록 경쟁시킨다
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new FetchLimitError("timeout"));
    }, timeoutMs);
  });
  deadline.catch(() => {});
  let finished = false;
  try {
    let res;
    try {
      res = await Promise.race([fetchImpl(url, { ...init, signal: controller.signal }), deadline]);
    } catch (e) {
      if (e instanceof FetchLimitError) throw e;
      if (e?.name === "AbortError" || controller.signal.aborted) throw new FetchLimitError("timeout");
      throw new FetchLimitError("network", e?.message ?? "network");
    }
    if (!readBody(res)) {
      discardBody(res);
      finished = true;
      return { res };
    }
    let text;
    try {
      text = await Promise.race([readLimitedText(res, maxBytes), deadline]);
    } catch (e) {
      if (e instanceof FetchLimitError) throw e;
      if (e?.name === "AbortError" || controller.signal.aborted) throw new FetchLimitError("timeout");
      throw new FetchLimitError("network", e?.message ?? "network");
    }
    let json;
    try {
      json = text === null ? await Promise.race([res.json(), deadline]) : JSON.parse(text);
    } catch (e) {
      if (e instanceof FetchLimitError) throw e;
      throw new FetchLimitError("bad_json", e?.message ?? "bad_json");
    }
    finished = true;
    return { res, json };
  } finally {
    clearTimeout(timer);
    // 실패로 끝났으면 아직 열린 연결을 끊는다
    if (!finished) controller.abort();
  }
}
