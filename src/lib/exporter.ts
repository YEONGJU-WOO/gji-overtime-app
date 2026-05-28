import { formatMinutesToDecimal, formatMinutesToHHMM } from './calculator';

export interface YearlySummary {
  year: number;
  weekdayMinutes: number;
  weekendMinutes: number;
  holidayMinutes: number;
  totalMinutes: number;
}

export interface MonthlySummary {
  year: number;
  month: number;
  weekdayMinutes: number;
  weekendMinutes: number;
  holidayMinutes: number;
  totalMinutes: number;
}

/**
 * 데이터를 CSV 문자열로 변환합니다. (Excel 한글 호환을 위해 BOM 포함)
 */
export function exportToCSV(
  yearlyData: YearlySummary[],
  monthlyData: MonthlySummary[],
  formatType: 'hhmm' | 'decimal' = 'hhmm'
): string {
  const lines: string[] = [];

  const formatter = (minutes: number) => {
    return formatType === 'hhmm' ? formatMinutesToHHMM(minutes) : formatMinutesToDecimal(minutes).toString();
  };

  // 1. 연도별 요약 테이블 작성
  lines.push('=== 연도별 요약 ===');
  lines.push('연도,평일 초과근무,주말 초과근무,휴일 초과근무,총합');
  
  yearlyData.forEach(item => {
    lines.push(
      `${item.year}년,` +
      `"${formatter(item.weekdayMinutes)}",` +
      `"${formatter(item.weekendMinutes)}",` +
      `"${formatter(item.holidayMinutes)}",` +
      `"${formatter(item.totalMinutes)}"`
    );
  });

  lines.push(''); // 공백 라인

  // 2. 월별 상세 테이블 작성
  lines.push('=== 월별 상세 ===');
  lines.push('연도,월,평일 초과근무,주말 초과근무,휴일 초과근무,총합');

  monthlyData.forEach(item => {
    lines.push(
      `${item.year}년,` +
      `${item.month}월,` +
      `"${formatter(item.weekdayMinutes)}",` +
      `"${formatter(item.weekendMinutes)}",` +
      `"${formatter(item.holidayMinutes)}",` +
      `"${formatter(item.totalMinutes)}"`
    );
  });

  // UTF-8 BOM (\uFEFF)을 포함하여 반환 (한글 깨짐 방지)
  return '\uFEFF' + lines.join('\n');
}
