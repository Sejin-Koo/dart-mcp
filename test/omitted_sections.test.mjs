// 분기·반기보고서가 비워 둔 항목을 '없음'으로 읽지 않게 알린다(2026-12-29)
import assert from "node:assert/strict";
import { processEntries } from "../lib/document_client.js";
import { formatDocumentResult } from "../lib/format.js";
const mk = (name, body) => [{ name, xml: `<DOCUMENT><BODY>${body}</BODY></DOCUMENT>`, encoding: "utf-8" }];
const run = (e, a) => formatDocumentResult({ rcept_no: "x", ...processEntries(e, a) });
const P = (...x) => x.map((l) => `<P>${l}</P>\n`).join("");
// 실제 문구 두 가지(금호건설·CJ대한통운 2026년 3분기보고서)
const A = mk("20261112000211.xml", P("2. 우발부채 등에 관한 사항", "소송 3건", "3. 제재 등과 관련된 사항", "본 항목은 기업공시서식 작성기준에 따라 분기보고서에 기재하지 않습니다.", "1. 연결대상 종속회사 현황(상세)", "본 항목은 기업공시서식 작성기준에 따라 분기보고서에 기재하지 않습니다.", "4. 수주현황(상세)", "평택 공사"));
const B = mk("20261113001369.xml", P("3. 제재 등과 관련된 사항", "기업공시서식 작성기준에 따라 분기보고서상 기재를 생략합니다.", "4. 작성기준일 이후 발생한 주요사항", "해당사항 없습니다."));
for (const e of [A, B]) {
  const r = run(e, { mode: "extract", keyword: "제재 등과 관련된 사항" });
  assert.ok(/비워 둔 항목입니다/.test(r) && /반기보고서와 직전 사업보고서/.test(r), r);
  assert.ok(/비워 둔 항목 [12]개: .*3\. 제재 등과 관련된 사항/.test(run(e, { mode: "outline" })));
}
assert.ok(/0건을 '없음'의 근거로 쓰지 말고/.test(run(A, { mode: "count", keywords: ["산업안전보건법"] })));
assert.ok(!/비워 둔/.test(run(A, { mode: "count", keywords: ["소송"] })), "0건이 없으면 붙이지 않음");
assert.ok(!/비워 둔/.test(run(A, { mode: "extract", keyword: "우발부채 등에 관한 사항", charsAfter: 30 })), "적힌 항목에는 붙이지 않음");
assert.ok(!/비워 둔/.test(run(A, { mode: "extract", keyword: "수주현황" })));
assert.ok(/제재/.test(run(A, { mode: "extract", keywords: ["제재 등과 관련된 사항", "수주현황"] })));
// 사업보고서는 해당 없음
const C = mk("20260318001135.xml", P("3. 제재 등과 관련된 사항", "벌금 2억원"));
for (const a of [{ mode: "outline" }, { mode: "count", keywords: ["없는말"] }, { mode: "extract", keyword: "제재" }]) assert.ok(!/비워 둔/.test(run(C, a)));
console.log("omitted_sections.test PASS");
