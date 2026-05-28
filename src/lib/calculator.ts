/**
 * 초과근무 시간 파싱 및 계산 유틸리티
 */

/**
 * 다양한 형식의 초과근무 값을 '분(minutes)' 단위 정수로 안전하게 변환합니다.
 * - Excel time (0.0 ~ 1.0 실수)
 * - Date 객체
 * - HH:MM 또는 H:MM 문자열 (예: "02:30", "1:15")
 * - 시간 소수점 숫자 및 문자열 (예: 2.5, "2.5")
 * - 텍스트 포함 형식 (예: "2시간 30분", "30분", "2시간")
 */
export function parseOvertimeToMinutes(value: any): number {
  if (value === null || value === undefined) return 0;

  // 1. Date 객체 처리
  if (value instanceof Date) {
    const hours = value.getHours();
    const minutes = value.getMinutes();
    return hours * 60 + minutes;
  }

  // 2. 숫자 형식 처리
  if (typeof value === 'number') {
    // Excel 시트에서 시간 형식은 하루(24시간)의 비율로 저장됨 (예: 1시간 40분 = 100분 = 100 / 1440 = 0.06944...)
    // 만약 값이 0초과 1미만의 아주 작은 소수이고, 일반적인 시간 비중으로 해석 가능하다면 Excel time으로 파싱
    // 단, 2.5 같은 소수점 시간은 Excel time이 아니라 2.5시간(150분)을 의미하므로 구분해야 함
    // 보통 0.5 미만의 실수나 특정 범위는 Excel Time으로 간주할 수 있으나, 더 안전하게는:
    // 만약 소수점이면서 Excel 소수 시간 데이터 성격(0.0 ~ 0.99)인 경우 처리하되,
    // 명시적으로 24시간 미만의 분수 비율(예: 0.0 ~ 1.0)을 판단하는 임계치 설정
    if (value > 0 && value < 1.0) {
      // Excel Time (fraction of a 24-hour day)
      // 예: 0.1 -> 2.4시간 -> 144분
      return Math.round(value * 24 * 60);
    }
    // 일반 소수점 시간 (예: 2.5 -> 2.5시간 -> 150분)
    return Math.round(value * 60);
  }

  // 3. 문자열 형식 처리
  if (typeof value === 'string') {
    const normalized = value.replace(/\u00A0/g, ' ').trim();
    if (!normalized) return 0;

    // A. "HH:MM" 또는 "H:MM" 또는 "HH:MM:SS" 형식
    const hhmmMatch = normalized.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (hhmmMatch) {
      const hours = parseInt(hhmmMatch[1], 10);
      const minutes = parseInt(hhmmMatch[2], 10);
      return hours * 60 + minutes;
    }

    // B. "2시간 30분", "2시간", "30분" 형식
    const koreanTimeMatch = normalized.match(/^(?:(\d+)\s*시간)?\s*(?:(\d+)\s*분)?$/);
    if (koreanTimeMatch && (koreanTimeMatch[1] !== undefined || koreanTimeMatch[2] !== undefined)) {
      const hours = koreanTimeMatch[1] ? parseInt(koreanTimeMatch[1], 10) : 0;
      const minutes = koreanTimeMatch[2] ? parseInt(koreanTimeMatch[2], 10) : 0;
      return hours * 60 + minutes;
    }

    // C. 일반 소수점 숫자 문자열 (예: "2.5", "1")
    const numericValue = parseFloat(normalized);
    if (!isNaN(numericValue)) {
      // 0.0 ~ 0.999 사이의 소수 문자열이고 Excel Time일 가능성이 있는 경우
      if (numericValue > 0 && numericValue < 1.0 && !normalized.includes('.')) {
        // 소수점이 없는데 0초과 1미만일 수는 없으므로 패스
      } else if (numericValue > 0 && numericValue < 1.0) {
        return Math.round(numericValue * 24 * 60);
      }
      return Math.round(numericValue * 60);
    }
  }

  // 매칭 실패 시 0 반환
  return 0;
}

/**
 * 분 단위 정수를 아름다운 시간 문자열 (HH:MM)로 포맷팅합니다.
 */
export function formatMinutesToHHMM(totalMinutes: number): string {
  if (!totalMinutes || totalMinutes < 0) return '00:00';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  
  const paddedHours = String(hours).padStart(2, '0');
  const paddedMinutes = String(minutes).padStart(2, '0');
  return `${paddedHours}:${paddedMinutes}`;
}

/**
 * 분 단위 정수를 소수점 시간 (예: 2.5시간)으로 포맷팅합니다.
 */
export function formatMinutesToDecimal(totalMinutes: number): number {
  if (!totalMinutes || totalMinutes < 0) return 0;
  // 소수점 둘째 자리까지 반올림
  return Math.round((totalMinutes / 60) * 100) / 100;
}
