// 오류 없이 틀리게 보이던 표시(2026-12-27 점검) 재발 방지. 시험 자료(fixtures/real_responses.json)는 OpenDART 실제 응답에서 뽑은 것이다 —
// 연간 응답이 thstrm_add_amount를 '빈 값'으로 싣는다는 사실을, 필드를 지워 만든 가짜 자료로는 잡지 못했다.
import { readFileSync } from "node:fs";
import { toFinancialMarkdown, formatDartResult, formatDocumentResult } from "../lib/format.js";
import { selectHoldings, OP, getFinancialStatement, getEquityDisclosure } from "../lib/dart_client.js";
import { processEntries, getDocumentText } from "../lib/document_client.js";
const fx = JSON.parse(readFileSync(new URL("./fixtures/real_responses.json", import.meta.url), "utf-8"));
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? "  OK  " : "  NG  ") + m); };

const an = toFinancialMarkdown(fx.annual);
ok(!/3개월|누적/.test(an), "연간 손익에 '3개월'·'누적'이 없음");
ok(/\| 포괄손익계산서 \| 영업이익\(손실\) \| -21120940401 \| -26158834950 \| -9331191935 \|/.test(an), "연간 손익 3개년(전전기 포함)");
ok(/구성요소/.test(an) && /기초자본 \| 자본금 \| 12780729800/.test(an) && /기초자본 \| 이익잉여금 \| -35015491820/.test(an), "자본변동표 구성요소");
const q = toFinancialMarkdown(fx.q3);
ok(/영업이익\(손실\) \| -11950778166 \| -3402801164 \| -14452764783 \| -5705194226 \|/.test(q), "분기 전체 재무제표의 전년 동기 3개월");
ok(/\| 재무제표명 \| 계정명 \| 당기 누적 \| 전년 동기 누적 \|/.test(q), "분기 현금흐름표는 누적으로 표시");

const two = [["001", "가나전자"], ["002", "다라상사"], ["003", "마바건설"]].flatMap(([c, n], i) => fx.annual.slice(0, 5).map((r) => ({ ...r, corp_name: n, corp_code: c, fs_nm: "연결재무제표", rcept_no: "R" + i })));
const m = toFinancialMarkdown(two);
ok(/## 가나전자\(001\)/.test(m) && /### 다라상사 · 연결재무제표/.test(m) && /접수번호=R2/.test(m), "여러 회사 — 회사 이름·회사별 접수번호");
const cut = toFinancialMarkdown(two, { maxRows: 7 });
ok(/2개 회사는 표시하지 못했습니다: 다라상사\(002\), 마바건설\(003\)/.test(cut), "넘치면 못 보인 회사 이름을 알림");

const h = selectHoldings(fx.holdings, { limit: 2 });
ok(h.list[0].rcept_dt === "2026-12-15" && /최신순 2건 표시/.test(h.note) && /이전 보고는 빠져/.test(h.note), "소유보고 최신순·빠진 것 안내");
ok(selectHoldings(fx.holdings, { end_de: "20250331" }).list.every((r) => r.rcept_dt <= "2025-03-31") && selectHoldings(fx.holdings, { reporter: fx.holdings[0].repror.slice(0, 2) }).list.length >= 1, "기간·보고자로 좁히기");

const emp = formatDartResult({ label: "직원 현황", list: [{ fo_bbm: "IT", sexdstn: "남", rgllbr_co: "25", sm: "35" }], [OP]: "empSttus" });
ok(/\| 사업부문 \| 성별 \| 정규직 수 \| 합계 \|/.test(emp), "직원 현황 열 이름");
ok(/교환가액/.test(formatDartResult({ list: [{ ex_prc: "1" }], [OP]: "exbdIsDecsn" })) && /행사가액/.test(formatDartResult({ list: [{ ex_prc: "1" }], [OP]: "bdwtIsDecsn" })), "같은 코드라도 표마다 다른 이름");
const grp = formatDartResult({ label: "지분증권", group: [{ title: "일반사항", list: [{ sbd: "2026년 1월 2일" }] }, { title: "자금의사용목적", list: [{ se: "운영자금", amt: "10" }] }], [OP]: "estkRs" });
ok(/### 일반사항/.test(grp) && /청약기일/.test(grp) && /### 자금의사용목적/.test(grp) && /\| 구분 \| 금액 \|/.test(grp), "증권신고서 그룹별 표");

const out = formatDocumentResult({ rcept_no: "1", ...processEntries([{ name: "a.xml", xml: '<TITLE ATOC="Y" ENG="1. Company overview">1. 회사의 개요</TITLE><P>x</P><TITLE ATOC="N">[지분증권의 발행 등과 관련된 사항]</TITLE>', encoding: "utf-8" }]) });
ok(/목차: 1\. 회사의 개요 \/ \[지분증권의 발행 등과 관련된 사항\]/.test(out), "목차를 한글 제목으로");

process.env.DART_API_KEY = "x";
const real = globalThis.fetch;
globalThis.fetch = async (u) => String(u).includes("document.xml")
  ? new Response('<?xml version="1.0"?><result><status>013</status><message>접수번호 오류</message></result>'.padEnd(150, " "))
  : new Response(JSON.stringify(String(u).includes("elestock") ? { status: "000", list: fx.holdings } : { status: "000", list: fx.annual.slice(0, 2).map((r) => ({ ...r, corp_code: "00126380" })) }));
const multi = await getFinancialStatement({ infoType: "multi_account", corp_code: "00126380,00392691", bsns_year: "2025", reprt_code: "11011" });
ok(multi.list[0].corp_name === "삼성전자" && /1개는 이 보고서의 자료가 없어/.test(multi.warning) && /포니링크\(00392691\)/.test(multi.warning), "자료 없는 회사를 알림");
ok((await getEquityDisclosure({ infoType: "exec_holding", corp_code: "1" })).list[0].rcept_dt === "2026-12-15", "소유보고 조회 전체 흐름");
const err = await getDocumentText({ rcept_no: "20260318999999" }).catch((e) => e.message);
ok(/해당하는 공시가 없습니다/.test(err) && !/한 번 더/.test(err), "틀린 접수번호는 다시 부르라고 하지 않음");
globalThis.fetch = real;
console.log(bad ? `FAIL ${bad}` : "display.test PASS"); process.exit(bad ? 1 : 0);
