// 회사 찾기 — 거래소 종목명·기사 표기(영문)와 DART 등록명(한글 읽기)이 다른 회사(2026-12-28 결함 탐색: 'KT&G' 0건).
// 실제 corp_code.json(data/)으로 찾는다.
import { searchCorpCode } from "../lib/dart_client.js";
import { formatDartResult } from "../lib/format.js";
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log((c ? "  OK  " : "  NG  ") + m); };
const top = async (q) => (await searchCorpCode({ corp_name: q, limit: 5 })).items[0] || {};

ok((await top("KT&G")).corp_code === "00244455", "KT&G → 케이티앤지(00244455)");
ok((await top("kt&g")).corp_code === "00244455", "소문자 kt&g → 케이티앤지");
ok((await top("KT앤지")).corp_code === "00244455", "KT앤지 → 케이티앤지");
ok((await top("케이티앤지")).corp_code === "00244455", "케이티앤지 그대로");
ok((await top("S&T모티브")).corp_name === "SNT모티브", "S&T모티브 → SNT모티브(종전 동작 유지)");
ok((await top("삼성전자")).corp_name === "삼성전자", "삼성전자 그대로(한글 질의는 바뀌지 않음)");
ok((await top("LG전자")).corp_name === "LG전자", "LG전자 그대로");
ok((await top("엘지전자")).corp_name === "LG전자", "엘지전자 → LG전자(한글 읽기로 영문 등록명)");
ok((await top("NAVER")).corp_name === "NAVER", "NAVER 그대로");
const none = await searchCorpCode({ corp_name: "없는회사이름가나다라마바" });
ok(none.totalCount === 0 && /stock_code/.test(formatDartResult(none)), "0건이면 종목코드로 다시 찾으라는 안내");
const found = await searchCorpCode({ corp_name: "KT&G" });
ok(!found.note, "찾으면 0건 안내 없음");
console.log(bad ? `실패 ${bad}` : "모두 통과");
process.exit(bad ? 1 : 0);
