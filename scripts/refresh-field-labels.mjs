// OpenDART 공식 개발가이드(opendart.fss.or.kr/guide)에서 표(오퍼레이션)별 항목 이름을 받아 data/field_labels.json을 만든다.
// 왜: 같은 항목코드가 표마다 다른 뜻으로 쓰인다(예: ex_prc = 교환가액 / 행사가액). 이름표를 하나로 공유하다가 직원 현황의
//     fo_bbm(사업부문)이 '성별'로 표시됐다(2026-12-27 점검). 이름표가 없는 항목은 영문 코드 그대로 나와 읽는 쪽이 뜻을 짐작했다.
// 실행: node scripts/refresh-field-labels.mjs   (인증키 필요 없음. 새 표를 추가했을 때만 다시 돌리면 된다)
import { writeFileSync, readFileSync } from "node:fs";
import { PERIODIC_REPORT_ITEMS, FINANCIAL_STATEMENT_ITEMS, EQUITY_DISCLOSURE_ITEMS, MAJOR_REPORT_ITEMS, SECURITIES_REPORT_ITEMS } from "../lib/dart_client.js";

const ROOT = "https://opendart.fss.or.kr/guide";
const OUT = new URL("../data/field_labels.json", import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (h) => h.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

async function get(url) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.text(); }
    catch (e) { if (i >= 4) throw new Error(`${url}: ${e.message}`); await sleep(1500 * (i + 1)); }
  }
}

export function parseGuide(html) {
  const op = (html.match(/opendart\.fss\.or\.kr\/api\/(\w+)\.json/) || [])[1];
  if (!op) return null;
  let seg = html.slice(html.indexOf("응답 결과"));
  const end = seg.indexOf("OpenAPI 테스트");
  if (end > 0) seg = seg.slice(0, end);
  const labels = {};
  for (const [, tr] of seg.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const td = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => text(m[1])).filter(Boolean);
    if (td.length < 2 || !/^[a-z][a-z0-9_]*$/.test(td[0]) || /^(result|status|message|list|group|title)$/.test(td[0])) continue;
    if (!(td[0] in labels)) labels[td[0]] = td[1].replace("사 업부문", "사업부문").replace("급여 액", "급여액");
  }
  // 한 표 안에서 이름이 같은 항목(보통주·기타주의 '비율(%)' 등)은 어느 것인지 붙인다
  const count = {};
  for (const l of Object.values(labels)) count[l] = (count[l] || 0) + 1;
  for (const [k, l] of Object.entries(labels)) if (count[l] > 1) labels[k] = `${l} [${/ostk/.test(k) ? "보통주식" : /estk/.test(k) ? "기타주식" : k}]`;
  return { op, labels };
}

if (process.argv[1] && process.argv[1].endsWith("refresh-field-labels.mjs")) {
  const out = {};
  for (const grp of ["DS002", "DS003", "DS004", "DS005", "DS006"]) {
    const ids = [...new Set([...(await get(`${ROOT}/main.do?apiGrpCd=${grp}`)).matchAll(new RegExp(`apiGrpCd=${grp}&(?:amp;)?apiId=(\\w+)`, "g"))].map((m) => m[1]))];
    for (const id of ids) { const p = parseGuide(await get(`${ROOT}/detail.do?apiGrpCd=${grp}&apiId=${id}`)); if (p) out[p.op] = p.labels; await sleep(300); }
  }
  const ops = [PERIODIC_REPORT_ITEMS, FINANCIAL_STATEMENT_ITEMS, EQUITY_DISCLOSURE_ITEMS, MAJOR_REPORT_ITEMS, SECURITIES_REPORT_ITEMS].flatMap((o) => Object.values(o).map((x) => x.op));
  const missing = ops.filter((op) => !out[op]);
  if (missing.length) throw new Error(`가이드에서 못 찾은 표: ${missing.join(", ")} — 파일을 바꾸지 않았습니다`);
  const sorted = Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
  writeFileSync(OUT, JSON.stringify(sorted, null, 1) + "\n");
  console.log(`표 ${Object.keys(out).length}개, 서버가 쓰는 표 ${ops.length}개 모두 있음`);
}
