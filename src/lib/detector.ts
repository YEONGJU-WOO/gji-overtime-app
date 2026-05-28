/**
 * 근무일 문자열 또는 파일명에서 연도와 월을 판별하는 유틸리티
 */

/**
 * 날짜 문자열(예: '2025-07-28', '2025.07.28', '2025/07/28')에서 연월을 파싱합니다.
 */
export function extractYearMonthFromDate(dateStr: string | null | undefined): { year: number; month: number } | null {
  if (!dateStr) return null;
  
  // 문자열 정규화 (NBSP 제거 및 앞뒤 공백 제거)
  const normalized = dateStr.replace(/\u00A0/g, ' ').trim();
  
  // 정규식 매칭: YYYY-MM-DD, YYYY.MM.DD, YYYY/MM/DD, YYYYMMDD 등
  const match = normalized.match(/^(20\d{2})[-/.]?(0[1-9]|1[0-2])[-/.]?([0-2][0-9]|3[01])?/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    return { year, month };
  }
  
  return null;
}

/**
 * 파일명(예: '25.07.xlsx', '2025-07.xlsx', '근무현황_26.02.xlsx')에서 연월을 추출합니다.
 */
export function extractYearMonthFromFilename(filename: string): { year: number; month: number } | null {
  if (!filename) return null;
  
  // 파일명 패턴 매칭: 2자리 혹은 4자리 연도 + 구분자 + 2자리 월
  // 예: 25.07.xlsx, 2025-07.xlsx, 26_02.xlsx
  const match = filename.match(/\b(20\d{2}|\d{2})[-/._](0[1-9]|1[0-2])\b/);
  if (match) {
    let year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    
    // 2자리 연도 보정 (예: 25 -> 2025)
    if (year < 100) {
      year += 2000;
    }
    
    return { year, month };
  }
  
  return null;
}

/**
 * 근무일 정보와 파일명을 통합하여 연월을 안전하게 판별합니다.
 * 근무일 우선, 실패 시 파일명 정규식 사용.
 */
export function detectYearMonth(
  dateStr: string | null | undefined,
  filename: string
): { year: number; month: number; source: 'date' | 'filename' | 'unknown' } {
  // 1. 근무일 컬럼에서 연월 추출 시도
  const dateRes = extractYearMonthFromDate(dateStr);
  if (dateRes && dateRes.year >= 2024 && dateRes.year <= 2030) {
    return { year: dateRes.year, month: dateRes.month, source: 'date' };
  }
  
  // 2. 실패 시 파일명 패턴에서 추출 시도
  const fileRes = extractYearMonthFromFilename(filename);
  if (fileRes && fileRes.year >= 2024 && fileRes.year <= 2030) {
    return { year: fileRes.year, month: fileRes.month, source: 'filename' };
  }
  
  return { year: 0, month: 0, source: 'unknown' };
}
