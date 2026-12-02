// extract에 keyword·keywords가 없거나 빈 문자열이면 본문 처음부터 charsAfter만큼 준다(2026-12-02)
import assert from "node:assert/strict";
import { processEntries } from "../lib/document_client.js";
import { formatDocumentResult } from "../lib/format.js";
const mk = (name, body) => ({ name, xml: `<DOCUMENT><BODY>${body}</BODY></DOCUMENT>`, encoding: "utf-8" });
const short = [mk("20261127900339.xml", "<P>채무보증 결정</P><P>1. 채무자 ○○개발 2. 채무금액 100억원 3. 보증기간</P>")];
for (const args of [{}, { keyword: "" }, { keyword: "   " }, { keywords: [] }, { keywords: [""] }]) {
  const r = processEntries(short, { mode: "extract", charsAfter: 4000, ...args });
  assert.equal(r.fromStart, true); assert.ok(r.text.startsWith("채무보증 결정")); assert.equal(r.returnedChars, r.totalChars);
  assert.ok(formatDocumentResult({ rcept_no: "20261127900339", ...r }).includes("본문 전체"));
}
const r2 = processEntries(short, { mode: "extract", charsAfter: 5 });
assert.equal(r2.text.length <= 5, true); assert.ok(formatDocumentResult({ rcept_no: "x", ...r2 }).includes("남은"));
// keyword가 있으면 기존 동작 그대로
const r3 = processEntries(short, { mode: "extract", keyword: "채무금액" });
assert.equal(r3.fromStart, undefined); assert.equal(r3.occurrenceCount, 1);
// <style> CSS는 본문에서 뺀다
const styled = [mk("20261127900339.xml", "<STYLE type=\"text/css\">.xforms td { padding:0px; }</STYLE><P>소송 등의 판결</P>")];
const r4 = processEntries(styled, { mode: "extract" });
assert.ok(r4.text.startsWith("소송 등의 판결")); assert.ok(!r4.text.includes("xforms"));
console.log("extract_from_start.test PASS");
