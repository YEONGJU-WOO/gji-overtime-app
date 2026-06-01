import * as XLSX from 'xlsx';
import { detectYearMonth } from './detector';
import { parseOvertimeToMinutes, TimeInterval, mergeIntervals, deductBreakTime } from './calculator';

// 파싱 결과 및 행별 디버그 데이터 인터페이스 정의
export interface RowDebugInfo {
  rowNum: number;
  dateStr: string | null;
  dayOfWeek: string | null;
  category: string | null;
  checkIn: string | null;
  checkOut: string | null;
  rawOvertime: any;
  parsedOvertimeMinutes: number;
  status: 'success' | 'excluded_subtotal' | 'excluded_business_trip' | 'excluded_card_missing' | 'excluded_unknown_category' | 'excluded_duplicate_date' | 'failed_parsing';
  reason?: string;
}

export interface FileParseResult {
  filename: string;
  year: number;
  month: number;
  totalRows: number;
  processedRows: number;
  subtotalExcludedRows: number;
  businessTripExcludedRows: number;
  cardMissingExcludedRows: number;
  unknownCategoryExcludedRows: number;
  duplicateExcludedRows: number;
  failedRows: number;
  weekdayMinutes: number;
  weekendMinutes: number;
  holidayMinutes: number;
  totalMinutes: number;
  warnings: string[];
  debugRows: RowDebugInfo[];
}

/**
 * 문자열 정규화 함수
 * - None, '', ' ', '\u00A0' (NBSP) 등을 모두 빈값(null)으로 취급
 * - 앞뒤 공백 제거
 */
export function normalizeString(val: any): string | null {
  if (val === null || val === undefined) return null;
  const str = String(val).replace(/\u00A0/g, ' ').trim();
  return str === '' ? null : str;
}

/**
 * 소계 행 판별 함수
 * - C열(직급) 또는 직급 컬럼 값에 "소계" 포함 시 제외
 */
export function isSubtotalRow(val: string | null): boolean {
  if (!val) return false;
  return val.includes('소계');
}

/**
 * 출장 간주 행 판별 함수
 * - J열(출근)과 K열(퇴근)이 둘 다 비어 있으면 제외
 */
export function isBusinessTripRow(checkIn: string | null, checkOut: string | null): boolean {
  return checkIn === null && checkOut === null;
}

/**
 * 구분 판별 함수
 * - H열 값을 기준으로 평일 / 주말 / 휴일 분류
 * - 그 외 값은 unknown 처리
 */
export function classifyCategory(val: string | null): '평일' | '주말' | '휴일' | 'unknown' {
  if (!val) return 'unknown';
  const clean = val.trim();
  if (clean === '평일') return '평일';
  if (clean === '주말') return '주말';
  if (clean === '휴일') return '휴일';
  return 'unknown';
}

/**
 * 버퍼로부터 엑셀 파일을 읽고 파싱하여 집계 결과를 반환합니다.
 */
export function parseExcelFile(buffer: Buffer, filename: string): FileParseResult {
  const warnings: string[] = [];
  const debugRows: RowDebugInfo[] = [];
  
  // 1. 엑셀 워크북 로드
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  } catch (err: any) {
    throw new Error(`엑셀 파일을 읽을 수 없습니다: ${err.message}`);
  }

  if (workbook.SheetNames.length === 0) {
    throw new Error('엑셀 파일에 시트가 존재하지 않습니다.');
  }

  // 시트명이 달라도 첫 번째 시트를 우선 읽음
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  
  // sheet_to_json을 사용해 2차원 배열로 안전하게 가져옴 (raw: true 옵션으로 서식 파싱 전 값 확보)
  const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true });
  
  if (rows.length < 5) {
    throw new Error('시트의 행 수가 너무 적어 유효한 데이터를 추출할 수 없습니다.');
  }

  // 2. 동적 헤더 탐색 및 매핑
  // 4~5행의 2단 구조를 탐색하기 위해 상위 10행을 분석하여 주요 키워드의 인덱스를 찾아냅니다.
  let colIdxC = 2;  // C열 (직급 / 소계용)
  let colIdxD = 3;  // D열 (근무유형)
  let colIdxG = 6;  // G열 (요일)
  let colIdxH = 7;  // H열 (구분)
  let colIdxI = 8;  // I열 (근무일)
  let colIdxJ = 9;  // J열 (출근)
  let colIdxK = 10; // K열 (퇴근)
  let colIdxP = 15; // P열 (초과근무)
  let colIdxM = 12; // M열 (소정시작)
  let colIdxN = 13; // N열 (소정종료)

  // 근태 상세 시작/종료 컬럼 (기본값)
  let colIdxAC = 28; // AC열 (관내출장 출발)
  let colIdxAD = 29; // AD열 (관내출장 귀원)
  let colIdxAI = 34; // AI열 (관외출장 시작)
  let colIdxAJ = 35; // AJ열 (관외출장 종료)
  let colIdxAN = 39; // AN열 (대외활동 시작)
  let colIdxAO = 40; // AO열 (대외활동 종료)
  let colIdxAV = 47; // AV열 (휴가 시작)
  let colIdxAW = 48; // AW열 (휴가 종료)
  
  let headerFound = false;
  let headerRowIndex = 4; // 기본은 5행 (0-indexed 4)

  // 상위 10개 행 내에서 주요 헤더 키워드 검색
  for (let r = 0; r < Math.min(rows.length, 10); r++) {
    const row = rows[r];
    if (!row) continue;
    
    // 이 행에 주요 키워드들이 있는지 확인
    let hasDate = false;
    let hasCategory = false;
    let hasOvertime = false;

    for (let c = 0; c < row.length; c++) {
      const val = normalizeString(row[c]);
      if (!val) continue;

      if (val === '근무일') hasDate = true;
      if (val === '구분') hasCategory = true;
      if (val === '초과근무') hasOvertime = true;
    }

    // 근무일, 구분, 초과근무 키워드가 모두 또는 일부 있는 행을 헤더 행으로 판단
    if (hasDate || hasCategory || hasOvertime) {
      headerRowIndex = r;
      headerFound = true;
      break;
    }
  }

  // 헤더 행 및 그 상위 행(2단 구조용)을 조합하여 각 열의 위치를 탐색
  const scanRows = [];
  if (headerRowIndex > 0) {
    scanRows.push(rows[headerRowIndex - 1]); // 상위 헤더 (예: 4행)
  }
  scanRows.push(rows[headerRowIndex]); // 메인 헤더 (예: 5행)

  // 각 열 위치를 동적으로 매핑
  const mainHeaderRow = rows[headerRowIndex] || [];
  const parentHeaderRow = headerRowIndex > 0 ? (rows[headerRowIndex - 1] || []) : [];

  // 각 열 위치를 동적으로 매핑
  let dynIdxC = -1;
  let dynIdxD = -1; // D열 (근무유형)
  let dynIdxG = -1;
  let dynIdxH = -1;
  let dynIdxI = -1;
  let dynIdxJ = -1;
  let dynIdxK = -1;
  let dynIdxP = -1;
  let dynIdxM = -1;
  let dynIdxN = -1;

  let dynIdxAC = -1;
  let dynIdxAD = -1;
  let dynIdxAI = -1;
  let dynIdxAJ = -1;
  let dynIdxAN = -1;
  let dynIdxAO = -1;
  let dynIdxAV = -1;
  let dynIdxAW = -1;

  for (let c = 0; c < Math.max(mainHeaderRow.length, parentHeaderRow.length); c++) {
    const valMain = normalizeString(mainHeaderRow[c]);
    const valParent = normalizeString(parentHeaderRow[c]);

    // 1) 직급 (C열) - 주로 parent나 main에 '직급'이 위치
    if ((valMain === '직급' || valParent === '직급') && dynIdxC === -1) {
      dynIdxC = c;
    }
    // 2) 요일 (G열)
    if ((valMain === '요일' || valParent === '요일') && dynIdxG === -1) {
      dynIdxG = c;
    }
    // 3) 구분 (H열)
    if ((valMain === '구분' || valParent === '구분') && dynIdxH === -1) {
      dynIdxH = c;
    }
    // 4) 근무일 (I열)
    if ((valMain === '근무일' || valParent === '근무일') && dynIdxI === -1) {
      dynIdxI = c;
    }
    // 5) 출근 (J열) - 출근기록 하위의 '출근'을 찾아야 하므로 valMain 우선
    if (valMain === '출근' && dynIdxJ === -1) {
      dynIdxJ = c;
    }
    // 6) 퇴근 (K열)
    if (valMain === '퇴근' && dynIdxK === -1) {
      dynIdxK = c;
    }
    // 7) 초과근무 (P열) - 소정근무시간 하위의 '초과근무'
    if (valMain === '초과근무' && dynIdxP === -1) {
      dynIdxP = c;
    }
    // 8) 소정시작 (M열) - 소정근무시간 하위의 '시작'
    if (valMain === '시작' && valParent === '소정근무시간' && dynIdxM === -1) {
      dynIdxM = c;
    }
    // 9) 소정종료 (N열) - 소정근무시간 하위의 '종료'
    if (valMain === '종료' && valParent === '소정근무시간' && dynIdxN === -1) {
      dynIdxN = c;
    }
    // 근무유형 (D열)
    if ((valMain === '근무유형' || valParent === '근무유형' || valMain === '근무형태' || valParent === '근무형태' || valMain === '유형' || valParent === '유형') && dynIdxD === -1) {
      dynIdxD = c;
    }

    // 10) 관내출장 출발/귀원
    if (valParent === '관내출장' && valMain === '출발' && dynIdxAC === -1) {
      dynIdxAC = c;
    }
    if (valParent === '관내출장' && valMain === '귀원' && dynIdxAD === -1) {
      dynIdxAD = c;
    }

    // 11) 관외출장 시작/종료
    if ((valParent === '관,국외출장현황' || valParent === '관외출장') && valMain === '시작' && dynIdxAI === -1) {
      dynIdxAI = c;
    }
    if ((valParent === '관,국외출장현황' || valParent === '관외출장') && valMain === '종료' && dynIdxAJ === -1) {
      dynIdxAJ = c;
    }

    // 12) 대외활동 시작/종료
    if (valParent === '대외활동' && valMain === '시작' && dynIdxAN === -1) {
      dynIdxAN = c;
    }
    if (valParent === '대외활동' && valMain === '종료' && dynIdxAO === -1) {
      dynIdxAO = c;
    }

    // 13) 휴가 시작/종료
    if ((valParent === '휴가현황' || valParent === '휴가') && valMain === '시작' && dynIdxAV === -1) {
      dynIdxAV = c;
    }
    if ((valParent === '휴가현황' || valParent === '휴가') && valMain === '종료' && dynIdxAW === -1) {
      dynIdxAW = c;
    }
  }

  // 발견된 유효한 인덱스만 동적 반영, 그 외에는 디폴트 인덱스 유지
  if (dynIdxC !== -1) colIdxC = dynIdxC;
  if (dynIdxD !== -1) colIdxD = dynIdxD;
  if (dynIdxG !== -1) colIdxG = dynIdxG;
  if (dynIdxH !== -1) colIdxH = dynIdxH;
  if (dynIdxI !== -1) colIdxI = dynIdxI;
  if (dynIdxJ !== -1) colIdxJ = dynIdxJ;
  if (dynIdxK !== -1) colIdxK = dynIdxK;
  if (dynIdxP !== -1) colIdxP = dynIdxP;
  if (dynIdxM !== -1) colIdxM = dynIdxM;
  if (dynIdxN !== -1) colIdxN = dynIdxN;

  if (dynIdxAC !== -1) colIdxAC = dynIdxAC;
  if (dynIdxAD !== -1) colIdxAD = dynIdxAD;
  if (dynIdxAI !== -1) colIdxAI = dynIdxAI;
  if (dynIdxAJ !== -1) colIdxAJ = dynIdxAJ;
  if (dynIdxAN !== -1) colIdxAN = dynIdxAN;
  if (dynIdxAO !== -1) colIdxAO = dynIdxAO;
  if (dynIdxAV !== -1) colIdxAV = dynIdxAV;
  if (dynIdxAW !== -1) colIdxAW = dynIdxAW;

  if (!headerFound) {
    warnings.push('헤더 영역을 자동으로 탐색하지 못하여 기본 컬럼 위치를 사용하여 파싱을 시도합니다.');
  }

  // 3. 연월 판별 (첫 행의 근무일 우선 탐색)
  let firstValidDateStr: string | null = null;
  const startDataRowIndex = headerRowIndex + 1;

  for (let r = startDataRowIndex; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    
    // 소계 제외 및 유효한 날짜 포맷이 들어있는 첫 행 찾기
    const cValue = normalizeString(row[colIdxC]);
    if (isSubtotalRow(cValue)) continue;

    const dateVal = row[colIdxI];
    let dateStr: string | null = null;
    
    if (dateVal instanceof Date) {
      // Date 객체이면 문자열로 임시 변환 (YYYY-MM-DD)
      const yr = dateVal.getFullYear();
      const mt = String(dateVal.getMonth() + 1).padStart(2, '0');
      const dy = String(dateVal.getDate()).padStart(2, '0');
      dateStr = `${yr}-${mt}-${dy}`;
    } else {
      dateStr = normalizeString(dateVal);
    }

    if (dateStr && dateStr.match(/\b\d{4}[-/. ]\d{1,2}[-/. ]\d{1,2}\b/)) {
      firstValidDateStr = dateStr;
      break;
    }
  }

  // 연월 검출 엔진 실행
  const { year, month, source } = detectYearMonth(firstValidDateStr, filename);
  if (source === 'unknown') {
    throw new Error(`해당 엑셀 파일(${filename})에서 대상 연월(2024~2026년) 정보를 판별할 수 없습니다. 근무일 컬럼 혹은 파일명을 확인해주세요.`);
  }

  // 4. 데이터 행 순회 분석 시작
  let totalRows = 0;
  let processedRows = 0;
  let subtotalExcludedRows = 0;
  let businessTripExcludedRows = 0;
  let cardMissingExcludedRows = 0;
  let unknownCategoryExcludedRows = 0;
  let duplicateExcludedRows = 0;
  let failedRows = 0;

  let weekdayMinutes = 0;
  let weekendMinutes = 0;
  let holidayMinutes = 0;

  const seenDates = new Set<string>();

  for (let r = startDataRowIndex; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;

    // 만약 행의 모든 셀이 비어있다면 무시 (엑셀 잔여 빈 셀 처리)
    const isRowEmpty = row.every(cell => normalizeString(cell) === null);
    if (isRowEmpty) continue;

    totalRows++;

    const rowNum = r + 1; // 1-indexed 행 번호
    
    // C열(직급) 소계 판단
    const cValue = normalizeString(row[colIdxC]);
    if (isSubtotalRow(cValue)) {
      subtotalExcludedRows++;
      debugRows.push({
        rowNum,
        dateStr: null,
        dayOfWeek: null,
        category: null,
        checkIn: null,
        checkOut: null,
        rawOvertime: null,
        parsedOvertimeMinutes: 0,
        status: 'excluded_subtotal',
        reason: `C열 직급 값(${cValue || ''})에 '소계'가 포함되어 제외되었습니다.`
      });
      continue;
    }

    // 값 추출 및 정규화
    const dateVal = row[colIdxI];
    let dateStr: string | null = null;
    if (dateVal instanceof Date) {
      const yr = dateVal.getFullYear();
      const mt = String(dateVal.getMonth() + 1).padStart(2, '0');
      const dy = String(dateVal.getDate()).padStart(2, '0');
      dateStr = `${yr}-${mt}-${dy}`;
    } else {
      dateStr = normalizeString(dateVal);
    }

    const dayOfWeek = normalizeString(row[colIdxG]);
    const categoryVal = normalizeString(row[colIdxH]);
    const checkIn = normalizeString(row[colIdxJ]);
    const checkOut = normalizeString(row[colIdxK]);
    const rawOvertime = row[colIdxP];

    // 근무일 중복 제거 판단
    if (dateStr) {
      if (seenDates.has(dateStr)) {
        duplicateExcludedRows++;
        debugRows.push({
          rowNum,
          dateStr,
          dayOfWeek,
          category: categoryVal,
          checkIn,
          checkOut,
          rawOvertime,
          parsedOvertimeMinutes: 0,
          status: 'excluded_duplicate_date',
          reason: `동일 파일 내에 이미 처리된 근무일(${dateStr})이 존재하여 제외되었습니다.`
        });
        continue;
      }
      seenDates.add(dateStr);
    }

    // 근태현황 및 추가 근태 시작/종료 컬럼으로부터 근태 이슈 여부 확인
    const guntaeText = normalizeString(row[5]); // F열 (근태현황)
    const hasGuntaeIssue = (guntaeText !== null) || 
      (normalizeString(row[colIdxAC]) !== null || normalizeString(row[colIdxAD]) !== null) ||
      (normalizeString(row[colIdxAI]) !== null || normalizeString(row[colIdxAJ]) !== null) ||
      (normalizeString(row[colIdxAN]) !== null || normalizeString(row[colIdxAO]) !== null) ||
      (normalizeString(row[colIdxAV]) !== null || normalizeString(row[colIdxAW]) !== null);

    // [규칙 4] 근태현황에 특별한 이슈가 없는 정상 근로일 상태에서
    // 출근이나 퇴근 기록이 하나라도 없는(카드 미태그 누락 등) 경우에는 초과근무 대상에서 제외
    if (!hasGuntaeIssue && (checkIn === null || checkOut === null)) {
      cardMissingExcludedRows++;
      debugRows.push({
        rowNum,
        dateStr,
        dayOfWeek,
        category: categoryVal,
        checkIn,
        checkOut,
        rawOvertime,
        parsedOvertimeMinutes: 0,
        status: 'excluded_card_missing',
        reason: '근태 이슈가 없는 정상 근무일이나 출근 또는 퇴근 카드가 누락되어 집계에서 제외되었습니다.'
      });
      continue;
    }

    // 구분 판별
    const category = classifyCategory(categoryVal);
    if (category === 'unknown') {
      unknownCategoryExcludedRows++;
      debugRows.push({
        rowNum,
        dateStr,
        dayOfWeek,
        category: categoryVal,
        checkIn,
        checkOut,
        rawOvertime,
        parsedOvertimeMinutes: 0,
        status: 'excluded_unknown_category',
        reason: `구분 값('${categoryVal || ''}')이 평일/주말/휴일 중 하나가 아니어서 제외되었습니다.`
      });
      continue;
    }

    // [휴일/주말 카드 미기록 제외 규칙]
    // 구분(H열)이 주말 또는 휴일인 경우, 실제 카드 출근(checkIn)과 퇴근(checkOut)이 둘 다 비어 있다면
    // 다른 근태 이슈 여부와 무관하게 무조건 초과근무 집계에서 배제
    if ((category === '주말' || category === '휴일') && checkIn === null && checkOut === null) {
      businessTripExcludedRows++;
      debugRows.push({
        rowNum,
        dateStr,
        dayOfWeek,
        category: categoryVal,
        checkIn: null,
        checkOut: null,
        rawOvertime,
        parsedOvertimeMinutes: 0,
        status: 'excluded_business_trip',
        reason: '주말/휴일에는 실제 출퇴근 카드 기록이 존재하지 않아 집계에서 제외되었습니다.'
      });
      continue;
    }

    // [규칙 2 & 3] 근태 조각들(출퇴근, 관내출장, 관외출장, 대외활동, 휴가)을 수집하여 병합
    const segments: TimeInterval[] = [];

    // 1. 실제 출/퇴근 카드 시간 구간 (둘 다 있어야 실제 근무 범위로 생성)
    if (checkIn !== null && checkOut !== null) {
      const ci = parseOvertimeToMinutes(checkIn);
      const co = parseOvertimeToMinutes(checkOut);
      if (ci > 0 && co > 0 && co > ci) {
        segments.push({ start: ci, end: co });
      }
    }

    // 2. 관내출장 시작/종료 구간
    const valAC = normalizeString(row[colIdxAC]);
    const valAD = normalizeString(row[colIdxAD]);
    if (valAC !== null && valAD !== null) {
      const s = parseOvertimeToMinutes(valAC);
      const e = parseOvertimeToMinutes(valAD);
      if (s > 0 && e > 0 && e > s) segments.push({ start: s, end: e });
    }

    // 3. 관외출장 시작/종료 구간
    const valAI = normalizeString(row[colIdxAI]);
    const valAJ = normalizeString(row[colIdxAJ]);
    if (valAI !== null && valAJ !== null) {
      const s = parseOvertimeToMinutes(valAI);
      const e = parseOvertimeToMinutes(valAJ);
      if (s > 0 && e > 0 && e > s) segments.push({ start: s, end: e });
    }

    // 4. 대외활동 시작/종료 구간
    const valAN = normalizeString(row[colIdxAN]);
    const valAO = normalizeString(row[colIdxAO]);
    if (valAN !== null && valAO !== null) {
      const s = parseOvertimeToMinutes(valAN);
      const e = parseOvertimeToMinutes(valAO);
      if (s > 0 && e > 0 && e > s) segments.push({ start: s, end: e });
    }

    // 5. 휴가 시작/종료 구간
    const valAV = normalizeString(row[colIdxAV]);
    const valAW = normalizeString(row[colIdxAW]);
    if (valAV !== null && valAW !== null) {
      const s = parseOvertimeToMinutes(valAV);
      const e = parseOvertimeToMinutes(valAW);
      if (s > 0 && e > 0 && e > s) segments.push({ start: s, end: e });
    }

    // 6. 출장 간주 행의 전역 방어 (근태 이슈는 있으나 수집된 근무 시간 구간이 단 하나도 없을 때)
    if (segments.length === 0) {
      businessTripExcludedRows++;
      debugRows.push({
        rowNum,
        dateStr,
        dayOfWeek,
        category: categoryVal,
        checkIn,
        checkOut,
        rawOvertime,
        parsedOvertimeMinutes: 0,
        status: 'excluded_business_trip',
        reason: '출장/휴가 등으로 실제 기록된 근무 시간 세그먼트가 존재하지 않아 제외되었습니다.'
      });
      continue;
    }

    // 시간 구간 병합 (Merge intervals)
    const merged = mergeIntervals(segments);

    // 초과근무 시간 파싱 및 계산
    try {
      let overtimeMinutes = 0;
      if (category === '평일') {
        // 근무유형(D열) 컬럼 확보 및 시차출퇴근 여부 판별
        const workType = normalizeString(row[colIdxD]);
        const isSicha = workType !== null && workType.includes('시차출퇴근');

        let sEnd = 18 * 60; // 일반근무인 경우 소정종료시간은 무조건 18:00 (1080분)로 고정

        if (isSicha) {
          // 근무유형이 "시차출퇴근형"인 경우에만 엑셀 N열(소정종료)에 명시된 당일 유동적인 시각을 반영
          const schedEnd = normalizeString(row[colIdxN]);
          sEnd = parseOvertimeToMinutes(schedEnd || '18:00');
        }

        // 병합된 모든 근무 범위의 최종 종료 시간
        const actualEnd = merged[merged.length - 1].end;

        // 오전 조기출근은 전면 제외하고, 실제 최종 퇴근시간(actualEnd)과 소정종료시간(sEnd)의 차이만 오후 초과근무로 가산
        overtimeMinutes = Math.max(0, actualEnd - sEnd);
      } else {
        // [규칙 2 & 3] 주말, 휴일의 경우: 소정 차감 없이 병합된 총 근무시간을 고스란히 초과근무로 인정
        overtimeMinutes = merged.reduce((acc, curr) => acc + (curr.end - curr.start), 0);
      }

      // 사내 규정: 초과근무 4시간마다 30분씩 휴게시간 자동 제외
      overtimeMinutes = deductBreakTime(overtimeMinutes);
      
      if (overtimeMinutes < 0) {
        throw new Error('초과근무 시간이 음수입니다.');
      }

      // 합산
      if (category === '평일') {
        weekdayMinutes += overtimeMinutes;
      } else if (category === '주말') {
        weekendMinutes += overtimeMinutes;
      } else if (category === '휴일') {
        holidayMinutes += overtimeMinutes;
      }

      processedRows++;
      debugRows.push({
        rowNum,
        dateStr,
        dayOfWeek,
        category: categoryVal,
        checkIn,
        checkOut,
        rawOvertime,
        parsedOvertimeMinutes: overtimeMinutes,
        status: 'success'
      });
    } catch (err: any) {
      failedRows++;
      debugRows.push({
        rowNum,
        dateStr,
        dayOfWeek,
        category: categoryVal,
        checkIn,
        checkOut,
        rawOvertime,
        parsedOvertimeMinutes: 0,
        status: 'failed_parsing',
        reason: `초과근무 값 파싱 실패: ${err.message}`
      });
    }
  }

  const totalMinutes = weekdayMinutes + weekendMinutes + holidayMinutes;

  return {
    filename,
    year,
    month,
    totalRows,
    processedRows,
    subtotalExcludedRows,
    businessTripExcludedRows,
    cardMissingExcludedRows,
    unknownCategoryExcludedRows,
    duplicateExcludedRows,
    failedRows,
    weekdayMinutes,
    weekendMinutes,
    holidayMinutes,
    totalMinutes,
    warnings,
    debugRows
  };
}
