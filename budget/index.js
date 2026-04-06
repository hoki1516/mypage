#!/usr/bin/env node

'use strict';

const readline = require('readline');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

// ─── ANSI 색상 ───────────────────────────────────────────────────────────────
const C = {
  reset:   '\x1b[0m',
  bold:    '\x1b[1m',
  dim:     '\x1b[2m',
  red:     '\x1b[31m',
  green:   '\x1b[32m',
  yellow:  '\x1b[33m',
  blue:    '\x1b[34m',
  magenta: '\x1b[35m',
  cyan:    '\x1b[36m',
  white:   '\x1b[37m',
};

const clr  = (style, t) => `${C[style]}${t}${C.reset}`;
const bold = (t) => `${C.bold}${t}${C.reset}`;
const dim  = (t) => `${C.dim}${t}${C.reset}`;

// ─── 저장소 ──────────────────────────────────────────────────────────────────
function filePath(y, m) {
  return path.join(DATA_DIR, `${y}-${String(m).padStart(2, '0')}.json`);
}

function loadMonth(y, m) {
  const fp = filePath(y, m);
  if (!fs.existsSync(fp)) return { year: y, month: m, entries: [] };
  try { return JSON.parse(fs.readFileSync(fp, 'utf-8')); }
  catch { return { year: y, month: m, entries: [] }; }
}

function saveMonth(data) {
  fs.writeFileSync(filePath(data.year, data.month), JSON.stringify(data, null, 2), 'utf-8');
}

function listMonths() {
  return fs.readdirSync(DATA_DIR)
    .filter(f => /^\d{4}-\d{2}\.json$/.test(f))
    .map(f => f.replace('.json', ''))
    .sort();
}

function newId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// ─── 분류 키워드 ──────────────────────────────────────────────────────────────
const INCOME_KW = [
  '월급', '급여', '상여금', '상여', '보너스', '용돈', '이자수입', '이자',
  '배당금', '배당', '알바비', '알바', '부업', '프리랜서', '환급', '환불',
  '입금', '수당', '임대수입', '판매수입', '기타수입', '월수입',
];
const INVEST_KW = [
  '주식', '펀드', 'etf', 'ETF', '코인', '비트코인', '이더리움', '리플',
  '저축', '적금', '예금', '청약', '투자', 'isa', 'ISA', 'irp', 'IRP',
  '채권', '해외주식', '국내주식',
];
const EXPENSE_CAT = {
  '식비':   ['식비','밥','점심','저녁','아침','식사','음식','치킨','피자','버거',
              '맥도날드','스타벅스','카페','커피','마트','편의점','배달','배민',
              '쿠팡이츠','요기요','한식','중식','일식','분식'],
  '교통':   ['교통','버스','지하철','택시','기름','주유','주차','KTX','기차',
              '항공','비행기','고속버스','렌트'],
  '주거':   ['월세','관리비','전기세','수도세','가스비','인터넷','난방'],
  '통신':   ['통신비','핸드폰','휴대폰','요금제','SKT','KT','LGU'],
  '의료':   ['병원','약국','의료','치과','한의원','건강','검진'],
  '문화':   ['영화','공연','게임','책','도서','문화','넷플릭스','유튜브',
              '왓챠','웨이브','티빙','구독'],
  '쇼핑':   ['쇼핑','옷','신발','가방','쿠팡','11번가','지마켓','옥션','무신사'],
  '교육':   ['학원','교육','강의','수강료','과외','학습'],
  '경조사': ['경조사','축의금','조의금','선물','용돈'],
  '금융':   ['보험','카드','대출','이자지출'],
};

function classifyType(text) {
  const lower = text.toLowerCase();
  if (INVEST_KW.some(k => lower.includes(k.toLowerCase()))) return 'investment';
  if (INCOME_KW.some(k => text.includes(k)))                 return 'income';
  return 'expense';
}

function classifyExpenseCat(text) {
  for (const [cat, kws] of Object.entries(EXPENSE_CAT)) {
    if (kws.some(k => text.includes(k))) return cat;
  }
  return '기타';
}

// ─── 금액 파싱 ───────────────────────────────────────────────────────────────
function parseAmount(str) {
  const n = parseInt(str.replace(/[,원\s₩+]/g, ''), 10);
  return isNaN(n) ? null : Math.abs(n);
}

function parseDate(line, y, m) {
  let match;
  // YYYY.MM.DD  or  YYYY-MM-DD  or  YYYY/MM/DD
  match = line.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (match) return `${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
  // MM.DD  or  MM/DD  or  MM-DD
  match = line.match(/(\d{1,2})[./](\d{1,2})/);
  if (match) return `${y}-${match[1].padStart(2,'0')}-${match[2].padStart(2,'0')}`;
  // MM월 DD일
  match = line.match(/(\d{1,2})월\s*(\d{1,2})일/);
  if (match) return `${y}-${match[1].padStart(2,'0')}-${match[2].padStart(2,'0')}`;
  return `${y}-${String(m).padStart(2,'0')}-01`;
}

// ─── 텍스트 붙여넣기 파싱 ────────────────────────────────────────────────────
function parsePasted(text, y, m) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const results = [];

  for (const line of lines) {
    if (/^(합계|총계|total|sum|날짜|항목|분류|금액|구분)/i.test(line)) continue;

    // 숫자(콤마 포함) 추출
    const nums = [...line.matchAll(/[-+]?[\d,]{3,}/g)].map(r => r[0]);
    if (!nums.length) continue;

    const amounts = nums.map(parseAmount).filter(a => a !== null && a >= 100);
    if (!amounts.length) continue;

    const amount = Math.max(...amounts);
    const date   = parseDate(line, y, m);

    // 설명: 숫자·날짜 패턴·특수문자 제거 후 정리
    let desc = line
      .replace(/\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}/g, '')
      .replace(/\d{1,2}[./]\d{1,2}/g, '')
      .replace(/\d{1,2}월\s*\d{1,2}일/g, '')
      .replace(/[-+]?[\d,]+원?/g, '')
      .replace(/[[\]()（）｜|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!desc) desc = '기타';

    const type    = classifyType(desc);
    const category = type === 'expense' ? classifyExpenseCat(desc) : (type === 'income' ? '수입' : '투자');

    results.push({ id: newId(), date, type, category, description: desc, amount });
  }
  return results;
}

// ─── 건강 계산 ───────────────────────────────────────────────────────────────
function calcHealth(data) {
  const sum = t => data.entries.filter(e => e.type === t).reduce((s, e) => s + e.amount, 0);
  const income     = sum('income');
  const expense    = sum('expense');
  const investment = sum('investment');
  const balance    = income - expense - investment;
  const savingsRate    = income > 0 ? (income - expense) / income * 100 : 0;
  const investRate     = income > 0 ? investment / income * 100 : 0;

  let status, color, advice;
  if (income === 0) {
    status = '데이터 없음'; color = 'dim';
    advice = '수입 데이터를 먼저 입력해 주세요.';
  } else if (balance >= 0 && savingsRate >= 20) {
    status = '매우 건강 💚'; color = 'green';
    advice = '훌륭합니다! 저축률이 높고 수지 균형이 잡혀 있습니다.';
  } else if (balance >= 0 && savingsRate >= 10) {
    status = '건강 🟢'; color = 'green';
    advice = '양호한 상태입니다. 투자 비중을 늘려보는 것도 좋습니다.';
  } else if (balance >= 0) {
    status = '보통 🟡'; color = 'yellow';
    advice = '수지는 맞지만 저축률이 낮습니다. 불필요한 지출을 줄여보세요.';
  } else if (balance >= -income * 0.1) {
    status = '주의 🟠'; color = 'yellow';
    advice = '지출이 수입을 약간 초과합니다. 지출 항목을 점검하세요.';
  } else {
    status = '위험 🔴'; color = 'red';
    advice = '지출이 수입을 크게 초과합니다. 즉각적인 지출 감소가 필요합니다.';
  }

  return { income, expense, investment, balance, savingsRate, investRate, status, color, advice };
}

// ─── 출력 유틸 ───────────────────────────────────────────────────────────────
const W = 54;

function printLine(char = '─') { console.log(clr('cyan', char.repeat(W))); }

function printHeader(title) {
  printLine('═');
  const pad = Math.max(0, W - 2 - title.length);
  const left = Math.floor(pad / 2);
  const right = pad - left;
  console.log(clr('cyan', '║') + ' '.repeat(left) + bold(clr('white', title)) + ' '.repeat(right) + clr('cyan', '║'));
  printLine('═');
}

function fmtMoney(n) { return n.toLocaleString('ko-KR') + '원'; }

function typeTag(type) {
  if (type === 'income')     return clr('green',   '[수입]');
  if (type === 'expense')    return clr('red',     '[지출]');
  if (type === 'investment') return clr('blue',    '[투자]');
  return '[?]';
}

function printEntry(e, idx) {
  const amtColor = e.type === 'income' ? 'green' : e.type === 'expense' ? 'red' : 'blue';
  const idxStr = idx !== undefined ? dim(`${String(idx).padStart(3)}.`) : '    ';
  console.log(`  ${idxStr} ${typeTag(e.type)} ${e.date} │ ${e.description.slice(0,14).padEnd(14)} │ ${clr(amtColor, fmtMoney(e.amount).padStart(12))}`);
}

// ─── CLI readline 설정 ───────────────────────────────────────────────────────
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(prompt) {
  return new Promise(resolve => rl.question(prompt, resolve));
}

function askMultiline(prompt) {
  return new Promise(resolve => {
    console.log(prompt);
    console.log(dim('  (입력 후 빈 줄에서 Enter 두 번 누르면 완료)'));
    let lines = [];
    let emptyCount = 0;

    const onLine = (line) => {
      if (line === '') {
        emptyCount++;
        if (emptyCount >= 2) {
          rl.removeListener('line', onLine);
          resolve(lines.join('\n'));
        }
      } else {
        emptyCount = 0;
        lines.push(line);
      }
    };
    rl.on('line', onLine);
  });
}

// ─── 현재 연/월 ──────────────────────────────────────────────────────────────
function nowYM() {
  const d = new Date();
  return { y: d.getFullYear(), m: d.getMonth() + 1 };
}

// ─── 메뉴: 항목 수동 추가 ────────────────────────────────────────────────────
async function menuAdd(type, y, m) {
  const label = type === 'income' ? '수입' : type === 'expense' ? '지출' : '투자';
  printHeader(`${label} 추가`);

  const desc   = (await ask(`  설명 (예: 월급, 치킨): `)).trim() || '기타';
  const amtRaw = (await ask(`  금액 (원): `)).trim();
  const amount = parseAmount(amtRaw);
  if (!amount || amount <= 0) { console.log(clr('red', '  올바른 금액을 입력해 주세요.')); return; }

  const dateDefault = `${y}-${String(m).padStart(2,'0')}-01`;
  const dateRaw  = (await ask(`  날짜 (YYYY-MM-DD, 기본: ${dateDefault}): `)).trim();
  const date     = dateRaw || dateDefault;

  const category = type === 'expense' ? classifyExpenseCat(desc) : (type === 'income' ? '수입' : '투자');
  const catInput = (await ask(`  카테고리 (기본: ${category}): `)).trim();

  const entry = {
    id: newId(), date, type,
    category: catInput || category,
    description: desc, amount,
  };

  const data = loadMonth(y, m);
  data.entries.push(entry);
  saveMonth(data);

  console.log(`\n  ${clr('green', '✓')} 저장 완료: ${typeTag(type)} ${desc} ${fmtMoney(amount)}\n`);
}

// ─── 메뉴: 텍스트 붙여넣기 ──────────────────────────────────────────────────
async function menuPaste(y, m) {
  printHeader('텍스트 붙여넣기 (자동 분류)');
  console.log(dim('  카드 명세서, 가계부 텍스트, 메모 등 자유롭게 붙여넣기'));
  console.log();

  const text = await askMultiline('  텍스트 입력:');
  if (!text.trim()) { console.log(clr('yellow', '  입력된 내용이 없습니다.')); return; }

  const parsed = parsePasted(text, y, m);
  if (!parsed.length) { console.log(clr('red', '  인식된 항목이 없습니다. 숫자(금액)가 포함된 줄이 필요합니다.')); return; }

  console.log(`\n  ${clr('cyan', `${parsed.length}개 항목이 인식되었습니다:`)}`);
  printLine();
  parsed.forEach((e, i) => printEntry(e, i + 1));
  printLine();

  const confirm = (await ask(`  이대로 저장할까요? (y/n, 기본 y): `)).trim().toLowerCase();
  if (confirm === 'n') { console.log(clr('yellow', '  저장 취소.')); return; }

  // 개별 수정 옵션
  const edit = (await ask(`  항목을 수정하려면 번호 입력 (없으면 Enter): `)).trim();
  if (edit) {
    const idx = parseInt(edit, 10) - 1;
    if (idx >= 0 && idx < parsed.length) {
      const e = parsed[idx];
      const typeInput = (await ask(`  타입 (income/expense/investment, 현재: ${e.type}): `)).trim();
      if (typeInput) e.type = typeInput;
      const catInput  = (await ask(`  카테고리 (현재: ${e.category}): `)).trim();
      if (catInput)  e.category = catInput;
      const descInput = (await ask(`  설명 (현재: ${e.description}): `)).trim();
      if (descInput) e.description = descInput;
      console.log(clr('green', '  수정됨.'));
    }
  }

  const data = loadMonth(y, m);
  data.entries.push(...parsed);
  saveMonth(data);
  console.log(`\n  ${clr('green', '✓')} ${parsed.length}개 항목 저장 완료.\n`);
}

// ─── 메뉴: 월별 내역 조회 ───────────────────────────────────────────────────
async function menuView(y, m) {
  const data = loadMonth(y, m);
  printHeader(`${y}년 ${m}월 내역`);

  if (!data.entries.length) {
    console.log(clr('yellow', '  데이터가 없습니다.\n'));
    return;
  }

  // 유형별 그룹
  for (const [type, label] of [['income','수입'],['expense','지출'],['investment','투자']]) {
    const items = data.entries.filter(e => e.type === type).sort((a, b) => a.date.localeCompare(b.date));
    if (!items.length) continue;
    const total = items.reduce((s, e) => s + e.amount, 0);
    const amtColor = type === 'income' ? 'green' : type === 'expense' ? 'red' : 'blue';
    console.log(`\n  ${bold(clr(amtColor, `▶ ${label}`))}  ${dim(`(${items.length}건)`)}  합계: ${clr(amtColor, fmtMoney(total))}`);
    printLine();
    items.forEach((e, i) => printEntry(e, i + 1));
  }
  console.log();

  const act = (await ask('  [d] 항목 삭제  [Enter] 메인메뉴: ')).trim().toLowerCase();
  if (act === 'd') {
    const delStr = (await ask('  삭제할 번호 (해당 타입 내 번호): ')).trim();
    // 전체 인덱스로 처리 — 단순하게 all entries 순번 사용
    const allSorted = data.entries.map((e,i) => ({...e, _idx:i}))
      .sort((a,b) => a.date.localeCompare(b.date));
    const delIdx = parseInt(delStr, 10) - 1;
    if (delIdx >= 0 && delIdx < allSorted.length) {
      const removed = allSorted[delIdx];
      data.entries.splice(removed._idx, 1);
      saveMonth(data);
      console.log(clr('green', `  ✓ "${removed.description}" 삭제됨.`));
    } else {
      console.log(clr('red', '  잘못된 번호입니다.'));
    }
  }
}

// ─── 메뉴: 가계 건강 ────────────────────────────────────────────────────────
function menuHealth(y, m) {
  const data = loadMonth(y, m);
  const h = calcHealth(data);
  printHeader(`${y}년 ${m}월 가계 건강 리포트`);
  console.log();
  console.log(`  ${bold('총 수입')}: ${clr('green',   fmtMoney(h.income).padStart(16))}`);
  console.log(`  ${bold('총 지출')}: ${clr('red',     fmtMoney(h.expense).padStart(16))}`);
  console.log(`  ${bold('총 투자')}: ${clr('blue',    fmtMoney(h.investment).padStart(16))}`);
  printLine();
  const balColor = h.balance >= 0 ? 'green' : 'red';
  console.log(`  ${bold('잔  액')}: ${clr(balColor, fmtMoney(h.balance).padStart(16))}`);
  console.log(`  저축률: ${clr('cyan', h.savingsRate.toFixed(1) + '%')}  │  투자율: ${clr('blue', h.investRate.toFixed(1) + '%')}`);
  console.log();

  // 지출 카테고리 분포
  const expEntries = data.entries.filter(e => e.type === 'expense');
  if (expEntries.length) {
    const catMap = {};
    expEntries.forEach(e => { catMap[e.category] = (catMap[e.category] || 0) + e.amount; });
    const sorted = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
    console.log(`  ${bold('지출 카테고리:')}`);
    sorted.forEach(([cat, amt]) => {
      const ratio = h.expense > 0 ? (amt / h.expense * 100).toFixed(1) : '0.0';
      const barLen = Math.round(amt / h.expense * 20);
      const bar = '█'.repeat(barLen) + '░'.repeat(20 - barLen);
      console.log(`    ${cat.padEnd(6)} ${clr('red', bar)} ${ratio}%  ${fmtMoney(amt)}`);
    });
    console.log();
  }

  console.log(`  ${bold('상태')}: ${clr(h.color, h.status)}`);
  console.log(`  ${dim(h.advice)}\n`);
}

// ─── 메뉴: 월 선택 ──────────────────────────────────────────────────────────
async function menuSelectMonth() {
  const months = listMonths();
  printHeader('월 선택');
  if (!months.length) {
    console.log(clr('yellow', '  저장된 데이터가 없습니다.\n'));
  } else {
    console.log('  저장된 월:');
    months.forEach((mo, i) => console.log(`    ${i + 1}. ${mo}`));
  }
  const input = (await ask('\n  연-월 입력 (예: 2026-04, 기본: 현재 월): ')).trim();
  if (!input) {
    const { y, m } = nowYM();
    return { y, m };
  }
  const match = input.match(/^(\d{4})-(\d{1,2})$/);
  if (!match) { console.log(clr('red', '  형식 오류 (YYYY-MM)')); return nowYM(); }
  return { y: parseInt(match[1]), m: parseInt(match[2]) };
}

// ─── 메인 메뉴 ───────────────────────────────────────────────────────────────
async function main() {
  let { y, m } = nowYM();

  while (true) {
    printHeader(`가계부  ─  ${y}년 ${m}월`);
    console.log(`
  ${clr('green',   '1.')} 수입 추가
  ${clr('red',     '2.')} 지출 추가
  ${clr('blue',    '3.')} 투자 추가
  ${clr('magenta', '4.')} 텍스트 붙여넣기 (자동 분류)
  ${clr('cyan',    '5.')} 월별 내역 조회
  ${clr('yellow',  '6.')} 가계 건강 체크
  ${clr('white',   '7.')} 월 변경  ${dim(`(현재: ${y}-${String(m).padStart(2,'0')})`)}
  ${dim(           '0.')} 종료
`);
    const choice = (await ask('  선택: ')).trim();

    switch (choice) {
      case '1': await menuAdd('income',     y, m); break;
      case '2': await menuAdd('expense',    y, m); break;
      case '3': await menuAdd('investment', y, m); break;
      case '4': await menuPaste(y, m);             break;
      case '5': await menuView(y, m);              break;
      case '6': menuHealth(y, m);                  break;
      case '7': { const r = await menuSelectMonth(); y = r.y; m = r.m; break; }
      case '0':
        console.log(clr('cyan', '\n  가계부를 종료합니다. 수고하셨습니다!\n'));
        rl.close();
        process.exit(0);
      default:
        console.log(clr('yellow', '  올바른 번호를 입력해 주세요.'));
    }
  }
}

main().catch(err => { console.error(err); process.exit(1); });
