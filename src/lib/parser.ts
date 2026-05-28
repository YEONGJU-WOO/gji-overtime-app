import * as XLSX from 'xlsx';
import { detectYearMonth } from './detector';
import { parseOvertimeToMinutes } from './calculator';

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
  status: 'success' | 'excluded_subtotal' | 'excluded_business_trip' | 'excluded_unknown_category' | 'excluded_duplicate_date' | 'failed_parsing';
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
  // NBSP (\u00A0)를 일반 공백으로 치환하고 앞뒤 공백 트리밍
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
  let colIdxG = 6;  // G열 (요일)
  let colIdxH = 7;  // H열 (구분)
  let colIdxI = 8;  // I열 (근무일)
  let colIdxJ = 9;  // J열 (출근)
  let colIdxK = 10; // K열 (퇴근)
  let colIdxP = 15; // P열 (초과근무)
  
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
  // scanRows를 돌면서 각 컬럼 인덱스 매핑
  // 5행(메인 헤더)을 우선 매핑하되 없는 경우 4행 참고
  const mainHeaderRow = rows[headerRowIndex] || [];
  const parentHeaderRow = headerRowIndex > 0 ? (rows[headerRowIndex - 1] || []) : [];

  // 각 열 위치를 동적으로 매핑
  // scanRows를 돌면서 각 컬럼 인덱스 매핑
  // 5행(메인 헤더)을 우선 매핑하되 없는 경우 4행 참고
  let dynIdxC = -1;
  let dynIdxG = -1;
  let dynIdxH = -1;
  let dynIdxI = -1;
  let dynIdxJ = -1;
  let dynIdxK = -1;
  let dynIdxP = -1;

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
  }

  // 발견된 유효한 인덱스만 동적 반영, 그 외에는 디폴트 인덱스 유지
  if (dynIdxC !== -1) colIdxC = dynIdxC;
  if (dynIdxG !== -1) colIdxG = dynIdxG;
  if (dynIdxH !== -1) colIdxH = dynIdxH;
  if (dynIdxI !== -1) colIdxI = dynIdxI;
  if (dynIdxJ !== -1) colIdxJ = dynIdxJ;
  if (dynIdxK !== -1) colIdxK = dynIdxK;
  if (dynIdxP !== -1) colIdxP = dynIdxP;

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

    // 출장 간주 행 판별 (출근, 퇴근이 모두 비어있는 경우)
    if (isBusinessTripRow(checkIn, checkOut)) {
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
        reason: '출근 및 퇴근 기록이 모두 없어 출장으로 간주하여 제외되었습니다.'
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

    // 초과근무 시간 파싱
    try {
      let overtimeMinutes = 0;
      if (category === '평일') {
        overtimeMinutes = parseOvertimeToMinutes(rawOvertime);
      } else {
        // 주말, 휴일의 경우: 퇴근 - 출근 차이로 근무시간 계산
        const checkInMin = parseOvertimeToMinutes(checkIn);
        const checkOutMin = parseOvertimeToMinutes(checkOut);
        
        if (checkInMin > 0 && checkOutMin > 0) {
          const diff = checkOutMin - checkInMin;
          overtimeMinutes = diff > 0 ? diff : 0;
        } else {
          overtimeMinutes = 0;
        }
      }
      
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
