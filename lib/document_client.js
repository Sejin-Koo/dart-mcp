// dart-mcp / lib/document_client.js
//
// 공시서류 원본파일(document.xml) 다운로드·파싱. dart_client.js의 정형 API 8종과
// 달리 서술형 본문(사업의 내용/계열회사/정관 목적/주석/별첨)을 다룬다.
//
// 설계 원칙 (2026-08-08 신설 배경):
// 1. 응답은 추출된 일부(개요/카운트/슬라이스)만 반환한다 — 원문 전체를 그대로 반환하면
//    그 자체로 MCP 응답 크기 제한에 걸리고, 다운스트림에서 통째로 컨텍스트에 올려버릴
//    위험도 있다. (2026-10-31 변경: 원문 zip은 lib/doc_cache.js가 Vercel Blob 비공개
//    저장소에 접수번호 단위로 24시간 보관한다. 같은 보고서를 다시 조회할 때 opendart에서
//    새로 받지 않기 위해서다. 보관소가 없거나 실패하면 종전처럼 직접 받는다.)
// 2. corpCode.xml(3.5MB)을 요청 처리 경로에서 직접 받다가 Vercel 함수에서 대용량 파일
//    다운로드가 지연되는 문제가 실측된 바 있다(scripts/refresh-corp-code.mjs 참고).
//    document.xml은 그보다 작지만(감사보고서 40KB대, 사업보고서 500KB대 zip) 같은
//    호스트이므로 동일 위험을 가정해 재시도+타임아웃을 둔다.
// 3. TLS 핸드셰이크 실패·503은 이 API의 흔한 일시 오류이므로(원인 불문 재시도로 대개
//    풀림), 에러 메시지에 재시도 여부와 curl 직접 호출 폴백 경로를 함께 안내한다.

import AdmZip from "adm-zip";
import { getZipWithCache } from "./doc_cache.js";

const DOC_URL = "https://opendart.fss.or.kr/api/document.xml";

function getApiKey() {
  const key = process.env.DART_API_KEY;
  if (!key) {
    throw new Error("DART_API_KEY 환경변수가 설정되어 있지 않습니다. Vercel 프로젝트 설정에서 등록하세요.");
  }
  return key;
}

// ---------------------------------------------------------------------------
// 1. 다운로드 (타임아웃, maxDuration=300초 예산 안에서 마무리)
// ---------------------------------------------------------------------------

// scripts/refresh-corp-code.mjs에 기록된 실측(corpCode.xml 3.5MB가 Vercel 함수에서
// 60초를 넘겨도 안 끝나는 대용량 다운로드 스로틀링)과 동일 계열 증상이 document.xml
// (사업보고서 기준 zip 500KB대)에서도 실측 확인됨(2026-08-08) — 짧은 시도를 여러 번
// 반복해도 매번 타임아웃만 나고 실패했다. 재시도 횟수보다 한 번의 시도에 예산을 몰아주는
// 쪽이 낫다: maxDuration=60초 예산 안에서 단일 시도에 대부분을 쓰고, unzip·파싱·응답
// 오버헤드용으로 약 8초만 남긴다.
// 2026-10-31 변경: 대용량 사업보고서 zip(실측 0.9MB)이 opendart에서 55초 걸려 50초 예산으로는
// 매번 끊기고 보관본도 생기지 않았다. maxDuration을 300초로 올리고 한 번의 시도에 240초를 준다.
// 호출한 쪽이 먼저 끊어도 함수는 끝까지 돌아 보관본을 남기므로 다음 호출은 보관본으로 빠르게 끝난다.
const ATTEMPT_TIMEOUT_MS = 240_000;
const BACKOFF_MS = [0];

async function downloadZip(rcept_no) {
  const key = getApiKey();
  const url = `${DOC_URL}?crtfc_key=${key}&rcept_no=${rcept_no}`;
  let lastErr;
  for (let attempt = 1; attempt <= BACKOFF_MS.length; attempt++) {
    if (BACKOFF_MS[attempt - 1]) await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt - 1]));
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ATTEMPT_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
        signal: ac.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      // zip 시그니처(PK) 검증 — DART가 에러를 text/plain으로 반환할 때 이를 zip으로
      // 오인해 adm-zip에서 알아보기 어려운 에러를 내는 것을 방지.
      if (buf.length < 100 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
        const preview = buf.toString("utf-8", 0, Math.min(buf.length, 300));
        // OpenDART 정기·임시 점검(status 800)은 재시도·curl 전환으로 풀리지 않는다 — 바로 알리고 끝낸다.
        if (/<status>\s*800\s*<\/status>/.test(preview)) {
          const e = new Error(
            `OpenDART 시스템 점검 중(status 800) — 원천 서비스가 원문 내려받기를 막고 있습니다. ` +
              `다시 불러도 같은 응답이 오므로 점검이 끝난 뒤 다시 조회하세요. ` +
              `공시 목록·기업개황은 점검 중에도 될 수 있습니다. 답변에는 '원문 미확인(OpenDART 점검 중)'으로 적고, ` +
              `원문 대신 쓴 값(언론 보도 등)은 그 출처를 밝히세요.`
          );
          e.maintenance = true;
          throw e;
        }
        // 접수번호가 틀렸거나(013) 원본 파일이 없는 공시(014)는 다시 불러도 같다 — '한 번 더 불러 보라'는 안내를 붙이지 않는다
        const code = (preview.match(/<status>\s*(\d+)\s*<\/status>/) || [])[1];
        if (code === "013" || code === "014") {
          const e = new Error(
            code === "013"
              ? `접수번호 ${rcept_no}에 해당하는 공시가 없습니다. 접수번호가 틀린 것이니 다시 부르지 말고 dart_search_disclosure로 14자리 접수번호를 확인하세요.`
              : `접수번호 ${rcept_no} 공시에는 OpenDART가 제공하는 원본 파일이 없습니다. 다시 불러도 같으니 dart.fss.or.kr의 공시 화면에서 확인하세요.`
          );
          e.final = true;
          throw e;
        }
        throw new Error(`정상 zip이 아님 (size=${buf.length}). 응답 미리보기: ${preview}`);
      }
      return buf;
    } catch (err) {
      if (err && (err.maintenance || err.final)) throw err;
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(
    // 에이전트(셸 없음)와 계정 채팅이 같은 문구를 받는다 — 내부 스크립트·스킬 이름은 넣지 않는다(2026-12-03).
    `document.xml 다운로드 실패: ${lastErr?.message}. ` +
      `큰 원문(zip)은 DART 서버에서 내려받기가 늦어지거나 끊기는 일이 있습니다. ` +
      `같은 호출을 한 번 더 해 보세요(서버가 끝까지 받아 두었으면 두 번째는 빠릅니다). ` +
      `그래도 안 되면 이 공시는 '원문 미확인'으로 적고, 공시 목록·재무제표 도구로 확인되는 값만 쓰세요. ` +
      `셸을 쓸 수 있는 환경이면 OpenDART document.xml API(인증키 필요)로 rcept_no=${rcept_no}를 직접 받아 볼 수도 있습니다.`
  );
}

// ---------------------------------------------------------------------------
// 2. 압축 해제 + 텍스트 정제
// ---------------------------------------------------------------------------

function unzipEntries(buf) {
  const zip = new AdmZip(buf);
  return zip.getEntries().map((e) => {
    const { text, encoding } = decodeXml(e.getData());
    return { name: e.entryName, xml: text, encoding };
  });
}

// 인코딩 자동 판별 — 2026-08-08 실측으로 확인된 사항:
// 최근 제출분(예: 2026-03 사업보고서)은 UTF-8이지만, 구버전 제출분(예: 2021-03 제출
// 사업보고서 rcept_no=20210319001198)은 EUC-KR(CP949)이다. UTF-8로 고정 디코딩하면
// 구버전 문서는 한글이 전부 U+FFFD로 깨지고, 그 결과 태그명조차 매칭되지 않아
// 키워드 카운트가 전부 0건으로 나온다("문서에 없음"으로 오인하기 쉬운 실패 형태).
// 따라서 UTF-8로 먼저 디코딩해 깨짐 비율을 보고, 과도하면 EUC-KR로 재디코딩한다.
const REPLACEMENT_CHAR = "\uFFFD";

function decodeXml(buf) {
  const utf8 = new TextDecoder("utf-8").decode(buf);
  // 표본만 검사(앞부분 200KB)해도 충분하며, 대용량 문서에서 전체 스캔 비용을 피한다.
  const sample = utf8.slice(0, 200_000);
  let bad = 0;
  for (const ch of sample) if (ch === REPLACEMENT_CHAR) bad++;
  const badRatio = sample.length ? bad / sample.length : 0;
  // UTF-8 문서에도 원문 자체에 깨진 글자가 드물게 섞일 수 있어 0이 아닌 임계값을 둔다.
  if (badRatio < 0.001) return { text: utf8, encoding: "utf-8" };

  try {
    const euckr = new TextDecoder("euc-kr").decode(buf);
    const euckrSample = euckr.slice(0, 200_000);
    let euckrBad = 0;
    for (const ch of euckrSample) if (ch === REPLACEMENT_CHAR) euckrBad++;
    const euckrRatio = euckrSample.length ? euckrBad / euckrSample.length : 0;
    // 더 적게 깨지는 쪽을 채택 (둘 다 나쁘면 최소한 덜 나쁜 쪽)
    if (euckrRatio < badRatio) return { text: euckr, encoding: "euc-kr" };
  } catch {
    // TextDecoder가 euc-kr을 지원하지 않는 런타임이면 UTF-8 결과를 그대로 사용
  }
  return { text: utf8, encoding: "utf-8" };
}
const ENTITY_MAP = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, ent) => {
    if (ent[0] === "#") {
      const code = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITY_MAP[ent] ?? m;
  });
}

export function toPlainText(xml) {
  // 짧은 주요사항보고서(xforms 양식)는 본문 앞에 <style> CSS가 1,000자 넘게 붙어 있어 처음부터 읽기·키워드 검색에 섞인다(2026-12-02 실측)
  let t = xml.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ");
  t = decodeEntities(t);
  t = t.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n");
  return t;
}

// ---------------------------------------------------------------------------
// 3. 개요(outline) — TITLE 앵커 + SUMMARY 블록
// ---------------------------------------------------------------------------

const SUMMARY_FIELDS = ["TOT_ASSETS", "TOT_DEBTS", "TOT_SALES", "TOT_EMPL", "IFRS_YN", "GMSH_DATE", "AUDIT_CIK"];

function extractSummary(xml) {
  const m = xml.match(/<SUMMARY[^>]*>([\s\S]*?)<\/SUMMARY>/i);
  if (!m) return null;
  const block = m[1];
  const out = {};
  for (const f of SUMMARY_FIELDS) {
    const fm = block.match(new RegExp(`<${f}>([^<]*)</${f}>`, "i"));
    if (fm) out[f] = fm[1].trim();
  }
  return Object.keys(out).length ? out : null;
}

function extractTitleAnchors(xml) {
  const anchors = [];
  const re = /<TITLE\b([^>]*)>/gi;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const engMatch = attrs.match(/ENG="([^"]*)"/i);
    // 한글 제목(태그 안 글)을 준다 — 전에는 ENG 속성만 줘서 영문 제목이나 '(ENG 속성 없음)'만 보였고, 그 말로는 본문을 찾을 수 없었다
    const close = xml.indexOf("</TITLE", re.lastIndex);
    const title = close > 0 && close - re.lastIndex < 600 ? toPlainText(xml.slice(re.lastIndex, close)).replace(/\s+/g, " ").trim() : "";
    anchors.push({ title, eng: engMatch ? engMatch[1] : null, attrs: attrs.trim() });
  }
  return anchors;
}

function buildOutline(entries) {
  return entries.map((e, i) => {
    const summary = extractSummary(e.xml);
    const titles = extractTitleAnchors(e.xml);
    return {
      fileIndex: i,
      file: e.name,
      sizeChars: e.xml.length,
      encoding: e.encoding,
      summary,
      titleAnchors: titles.length ? titles : null,
      note: titles.length
        ? undefined
        : "이 문서에는 <TITLE> 앵커가 없습니다 — mode=count/extract로 표제 텍스트를 직접 탐색하세요(예: 자간이 벌어진 '재 무 상 태 표' 형태일 수 있어 keyword 매칭은 기본적으로 공백을 허용합니다). 짧은 공시(주요사항보고서 등)는 mode=extract에 keyword를 비우면 본문 처음부터 읽습니다.",
    };
  });
}

// ---------------------------------------------------------------------------
// 4. 키워드 카운트 / 슬라이스 추출 (공백 유연 매칭 — man-dart 6-4 자간 문제 대응)
// ---------------------------------------------------------------------------

function fuzzyPattern(keyword) {
  // 한 글자씩 사이에 \s*를 끼워 "재 무 상 태 표"처럼 자간이 벌어진 표제도 잡는다.
  const escaped = [...keyword].map((ch) => ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return escaped.join("\\s*");
}

function countKeyword(plain, keyword, fuzzy = true) {
  const pattern = fuzzy ? fuzzyPattern(keyword) : keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(pattern, "g");
  const matches = plain.match(re);
  return matches ? matches.length : 0;
}

function findOccurrences(plain, keyword, fuzzy = true) {
  const pattern = fuzzy ? fuzzyPattern(keyword) : keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(pattern, "g");
  const out = [];
  let m;
  while ((m = re.exec(plain))) {
    const start = Math.max(0, m.index - 40);
    out.push({ index: m.index, preview: plain.slice(start, m.index + 40).trim() });
    if (m.index === re.lastIndex) re.lastIndex++; // 빈 매칭 무한루프 방지
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. 공개 API
// ---------------------------------------------------------------------------
// processEntries는 네트워크 호출과 분리된 순수 함수라 단위테스트가 가능하다
// (다운로드 없이 임의의 zip entries 배열로 파싱 로직만 검증할 수 있음).

// 대상 파일에서 0건인 키워드가 다른 파일(첨부 등)에 있는지 센다. 사업보고서는 0번 파일이 본문이 아닌 경우가 있다
// (실측 2026-11-05: 20260318000966은 [0]·[2]가 첨부, [1]이 본문 — 기본 fileIndex=0으로 찾으면 '발견되지 않음'만 나옴).
function elsewhereCounts(entries, fileIndex, keyword, fuzzy) {
  const out = [];
  entries.forEach((e, i) => {
    if (i === fileIndex) return;
    const n = countKeyword(plainOf(e), keyword, fuzzy);
    if (n > 0) out.push({ fileIndex: i, file: e.name, count: n });
  });
  return out;
}
const plainCache = new WeakMap();
function plainOf(entry) {
  if (!plainCache.has(entry)) plainCache.set(entry, toPlainText(entry.xml));
  return plainCache.get(entry);
}
function addElsewhere(r, entries, fileIndex, fuzzy) {
  if (r.occurrenceCount !== 0 || entries.length < 2) return r;
  const where = elsewhereCounts(entries, fileIndex, r.keyword, fuzzy);
  if (!where.length) return Object.assign(r, { note: `이 문서의 어느 파일(${entries.length}개)에서도 발견되지 않았습니다.` });
  return Object.assign(r, { elsewhere: where, note: `이 파일에서는 발견되지 않았지만 다른 파일에 있습니다 — ${where.map((w) => `fileIndex ${w.fileIndex}에 ${w.count}건`).join(", ")}. 그 fileIndex로 다시 추출하세요.` });
}

const MULTI_EXTRACT_MAX = 10;

// 키워드 하나의 주변 텍스트. firstWithPreview면 여러 곳에서 발견돼도 첫 위치 본문을 주고 나머지는 미리보기로 붙인다.
function extractOne(plain, keyword, { charsAfter = 3000, occurrenceIndex, fuzzy = true, firstWithPreview = false } = {}) {
  const occs = findOccurrences(plain, keyword, fuzzy);
  if (occs.length === 0) return { keyword, occurrenceCount: 0, note: "본문에서 발견되지 않았습니다." };
  if (occs.length > 1 && occurrenceIndex === undefined && !firstWithPreview) {
    return {
      keyword,
      occurrenceCount: occs.length,
      preview: occs.map((o, i) => ({ occurrenceIndex: i + 1, preview: o.preview })),
      note: "여러 곳에서 발견되었습니다. occurrenceIndex(1부터)로 위치를 지정해 재호출하세요.",
    };
  }
  const chosen = occurrenceIndex ? occs[occurrenceIndex - 1] : occs[0];
  if (!chosen) throw new Error(`occurrenceIndex 범위 초과 (1~${occs.length}).`);
  const out = {
    keyword,
    occurrenceCount: occs.length,
    occurrenceIndex: occurrenceIndex || 1,
    text: plain.slice(chosen.index, chosen.index + charsAfter).trim(),
  };
  const om = omittedAt(out.text);
  if (om) out.omittedIn = om;
  if (firstWithPreview && occs.length > 1) {
    out.preview = occs.slice(1).map((o, i) => ({ occurrenceIndex: i + 2, preview: o.preview }));
    out.note = "다른 위치는 미리보기만 붙였습니다 — 필요하면 keyword와 occurrenceIndex로 그 위치를 다시 추출하세요.";
  }
  return out;
}

/**
 * 본문 파일 고르기. 사업보고서처럼 파일이 여럿인 공시는 [0]이 감사보고서·첨부이고 본문이 [1]인 경우가 있다
 * (실측 2026-11-05 20260318000966, 2026-12-02 서희건설 20260324000013 — [0]=_00761 감사보고서, [1]=접수번호.xml 본문).
 * 기본값을 0으로 두면 본문 키워드가 0건으로 나와 '없음'으로 오판된다. 이름이 '접수번호.xml'(밑줄 접미 없음)인
 * 파일을 본문으로 보고, 없으면 가장 큰 파일, 그래도 없으면 0.
 */
export function pickMainIndex(entries) {
  if (!entries || entries.length <= 1) return 0;
  const exact = entries.findIndex((e) => /^\d{14}\.xml$/i.test(String(e.name || "").split("/").pop()));
  if (exact >= 0) return exact;
  let best = 0;
  entries.forEach((e, i) => { if ((e.xml || "").length > (entries[best].xml || "").length) best = i; });
  return best;
}

// 분기·반기보고서는 기업공시서식 작성기준에 따라 일부 항목(제재 현황·계열회사 상세 등)을 '분기보고서에 기재하지 않습니다'로
// 비워 둔다. 값이 없다는 뜻이 아니라 직전 반기·사업보고서에 있다는 뜻인데, 최신 분기보고서만 읽고 그 사이 확정된 제재를
// 빠뜨린 일이 있었다(2026-12-29 답변 비교 시험 46, 2026-12-04에도 반기보고서를 보지 않아 옛 신용등급을 최신으로 씀).
// 문구는 회사마다 다르다: "본 항목은 … 분기보고서에 기재하지 않습니다", "… 분기보고서상 기재를 생략합니다".
const OMIT_RE = /(분기|반기)\s*보고서\s*(?:에는|에서는|에서|에|상에는|상)?\s*(?:그\s*|해당\s*)?(?:기재[를가]?\s*(?:하지\s*(?:않|아니)|생략)|생략)/;
export function omittedSections(plain) {
  if (!OMIT_RE.test(plain)) return [];
  const lines = plain.split(/\n/).map((x) => x.trim()).filter(Boolean);
  const out = [];
  let kind = null;
  lines.forEach((l, i) => {
    const m = l.match(OMIT_RE);
    if (!m || l.length > 200) return;
    kind = kind || m[1];
    // 바로 앞의 제목 줄(번호가 붙은 짧은 줄)을 찾는다. 앞 줄도 생략 문구면 더 올라가지 않는다.
    const prev = [lines[i - 1], lines[i - 2]].find((x) => x && x.length <= 60 && !OMIT_RE.test(x));
    if (prev && !out.includes(prev)) out.push(prev);
  });
  if (kind) out.kind = kind;
  return out;
}
/** 뽑은 글의 앞부분이 생략 문구이면(제목 바로 아래) 그 보고서 종류를 돌려준다 */
const omittedAt = (text) => (String(text || "").slice(0, 300).match(OMIT_RE) || [])[1] || null;

export function processEntries(entries, { mode = "outline", fileIndex, keywords, keyword, charsAfter = 3000, occurrenceIndex, fuzzy = true } = {}) {
  const mainIndex = pickMainIndex(entries);
  if (mode === "outline") {
    const om = omittedSections(plainOf(entries[mainIndex]));
    return { fileCount: entries.length, mainIndex, ...(om.length ? { omitted: { kind: om.kind, sections: om } } : {}), files: buildOutline(entries).map((f) => (entries.length > 1 && f.fileIndex === mainIndex ? { ...f, main: true } : f)) };
  }
  const autoPicked = fileIndex === undefined || fileIndex === null;
  if (autoPicked) fileIndex = mainIndex;

  if (fileIndex < 0 || fileIndex >= entries.length) {
    throw new Error(`fileIndex 범위 초과 (0~${entries.length - 1}). 먼저 mode=outline으로 파일 목록을 확인하세요.`);
  }
  const target = entries[fileIndex];
  const plain = plainOf(target);

  if (mode === "count") {
    if (!Array.isArray(keywords) || keywords.length === 0) {
      throw new Error("mode=count에는 keywords(배열)가 필요합니다.");
    }
    const counts = Object.fromEntries(keywords.map((k) => [k, countKeyword(plain, k, fuzzy)]));
    const elsewhere = {};
    if (entries.length > 1) for (const [k, n] of Object.entries(counts)) if (n === 0) { const w = elsewhereCounts(entries, fileIndex, k, fuzzy); if (w.length) elsewhere[k] = w; }
    const om = Object.values(counts).some((n) => n === 0) ? omittedSections(plain) : [];
    return { file: target.name, fileIndex, ...(autoPicked && entries.length > 1 ? { autoMain: true } : {}), ...(om.length ? { omitted: { kind: om.kind, sections: om } } : {}), counts, ...(Object.keys(elsewhere).length ? { elsewhere } : {}) };
  }

  if (mode === "extract") {
    const opts = { charsAfter, occurrenceIndex, fuzzy };
    keyword = String(keyword || "").trim();
    if (keyword) return { file: target.name, fileIndex, ...(autoPicked && entries.length > 1 ? { autoMain: true } : {}), ...addElsewhere(extractOne(plain, keyword, opts), entries, fileIndex, fuzzy) };
    // keyword 없이 keywords(여러 개)만 온 경우 — 거절하지 않고 키워드마다 주변 텍스트를 뽑아 묶어 돌려준다
    // (2026-11-05: 업무 에이전트가 extract에 keywords 배열을 넘겨 거절된 실측). 여러 곳에서 발견되면
    // 미리보기 목록만 주는 단일 키워드와 달리, 첫 위치 본문과 나머지 위치 미리보기를 함께 준다.
    const list = (Array.isArray(keywords) ? keywords : []).map((k) => String(k || "").trim()).filter(Boolean);
    // keyword·keywords가 모두 비면 본문 처음부터 charsAfter만큼 준다. 짧은 주요사항보고서·공정공시(목차 없음, 수천 자)는
    // 찾을 낱말을 미리 알 수 없어 업무 에이전트가 keyword 없이(또는 빈 문자열로) extract를 되풀이해 거절당했다
    // (2026-12-02 시공사 실사 답변 시험 27건). 거절 대신 처음부터 읽게 하고, 남은 분량을 알린다.
    if (list.length === 0) {
      const text = plain.slice(0, charsAfter).trim();
      return { file: target.name, fileIndex, ...(autoPicked && entries.length > 1 ? { autoMain: true } : {}), fromStart: true, totalChars: plain.length, returnedChars: Math.min(charsAfter, plain.length), text };
    }
    if (list.length > MULTI_EXTRACT_MAX) throw new Error(`mode=extract의 keywords는 한 번에 ${MULTI_EXTRACT_MAX}개까지입니다.`);
    const results = list.map((k) => addElsewhere(extractOne(plain, k, { ...opts, occurrenceIndex: undefined, firstWithPreview: true }), entries, fileIndex, fuzzy));
    return { file: target.name, fileIndex, ...(autoPicked && entries.length > 1 ? { autoMain: true } : {}), multi: true, results };
  }

  throw new Error(`알 수 없는 mode: ${mode} (outline/count/extract 중 하나)`);
}

// 네트워크 다운로드 + 파싱을 합친 실제 도구용 엔트리포인트.
// 원문 buf/entries는 이 함수 실행 범위 안에서만 존재하고 반환값에는 포함되지 않는다
// (영속 저장 안 함 — 설계 원칙 1번).
export async function getDocumentText({ rcept_no, ...opts }) {
  if (!rcept_no) throw new Error("rcept_no는 필수입니다(dart_search_disclosure 결과의 접수번호 14자리).");
  const t0 = Date.now();
  const { buf, cache } = await getZipWithCache(rcept_no, () => downloadZip(rcept_no));
  const entries = unzipEntries(buf);
  const result = processEntries(entries, opts);
  return { rcept_no, ...result, cache: { ...cache, elapsedMs: Date.now() - t0 } };
}

// ---------------------------------------------------------------------------
// 6. 다른 모듈에서 재사용하는 진입점
// ---------------------------------------------------------------------------
// lib/representatives.js가 표지 파싱을 위해 원문 entries 자체를 필요로 한다.
// getDocumentText는 파싱 결과만 돌려주므로 그 앞단(다운로드+unzip)을 따로 노출한다.
// 원문 zip은 24시간 보관소를 거친다(설계 원칙 1번 참고) — 표지 파싱도 보관본을 재사용한다.
export async function downloadDocumentEntries(rcept_no) {
  if (!rcept_no) throw new Error("rcept_no는 필수입니다.");
  const { buf } = await getZipWithCache(rcept_no, () => downloadZip(rcept_no));
  return unzipEntries(buf);
}
