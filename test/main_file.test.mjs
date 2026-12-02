// 파일이 여럿인 공시에서 fileIndex를 생략하면 본문(접수번호.xml)을 고르는지
import assert from "node:assert/strict";
import { processEntries, pickMainIndex } from "../lib/document_client.js";
const mk = (name, body) => ({ name, xml: `<DOCUMENT><BODY>${body}</BODY></DOCUMENT>`, encoding: "utf-8" });
const entries = [
  mk("20260324000013_00761.xml", "<P>Independent Auditor's Report 감사의견</P>"),
  mk("20260324000013.xml", "<P>XI. 그 밖에 투자자 보호 제재 현황 제재 제재 중대재해</P>"),
  mk("20260324000013_00760.xml", "<P>별도 감사보고서</P>"),
];
assert.equal(pickMainIndex(entries), 1);
const c = processEntries(entries, { mode: "count", keywords: ["제재", "중대재해"] });
assert.equal(c.fileIndex, 1); assert.equal(c.autoMain, true); assert.ok(c.counts["제재"] >= 2);
const c0 = processEntries(entries, { mode: "count", keywords: ["제재"], fileIndex: 0 });
assert.equal(c0.fileIndex, 0); assert.equal(c0.counts["제재"], 0); assert.ok(c0.elsewhere);
const o = processEntries(entries, { mode: "outline" });
assert.equal(o.mainIndex, 1); assert.equal(o.files[1].main, true);
const single = [mk("20261113001569.xml", "<P>제재</P>")];
assert.equal(processEntries(single, { mode: "count", keywords: ["제재"] }).fileIndex, 0);
console.log("main_file.test PASS");
