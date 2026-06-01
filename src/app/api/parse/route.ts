import { NextRequest, NextResponse } from 'next/server';
import { parseExcelFile, FileParseResult, classifyCategory } from '@/lib/parser';
import { YearlySummary, MonthlySummary } from '@/lib/exporter';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const files = formData.getAll('files') as File[];

    if (!files || files.length === 0) {
      return NextResponse.json(
        { success: false, error: '업로드된 파일이 없습니다.' },
        { status: 400 }
      );
    }

    const fileResults: FileParseResult[] = [];
    const globalWarnings: string[] = [];

    // 1. 파일별 개별 파싱 진행
    for (const file of files) {
      if (!file.name.endsWith('.xlsx')) {
        fileResults.push({
          filename: file.name,
          year: 0,
          month: 0,
          totalRows: 0,
          processedRows: 0,
          subtotalExcludedRows: 0,
          businessTripExcludedRows: 0,
          cardMissingExcludedRows: 0,
          unknownCategoryExcludedRows: 0,
          duplicateExcludedRows: 0,
          failedRows: 0,
          weekdayMinutes: 0,
          weekendMinutes: 0,
          holidayMinutes: 0,
          totalMinutes: 0,
          warnings: ['지원하지 않는 파일 형식입니다. .xlsx 파일만 업로드할 수 있습니다.'],
          debugRows: []
        });
        continue;
      }

      try {
        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const result = parseExcelFile(buffer, file.name);
        fileResults.push(result);
      } catch (err: any) {
        fileResults.push({
          filename: file.name,
          year: 0,
          month: 0,
          totalRows: 0,
          processedRows: 0,
          subtotalExcludedRows: 0,
          businessTripExcludedRows: 0,
          cardMissingExcludedRows: 0,
          unknownCategoryExcludedRows: 0,
          duplicateExcludedRows: 0,
          failedRows: 0,
          weekdayMinutes: 0,
          weekendMinutes: 0,
          holidayMinutes: 0,
          totalMinutes: 0,
          warnings: [`파싱 실패: ${err.message}`],
          debugRows: []
        });
      }
    }

    // 성공한 파싱 결과 필터링
    const successfulResults = fileResults.filter(r => r.year > 0 && r.month > 0);

    // 1.5. 전체 파일들 간의 글로벌 근무일 중복 필터링 및 병합 처리 (파일 간 중복 제거)
    const globalSeenDates = new Map<string, string>(); // 'YYYY-MM-DD' -> '최초 등록된 파일명'
    let totalDuplicateCount = 0;

    successfulResults.forEach(r => {
      r.debugRows.forEach(dRow => {
        if (dRow.status !== 'success' || !dRow.dateStr) return;

        if (globalSeenDates.has(dRow.dateStr)) {
          // 파일 간 중복 감지!
          const firstFile = globalSeenDates.get(dRow.dateStr)!;
          totalDuplicateCount++;

          // 해당 행의 시간을 파일 합산에서 제외(차감)
          const category = classifyCategory(dRow.category);
          if (category === '평일') {
            r.weekdayMinutes -= dRow.parsedOvertimeMinutes;
          } else if (category === '주말') {
            r.weekendMinutes -= dRow.parsedOvertimeMinutes;
          } else if (category === '휴일') {
            r.holidayMinutes -= dRow.parsedOvertimeMinutes;
          }
          r.totalMinutes -= dRow.parsedOvertimeMinutes;

          // 파일 요약 카운트 보정
          r.processedRows--;
          r.duplicateExcludedRows++;

          // 상세 로그 데이터 상태 보정
          dRow.status = 'excluded_duplicate_date';
          dRow.reason = `다른 업로드 파일('${firstFile}')에 동일 근무일이 이미 존재하여 중복 방지를 위해 제외되었습니다.`;
          dRow.parsedOvertimeMinutes = 0;
        } else {
          // 최초 등장 근무일 등록
          globalSeenDates.set(dRow.dateStr, r.filename);
        }
      });
    });

    if (totalDuplicateCount > 0) {
      globalWarnings.push(
        `업로드된 여러 파일 간에 총 ${totalDuplicateCount}개의 근무일이 중복 감지되었습니다. ` +
        `데이터 정합성을 위해 중복 근무일은 최초 1회만 합산에 반영하고, 나머지는 자동 병합(제외) 처리했습니다. ` +
        `상세 내역은 '파일별 처리 결과 > 행 데이터 보기'에서 조회하실 수 있습니다.`
      );
    }

    // 2. 동일한 연월 중복 업로드 체크 및 경고 생성
    const monthMap = new Map<string, string[]>(); // 'YYYY-MM' -> [filenames]
    successfulResults.forEach(r => {
      const key = `${r.year}-${String(r.month).padStart(2, '0')}`;
      if (!monthMap.has(key)) {
        monthMap.set(key, []);
      }
      monthMap.get(key)!.push(r.filename);
    });

    for (const [key, filenames] of monthMap.entries()) {
      if (filenames.length > 1) {
        const [yrStr, mtStr] = key.split('-');
        globalWarnings.push(
          `${yrStr}년 ${parseInt(mtStr, 10)}월에 해당하는 파일이 여러 개 업로드되었습니다: ${filenames.join(', ')}. ` +
          `해당 연월의 초과근무 시간은 중복 근무일을 제외하고 고유 근무일 기준으로 병합되어 집계됩니다.`
        );
      }
    }

    // 3. 월별 집계 (MonthlySummary) 및 4. 연도별 집계 (YearlySummary) 생성 (개별 행의 dateStr yyyy-mm 기준 집계)
    const monthlyMap = new Map<string, MonthlySummary>();
    const yearlyMap = new Map<number, YearlySummary>();

    successfulResults.forEach(r => {
      r.debugRows.forEach(dRow => {
        // 성공적으로 분석 반영된 행(status === 'success')만 대상으로 집계
        if (dRow.status !== 'success' || !dRow.dateStr) return;

        // 개별 근무일의 날짜 포맷에서 yyyy와 mm 추출 (예: 2025-07-28 -> yyyy=2025, mm=7)
        const dateMatch = dRow.dateStr.match(/^(20\d{2})[-/. ]?(0[1-9]|1[0-2])[-/. ]?([0-2][0-9]|3[01])?/);
        let rowYear = r.year;
        let rowMonth = r.month;

        if (dateMatch) {
          rowYear = parseInt(dateMatch[1], 10);
          rowMonth = parseInt(dateMatch[2], 10);
        }

        const category = classifyCategory(dRow.category);
        const minutes = dRow.parsedOvertimeMinutes;

        // A. 월별 집계 누적
        const mKey = `${rowYear}-${rowMonth}`;
        if (!monthlyMap.has(mKey)) {
          monthlyMap.set(mKey, {
            year: rowYear,
            month: rowMonth,
            weekdayMinutes: 0,
            weekendMinutes: 0,
            holidayMinutes: 0,
            totalMinutes: 0
          });
        }
        const mSummary = monthlyMap.get(mKey)!;

        // B. 연도별 집계 누적
        if (!yearlyMap.has(rowYear)) {
          yearlyMap.set(rowYear, {
            year: rowYear,
            weekdayMinutes: 0,
            weekendMinutes: 0,
            holidayMinutes: 0,
            totalMinutes: 0
          });
        }
        const ySummary = yearlyMap.get(rowYear)!;

        if (category === '평일') {
          mSummary.weekdayMinutes += minutes;
          ySummary.weekdayMinutes += minutes;
        } else if (category === '주말') {
          mSummary.weekendMinutes += minutes;
          ySummary.weekendMinutes += minutes;
        } else if (category === '휴일') {
          mSummary.holidayMinutes += minutes;
          ySummary.holidayMinutes += minutes;
        }

        mSummary.totalMinutes += minutes;
        ySummary.totalMinutes += minutes;
      });
    });

    const monthlySummary = Array.from(monthlyMap.values()).sort((a, b) => {
      if (a.year !== b.year) return a.year - b.year;
      return a.month - b.month;
    });

    const yearlySummary = Array.from(yearlyMap.values()).sort((a, b) => a.year - b.year);

    return NextResponse.json({
      success: true,
      fileResults,
      yearlySummary,
      monthlySummary,
      warnings: globalWarnings
    });

  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: `서버 내부 에러가 발생했습니다: ${error.message}` },
      { status: 500 }
    );
  }
}
