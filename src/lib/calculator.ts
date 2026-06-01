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
    // 엑셀 cellDates 옵션으로 파싱된 Date 객체는 1899-12-30 기준 UTC 시간 정보로 들어오며,
    // getHours()를 사용하면 로컬 타임존(KST 등) 오프셋이 강제 합산되어 시차가 발생하는 치명적 왜곡이 생깁니다.
    // 따라서 1899년/1900년 부근의 엑셀 시각 데이터의 경우 getUTCHours(), getUTCMinutes()를 사용해 엑셀 고유값을 그대로 보존합니다.
    const year = value.getFullYear();
    if (year <= 1904) {
      const hours = value.getUTCHours();
      const minutes = value.getUTCMinutes();
      return hours * 60 + minutes;
    } else {
      const hours = value.getHours();
      const minutes = value.getMinutes();
      return hours * 60 + minutes;
    }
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

export interface TimeInterval {
  start: number; // 하루 중 분 단위 (0 ~ 1439)
  end: number;
}

/**
 * 여러 시간 범위(Intervals)들을 시작시간 기준으로 정렬한 뒤, 중첩되거나 맞닿아 있는 영역을 하나로 병합(Union)합니다.
 */
export function mergeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  if (intervals.length === 0) return [];
  
  // start 기준 오름차순 정렬
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged: TimeInterval[] = [sorted[0]];
  
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    const curr = sorted[i];
    
    if (last.end >= curr.start) {
      // 겹치거나 이어지는 경우 병합 (예: 12:00까지 일하고 12:00부터 출장 시작 등)
      last.end = Math.max(last.end, curr.end);
    } else {
      merged.push(curr);
    }
  }
  
  return merged;
}

/**
 * 병합된 실제 근무 시간 구간들에서 소정근무 시간대 [subStart, subEnd]를 차감하여
 * 소정근무 영역을 제외한 순수 연장/조기 초과근무 시간 구간들만 추출합니다.
 */
export function subtractInterval(workIntervals: TimeInterval[], subStart: number, subEnd: number): TimeInterval[] {
  const result: TimeInterval[] = [];
  
  for (const work of workIntervals) {
    // 1. 소정 시작 시간 이전 영역 (조기 출근 초과근무)
    if (work.start < subStart) {
      const earlyEnd = Math.min(work.end, subStart);
      if (work.start < earlyEnd) {
        result.push({ start: work.start, end: earlyEnd });
      }
    }
    
    // 2. 소정 종료 시간 이후 영역 (연장 퇴근 초과근무)
    if (work.end > subEnd) {
      const lateStart = Math.max(work.start, subEnd);
      if (lateStart < work.end) {
        result.push({ start: lateStart, end: work.end });
      }
    }
  }
  
  return result;
}

/**
 * 초과근무 총 시간에 대해 4시간마다 30분씩의 휴게시간을 제외하여 최종 인정 시간을 반환합니다.
 * - 4시간 미만: 공제 없음 (0분)
 * - 4시간 이상 8시간 미만: 30분 공제
 * - 8시간 이상 12시간 미만: 60분 공제
 * - 4시간 단위 누적 계산
 */
export function deductBreakTime(overtimeMinutes: number): number {
  if (overtimeMinutes <= 0) return 0;
  const breakDeduction = Math.floor(overtimeMinutes / 240) * 30;
  return Math.max(0, overtimeMinutes - breakDeduction);
}
