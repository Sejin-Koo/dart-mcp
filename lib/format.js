// dart-mcp / lib/format.js
// 응답을 사람이 읽기 좋은 마크다운으로 가공하는 유틸리티. 원본 DART 필드명은 영문 축약어라
// 자주 나오는 필드는 한글 라벨로 매핑하고, 매핑이 없는 필드는 원본 필드명을 그대로 쓴다.

import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import path from "path";
import { OP } from "./dart_client.js";

// 표(오퍼레이션)별 공식 항목 이름 — scripts/refresh-field-labels.mjs가 OpenDART 개발가이드에서 만든다.
// 같은 코드가 표마다 다른 뜻이라 이쪽을 먼저 쓰고, 없을 때만 아래 공용 이름표를 쓴다.
let opLabels = null;
function labelsOf(op) {
  if (!op) return null;
  if (!opLabels) {
    try { opLabels = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data", "field_labels.json"), "utf-8")); }
    catch { opLabels = {}; }
  }
  return opLabels[op] || null;
}

export const FIELD_LABELS = {
  corp_code: "고유번호",
  corp_name: "회사명",
  corp_name_eng: "영문회사명",
  stock_code: "종목코드",
  corp_cls: "법인구분",
  ceo_nm: "대표이사",
  jurir_no: "법인등록번호",
  bizr_no: "사업자등록번호",
  adres: "주소",
  hm_url: "홈페이지",
  ir_url: "IR 홈페이지",
  phn_no: "전화번호",
  fax_no: "팩스번호",
  induty_code: "업종코드",
  est_dt: "설립일",
  acc_mt: "결산월",
  rcept_no: "접수번호",
  rcept_dt: "접수일자",
  flr_nm: "제출인",
  report_nm: "보고서명",
  bsns_year: "사업연도",
  reprt_code: "보고서코드",
  stlm_dt: "결산기준일",
  nm: "성명",
  relate: "관계",
  stock_knd: "주식종류",
  bsis_posesn_stock_co: "기초소유주식수",
  bsis_posesn_stock_qota_rt: "기초지분율(%)",
  trmend_posesn_stock_co: "기말소유주식수",
  trmend_posesn_stock_qota_rt: "기말지분율(%)",
  rm: "비고",
  account_nm: "계정명",
  fs_div: "개별/연결구분",
  fs_nm: "개별/연결명",
  sj_div: "재무제표구분",
  sj_nm: "재무제표명",
  thstrm_nm: "당기명",
  thstrm_dt: "당기일자",
  thstrm_amount: "당기금액",
  frmtrm_nm: "전기명",
  frmtrm_dt: "전기일자",
  frmtrm_amount: "전기금액",
  bfefrmtrm_nm: "전전기명",
  bfefrmtrm_dt: "전전기일자",
  bfefrmtrm_amount: "전전기금액",
  ord: "정렬순서",
  modify_date: "최종변경일",
  currency: "통화단위",
  se: "구분",
  exctv_nm: "임원명",
  ofcps: "직위",
  chrg_job: "담당업무",
  main_career: "주요경력",
  mxmm_shrholdr_relate: "최대주주와의관계",
  hffc_pd: "재직기간",
  tenure_end_dt: "임기만료일",
  tenure_end_on: "임기만료일",   // 임원현황은 _dt가 아니라 _on을 쓴다
  rgist_exctv_at: "등기임원여부",
  fte_at: "상근여부",
  fo_bbm: "사업부문",
  sexdstn: "성별",
  birth_ym: "출생년월",
  emp_co: "직원수",
  avrg_cnwk_sdytrn: "평균근속연수",
  fyer_salary_totamt: "연간급여총액",
  jan_salary_am: "1인평균급여액",
  agnst_dl: "당기순이익",
  district: "부서",
  isu_cmpny: "발행회사",
  isu_de: "발행일자",
  isu_amount: "발행금액",
  remndr_exprtn1: "잔여만기",
  mtd: "만기일",
  caveats: "유의사항",
};

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isObjectArray = (v) => Array.isArray(v) && v.length > 0 && v.every(isPlainObject);

// ★ String(v)로 끝내지 말 것 — 중첩 객체·객체 배열이 전부 "[object Object]"로 찍힌다.
//    평면 응답만 오던 시절의 코드인데, 도구가 상세·출처처럼 중첩 필드를 돌려주기
//    시작하면서 정작 그 필드를 추가한 이유(재직기간·임기만료일·접수번호)가 통째로
//    가려졌다(2026-09-30 dart_get_representatives 라이브 검증에서 발견).
function fmtVal(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (Array.isArray(v)) return v.map(fmtVal).filter(Boolean).join(" · ");
  if (isPlainObject(v)) return inlineKV(v);
  return String(v);
}

function inlineKV(obj) {
  return Object.keys(obj)
    .map((k) => [labelOf(k), fmtVal(obj[k])])
    .filter(([, val]) => val !== "")
    .map(([lab, val]) => `${lab}: ${val}`)
    .join(" · ");
}

function labelOf(key, labels) {
  return (labels && labels[key]) || FIELD_LABELS[key] || key;
}

// 표 셀에는 줄바꿈을 넣을 수 없고, 값에 든 `|`는 열 구분자로 오인된다.
function cell(s) {
  return String(s).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

// 이 길이를 넘는 중첩 객체는 셀에 밀어넣지 않고 표 밖으로 뺀다.
const KV_INLINE_LIMIT = 100;
// 배열은 개수가 아니라 **항목 길이**로 가른다. 개수로 가르면 caveats 항목이 하나
// 늘거나 줄 때마다 셀에 뭉개지는지 목록으로 떨어지는지가 바뀐다.
const KV_ITEM_INLINE_LIMIT = 40;

// 단일 객체(예: 기업개황) → "항목 | 내용" 2열 표.
// 중첩 값(객체 배열·긴 객체·긴 배열)은 셀 안에서 읽을 수 없으므로 표 아래에
// 이름표를 달아 하위 표/목록으로 따로 붙인다.
export function toMarkdownKV(obj) {
  const keys = Object.keys(obj);
  if (keys.length === 0) return "(빈 응답)";

  const rows = [];
  const blocks = [];
  for (const k of keys) {
    const v = obj[k];
    const flat = fmtVal(v);
    if (isObjectArray(v)) {
      blocks.push(`**${labelOf(k)}**\n\n${toMarkdownTable(v)}`);
    } else if (
      Array.isArray(v) &&
      v.length > 1 &&
      v.some((x) => fmtVal(x).length > KV_ITEM_INLINE_LIMIT)
    ) {
      blocks.push(`**${labelOf(k)}**\n\n${v.map((x) => `- ${fmtVal(x)}`).join("\n")}`);
    } else if (isPlainObject(v) && flat.length > KV_INLINE_LIMIT) {
      blocks.push(`**${labelOf(k)}**\n\n${toMarkdownKV(v)}`);
    } else {
      rows.push(`| ${labelOf(k)} | ${cell(flat)} |`);
    }
  }

  const out = [];
  if (rows.length) out.push(["| 항목 | 내용 |", "| --- | --- |", ...rows].join("\n"));
  out.push(...blocks);
  return out.length ? out.join("\n\n") : "(빈 응답)";
}

// 배열(리스트) 응답 → 표. 컬럼은 전체 행의 key 합집합(첫 행 순서 우선)에서 구성.
// 토큰 다이어트:
//  - 모든 행에서 값이 동일한 컬럼(접수번호·사업연도·고유번호 등 메타)은 표에서 빼서
//    표 위에 "공통" 한 줄로 요약 (행 3개 이상일 때).
//  - 전 행이 빈 값인 컬럼은 제거.
export function toMarkdownTable(rows, { maxRows = 500, compact = true, labels = null } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return "(조회된 데이터가 없습니다)";
  const colSet = [];
  const seen = new Set();
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!seen.has(k)) {
        seen.add(k);
        colSet.push(k);
      }
    }
  }

  let commonLine = null;
  let cols = colSet;
  if (compact) {
    // 빈 컬럼 제거
    cols = cols.filter((c) => rows.some((r) => fmtVal(r[c]) !== "" && fmtVal(r[c]) !== "-"));
    if (rows.length >= 3) {
      const uniform = [];
      const varying = [];
      for (const c of cols) {
        const first = fmtVal(rows[0][c]);
        if (rows.every((r) => fmtVal(r[c]) === first)) uniform.push(c);
        else varying.push(c);
      }
      // 전부 동일한 표(1컬럼짜리 등)가 되지 않도록 varying이 있을 때만 분리
      if (uniform.length > 0 && varying.length > 0) {
        commonLine = `공통: ${uniform.map((c) => `${labelOf(c, labels)}=${fmtVal(rows[0][c])}`).join(", ")}`;
        cols = varying;
      }
    }
  }

  const shown = rows.slice(0, maxRows);
  const header = `| ${cols.map((c) => cell(labelOf(c, labels))).join(" | ")} |`;
  const sep = `| ${cols.map(() => "---").join(" | ")} |`;
  const body = shown.map((row) => `| ${cols.map((c) => cell(fmtVal(row[c]))).join(" | ")} |`);
  const lines = [];
  if (commonLine) lines.push(commonLine, "");
  lines.push(header, sep, ...body);
  if (rows.length > maxRows) {
    lines.push("", `⚠️ 총 ${rows.length}건 중 앞 ${maxRows}건만 표시했습니다. 나머지 ${rows.length - maxRows}건은 include_raw=true로 받은 원본에서 확인하세요.`);
  }
  return lines.join("\n");
}

// 재무제표(주요계정/전체 재무제표) 전용 포맷. 회사 × 연결/개별로 나누고, 행의 성격에 따라 열 이름을 다르게 단다.
//   연간(11011)        : 당기·전기·전전기 금액
//   분기·반기 재무상태표 : 당기말·전기말 잔액
//   분기·반기 손익      : thstrm_amount = 최근 3개월, thstrm_add_amount = 누적(1월~기말). 전년 동기 3개월은 주요계정이
//                       frmtrm_amount, 전체 재무제표가 frmtrm_q_amount로 준다
//   분기·반기 현금흐름표·자본변동표 : 누적 금액(전년 동기 누적은 frmtrm_q_amount)
// ★ '누적 열이 있느냐'를 필드 존재로 판정하지 말 것 — 연간 전체 재무제표도 손익 행에 thstrm_add_amount: "" (빈 값)를 실어
//   보낸다. 존재만 보다가 연간 손익이 '당기 3개월'로 표시되고 전전기가 빠졌다(2026-11-12~12-27).
const filled = (r, k) => fmtVal(r[k]) !== "";
function rowKind(r) {
  const sj = String(r.sj_div || "");
  const annual = String(r.reprt_code || "") === "11011";
  if (!annual && (filled(r, "thstrm_add_amount") || filled(r, "frmtrm_add_amount") || (/IS$/.test(sj) && filled(r, "frmtrm_q_amount")))) return "flow";
  if (!annual && /^(CF|SCE)$/.test(sj) && (r.reprt_code || filled(r, "frmtrm_q_amount"))) return sj === "SCE" ? "cumSce" : "cum";
  return sj === "SCE" ? "sce" : "base";
}

// 자본변동표의 구성요소(account_detail) — "자본 [구성요소]|지배기업… [구성요소]|자본금 [구성요소]" → "자본금".
// 이 열이 없으면 '기초자본'이 여덟 줄 이어져 어느 줄이 자본금·이익잉여금인지 알 수 없다.
function componentNames(rows) {
  const clean = (x) => x.replace(/\s*\[[^\]]*\]\s*$/, "").trim();
  const map = new Map(), used = new Map();
  for (const d of new Set(rows.map((r) => fmtVal(r.account_detail)))) {
    const seg = d.split("|").map((x) => x.trim()).filter(Boolean);
    let name = !seg.length || d === "-" ? "" : /재무제표\s*\[member\]$/i.test(d) ? "전체" : clean(seg[seg.length - 1]);
    if (name && used.has(name) && seg.length > 1) name = `${clean(seg[seg.length - 2])} > ${name}`;
    used.set(name, true);
    map.set(d, name);
  }
  return (r) => map.get(fmtVal(r.account_detail)) || "";
}

const A = (k) => (r) => fmtVal(r[k]);
const qPrev = (r) => (filled(r, "frmtrm_q_amount") ? fmtVal(r.frmtrm_q_amount) : fmtVal(r.frmtrm_amount));
const HEAD = [["재무제표명", A("sj_nm")], ["계정명", A("account_nm")]];
const YEAR3 = [["당기금액", A("thstrm_amount")], ["전기금액", A("frmtrm_amount")], ["전전기금액", A("bfefrmtrm_amount")]];
const CUM = [["당기 누적", A("thstrm_amount")], ["전년 동기 누적", qPrev]];

function finTable(kind, rows) {
  const comp = [["구성요소", /[sS]ce$/.test(kind) ? componentNames(rows) : () => ""]];
  const cols = {
    base: [...HEAD, ...YEAR3],
    sce: [...HEAD, ...comp, ...YEAR3],
    flow: [...HEAD, ["당기 누적", A("thstrm_add_amount")], ["당기 3개월", A("thstrm_amount")], ["전년 동기 누적", A("frmtrm_add_amount")], ["전년 동기 3개월", qPrev]],
    cum: [...HEAD, ...CUM],
    cumSce: [...HEAD, ...comp, ...CUM],
  }[kind];
  const cells = rows.map((r) => cols.map((c) => cell(c[1](r))));
  const keep = cols.map((_, i) => i < 2 || cells.some((x) => x[i] !== ""));
  const line = (x) => `| ${x.filter((_, i) => keep[i]).join(" | ")} |`;
  return [line(cols.map((c) => c[0])), line(cols.map(() => "---")), ...cells.map(line)].join("\n");
}

function periodLine(rows) {
  const f = rows[0], flow = rows.find((r) => rowKind(r) === "flow");
  const one = [["당기", "thstrm_nm"], ["전기", "frmtrm_nm"], ["전전기", "bfefrmtrm_nm"], ["통화", "currency"], ["접수번호", "rcept_no"]]
    .filter(([, k]) => filled(f, k)).map(([n, k]) => `${n}=${fmtVal(f[k])}`).join(", ");
  if (!flow) return one;
  const span = (n, nm, dt) => (nm ? `${n}=${nm}${dt ? `(${dt})` : ""}` : "");
  const two = [span("손익 당기", fmtVal(flow.thstrm_nm), fmtVal(flow.thstrm_dt)), span("전년 동기", fmtVal(flow.frmtrm_q_nm) || fmtVal(flow.frmtrm_nm), fmtVal(flow.frmtrm_dt))].filter(Boolean).join(", ");
  return [one, two].filter(Boolean).join("\n\n");
}

export function toFinancialMarkdown(rows, { maxRows = 1500 } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) return "(조회된 데이터가 없습니다)";
  if (!rows[0] || !("account_nm" in rows[0])) return toMarkdownTable(rows);

  const corpKey = (r) => r.corp_code || r.stock_code || "";
  const corps = new Map(); // 회사 → 연결/개별 → 행
  for (const r of rows) {
    const c = corpKey(r), g = r.fs_nm || r.fs_div || "";
    if (!corps.has(c)) corps.set(c, new Map());
    const m = corps.get(c);
    if (!m.has(g)) m.set(g, []);
    m.get(g).push(r);
  }
  const multi = corps.size > 1;
  const nameOf = (c, m) => { const r = [...m.values()][0][0]; return r.corp_name ? `${fmtVal(r.corp_name)}(${c})` : c; };

  const parts = [];
  if (!multi) parts.push(periodLine(rows));
  if (rows.some((r) => ["flow", "cum", "cumSce"].includes(rowKind(r))))
    parts.push("⚠️ 분기·반기보고서 손익 항목: '3개월' 열은 해당 분기(최근 3개월)만의 금액이고, 반기·3분기 실적(1월~기말 누적)은 '누적' 열입니다. 3개월 열을 누적 실적으로 쓰지 마세요. 현금흐름표·자본변동표는 누적, 재무상태표는 기말 잔액(당기말·전기말)입니다.");
  let total = 0;
  const omitted = [];
  for (const [c, m] of corps) {
    const size = [...m.values()].reduce((n, x) => n + x.length, 0);
    // 여러 회사면 한 회사를 중간에서 자르지 않는다 — 넘치는 회사는 통째로 빼고 이름을 알린다
    if (multi && total > 0 && total + size > maxRows) { omitted.push(nameOf(c, m)); continue; }
    if (multi) parts.push(`## ${nameOf(c, m)}`, periodLine([...m.values()].flat()));
    for (const [g, grows] of m) {
      if (g) parts.push(`### ${multi ? `${fmtVal(grows[0].corp_name) || c} · ` : ""}${g}`);
      const shown = grows.slice(0, Math.max(0, maxRows - total));
      total += shown.length;
      for (const kind of ["base", "flow", "cum", "sce", "cumSce"]) {
        const part = shown.filter((r) => rowKind(r) === kind);
        if (part.length) parts.push(finTable(kind, part));
      }
      if (shown.length < grows.length) parts.push(`⚠️ ${g || "전체"} ${grows.length}행 중 앞 ${shown.length}행만 표시했습니다. 나머지는 include_raw=true로 받은 원본에서 확인하세요.`);
    }
  }
  if (omitted.length) parts.push(`⚠️ 표가 길어 ${omitted.length}개 회사는 표시하지 못했습니다: ${omitted.join(", ")}. 이 회사들만 corp_code에 넣어 다시 조회하세요.`);
  return parts.filter(Boolean).join("\n\n");
}

// dart_get_document_text 전용 포맷. 이 도구의 응답은 중첩 객체/배열이라 위의
// toMarkdownKV/toMarkdownTable(평면 DART API 응답 전용)로는 [object Object]가 찍힌다.
const CACHE_LABEL = {
  hit: "서버 보관본 사용",
  miss: "새로 받아 24시간 보관",
  error: "새로 받음(보관 실패)",
  off: "새로 받음(보관 안 함)",
};

function formatCacheLine(cache) {
  if (!cache) return null;
  const bits = [CACHE_LABEL[cache.status] || cache.status];
  if (cache.uploadedAt) {
    // 사람이 읽는 시각은 KST로 표시한다.
    const kst = new Date(new Date(cache.uploadedAt).getTime() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
    bits.push(`보관 시각 ${kst} KST`);
  }
  if (cache.elapsedMs != null) bits.push(`${(cache.elapsedMs / 1000).toFixed(1)}초`);
  if (cache.reason) bits.push(cache.reason);
  return `원문: ${bits.join(" · ")}`;
}

// 분기·반기보고서가 작성기준에 따라 비워 둔 항목 안내 — 값이 없다는 뜻으로 읽지 않게 한다(2026-12-29)
const omittedWhere = (kind) => (kind === "반기" ? "직전 사업보고서" : "가장 최근 반기보고서와 직전 사업보고서");
function omittedLine(om, tail) {
  const max = 25, s = om.sections;
  return `ℹ️ 이 ${om.kind}보고서가 작성기준에 따라 비워 둔 항목 ${s.length}개: ${s.slice(0, max).join(" / ")}${s.length > max ? ` 외 ${s.length - max}개` : ""}. ${tail} ${omittedWhere(om.kind)}에서 읽으세요(접수번호는 dart_search_disclosure pblntf_ty=A).`;
}

export function formatDocumentResult(result) {
  const parts = [`접수번호: ${result.rcept_no}`];
  const cacheLine = formatCacheLine(result.cache);
  if (cacheLine) parts.push(cacheLine);

  if (Array.isArray(result.files)) {
    parts.push(`파일 ${result.fileCount}개`);
    for (const f of result.files) {
      parts.push(`### [${f.fileIndex}] ${f.file} (${f.sizeChars.toLocaleString()}자${f.encoding ? `, ${f.encoding}` : ""})${f.main ? " — 본문(fileIndex를 안 주면 이 파일을 읽음)" : ""}`);
      if (f.summary) {
        parts.push(toMarkdownKV(f.summary));
      }
      if (f.titleAnchors) {
        parts.push(
          "목차: " + f.titleAnchors.map((t) => t.title || t.eng || "(제목 글 없음)").join(" / ")
        );
      }
      if (f.note) parts.push(`⚠️ ${f.note}`);
    }
    if (result.omitted) parts.push(omittedLine(result.omitted, "값이 없다는 뜻이 아니므로 이 항목은"));
    return parts.join("\n\n");
  }

  if (result.counts) {
    parts.push(`파일: [${result.fileIndex}] ${result.file}${result.autoMain ? " (본문 자동 선택)" : ""}`);
    const lines = ["| 키워드 | 등장횟수 |", "| --- | --- |"];
    for (const [k, v] of Object.entries(result.counts)) lines.push(`| ${k} | ${v} |`);
    parts.push(lines.join("\n"));
    if (result.omitted) parts.push(omittedLine(result.omitted, "0건을 '없음'의 근거로 쓰지 말고, 이 항목에 들 내용이면"));
    if (result.elsewhere) {
      parts.push("⚠️ 이 파일에서 0건인 키워드가 다른 파일에 있습니다 — " + Object.entries(result.elsewhere).map(([k, w]) => `"${k}": ${w.map((x) => `fileIndex ${x.fileIndex}에 ${x.count}건`).join(", ")}`).join(" / ") + ". 부존재 판정 전에 그 fileIndex로 다시 세거나 추출하세요.");
    }
    return parts.join("\n\n");
  }

  // extract 모드 — 키워드 없이 처음부터
  if (result.fromStart) {
    parts.push(`파일: [${result.fileIndex}] ${result.file}${result.autoMain ? " (본문 자동 선택)" : ""}`);
    const rest = result.totalChars - result.returnedChars;
    parts.push(rest > 0
      ? `본문 처음부터 ${result.returnedChars.toLocaleString()}자 / 전체 ${result.totalChars.toLocaleString()}자 — 남은 ${rest.toLocaleString()}자는 charsAfter를 늘리거나(최대 20,000) 이어지는 낱말을 keyword로 extract하세요.`
      : `본문 전체 ${result.totalChars.toLocaleString()}자(처음부터 끝까지).`);
    parts.push(result.text);
    return parts.join("\n\n");
  }

  // extract 모드 — keywords 여러 개
  if (result.multi && Array.isArray(result.results)) {
    parts.push(`파일: [${result.fileIndex}] ${result.file}${result.autoMain ? " (본문 자동 선택)" : ""}`, `키워드 ${result.results.length}개: ${result.results.map((r) => `"${r.keyword}" ${r.occurrenceCount}건`).join(", ")}`);
    for (const r of result.results) parts.push(formatExtractOne(r, "### "));
    return parts.join("\n\n");
  }

  // extract 모드
  parts.push(`파일: [${result.fileIndex}] ${result.file}${result.autoMain ? " (본문 자동 선택)" : ""}`, formatExtractOne(result, ""));
  return parts.join("\n\n");
}

function formatExtractOne(result, head) {
  const parts = [`${head}키워드: "${result.keyword}" (${result.occurrenceCount}건 발견)`];
  if (result.note) parts.push(`⚠️ ${result.note}`);
  const previewTable = (title) => {
    const lines = [title, "| 위치 | 미리보기 |", "| --- | --- |"].filter(Boolean);
    for (const p of result.preview) lines.push(`| ${p.occurrenceIndex} | ...${p.preview}... |`);
    return lines.join("\n");
  };
  if (result.omittedIn) parts.push(`⚠️ 이 항목은 이 ${result.omittedIn}보고서가 작성기준에 따라 비워 둔 항목입니다(값이 없다는 뜻이 아님). ${omittedWhere(result.omittedIn)}에서 읽고 기준일을 적으세요 — 접수번호는 dart_search_disclosure(pblntf_ty=A)로 찾습니다.`);
  if (result.text) {
    parts.push(`위치 ${result.occurrenceIndex}:\n\n${result.text}`);
    if (Array.isArray(result.preview) && result.preview.length) parts.push(previewTable("다른 위치:"));
  } else if (Array.isArray(result.preview)) {
    parts.push(previewTable(""));
  }
  return parts.join("\n\n");
}

// 도구 함수의 결과 객체를 사람이 읽기 좋은 마크다운 문자열로 변환.
// reportItem/infoType/label이 있으면 제목으로 사용.
export function formatDartResult(result) {
  const title = result.label
    ? `## ${result.label}`
    : null;

  if (result.error) {
    return [title, `❌ 오류 (status ${result.status}): ${result.message}` + (String(result.status) === "800" ? " — OpenDART 시스템 점검 중입니다. 다시 불러도 풀리지 않으니 점검이 끝난 뒤 다시 조회하고, 답변에는 '원문 미확인(OpenDART 점검 중)'으로 적으세요." : "")]
      .filter(Boolean)
      .join("\n\n");
  }
  if (result.status === "013") {
    return [title, "조회된 데이터가 없습니다."].filter(Boolean).join("\n\n");
  }

  const parts = [];
  if (title) parts.push(title);
  if (result.warning) parts.push(`⚠️ ${result.warning}`);
  if (result.note) parts.push(result.note);
  const labels = labelsOf(result[OP]);

  // 증권신고서는 list가 아니라 group: [{title, list}]로 온다 — 그룹마다 표로 나눈다(한 칸에 뭉쳐 나오던 것, 2026-12-27)
  if (Array.isArray(result.group)) {
    for (const g of result.group) parts.push(`### ${g.title || "(제목 없음)"}`, toMarkdownTable(Array.isArray(g.list) ? g.list : [], { labels }));
    return parts.join("\n\n");
  }

  if (Array.isArray(result.items)) {
    // dart_search_corp_code 전용 응답 형태
    parts.push(`검색결과 ${result.totalCount}건`);
    parts.push(toMarkdownTable(result.items));
    return parts.join("\n\n");
  }

  if (Array.isArray(result.list)) {
    if (typeof result.total_count === "number") {
      parts.push(`총 ${result.total_count}건 (페이지 ${result.page_no ?? 1}/${result.total_page ?? 1})`);
    }
    // 재무제표류(list 행에 account_nm 존재)는 전용 컴팩트 포맷 사용
    if (result.list[0] && "account_nm" in result.list[0] && "thstrm_amount" in result.list[0]) {
      parts.push(toFinancialMarkdown(result.list));
    } else {
      parts.push(toMarkdownTable(result.list, { labels }));
    }
    return parts.join("\n\n");
  }

  // 단일 객체 응답 (기업개황 등) — status/message/reportItem/label/infoType 등 메타 필드는 제외
  const { status, message, reportItem, infoType, label, ...rest } = result;
  parts.push(toMarkdownKV(rest));
  return parts.join("\n\n");
}
