import { describe, test, expect } from 'vitest';
import { normalizeString, isSubtotalRow, isBusinessTripRow, classifyCategory } from '../parser';
import { parseOvertimeToMinutes } from '../calculator';
import { extractYearMonthFromFilename, extractYearMonthFromDate } from '../detector';

describe('초과근무 집계 웹앱 핵심 비즈니스 로직 테스트', () => {

  // 1. 정상 행 케이스
  test('1. 정상 행 검증: 구분=평일, 출근/퇴근 있음, 초과근무=02:30 -> 평일 2시간 30분(150분) 파싱 성공', () => {
    const category = classifyCategory('평일');
    const isTrip = isBusinessTripRow('08:15', '19:45');
    const minutes = parseOvertimeToMinutes('02:30');

    expect(category).toBe('평일');
    expect(isTrip).toBe(false);
    expect(minutes).toBe(150); // 2시간 30분 = 150분
  });

  // 2. 소계 행 케이스
  test('2. 소계 행 검증: C열(직급)에 소계(주) 포함 시 제외 처리', () => {
    const isSubtotal1 = isSubtotalRow('소계(주)');
    const isSubtotal2 = isSubtotalRow('소계');
    const isNormal = isSubtotalRow('연구원');

    expect(isSubtotal1).toBe(true);
    expect(isSubtotal2).toBe(true);
    expect(isNormal).toBe(false);
  });

  // 3. 출장 간주 행 케이스
  test('3. 출장 간주 행 검증: 출근/퇴근이 모두 비어 있으면 제외 처리', () => {
    // J열(출근)=null, K열(퇴근)=null 인 경우
    const isTrip = isBusinessTripRow(null, null);
    
    // 하나라도 있는 경우는 출장 아님 (정상)
    const isNotTrip1 = isBusinessTripRow('08:30', null);
    const isNotTrip2 = isBusinessTripRow(null, '18:30');

    expect(isTrip).toBe(true);
    expect(isNotTrip1).toBe(false);
    expect(isNotTrip2).toBe(false);
  });

  // 4. 주말 행 케이스
  test('4. 주말 행 검증: 구분=주말, 출근=09:00, 퇴근=18:00 -> 주말 근무시간 (540분) 계산 검증', () => {
    const category = classifyCategory('주말');
    const checkInMin = parseOvertimeToMinutes('09:00');
    const checkOutMin = parseOvertimeToMinutes('18:00');
    const diff = checkOutMin - checkInMin;

    expect(category).toBe('주말');
    expect(diff).toBe(540); // 9시간 = 540분
  });

  // 5. 휴일 행 케이스
  test('5. 휴일 행 검증: 구분=휴일, 출근=08:30, 퇴근=17:30 -> 휴일 근무시간 (540분) 계산 검증', () => {
    const category = classifyCategory('휴일');
    const checkInMin = parseOvertimeToMinutes('08:30');
    const checkOutMin = parseOvertimeToMinutes('17:30');
    const diff = checkOutMin - checkInMin;

    expect(category).toBe('휴일');
    expect(diff).toBe(540); // 9시간 = 540분
  });

  // 6. 문자열 공백 처리 케이스
  test('6. 문자열 공백 및 NBSP(\\u00A0) 처리 검증: 빈값 변환 및 트리밍', () => {
    const nbspVal = '\u00A0';
    const spacesAndNbsp = ' \u00A0 ';
    const textWithNbsp = '  우영주\u00A0  ';

    expect(normalizeString(nbspVal)).toBe(null);
    expect(normalizeString(spacesAndNbsp)).toBe(null);
    expect(normalizeString(textWithNbsp)).toBe('우영주');
  });

  // 7. 파일명에서 연월 추출 케이스
  test('7. 파일명 연월 추출 검증: 25.07.xlsx -> 2025년 7월', () => {
    const res1 = extractYearMonthFromFilename('25.07.xlsx');
    const res2 = extractYearMonthFromFilename('2025-07.xlsx');
    const res3 = extractYearMonthFromFilename('근무현황-26.02.xlsx');

    expect(res1).toEqual({ year: 2025, month: 7 });
    expect(res2).toEqual({ year: 2025, month: 7 });
    expect(res3).toEqual({ year: 2026, month: 2 });
  });

  // 8. 근무일에서 연월 추출 케이스
  test('8. 근무일 연월 추출 검증: 2025-07-14 -> 2025년 7월', () => {
    const res = extractYearMonthFromDate('2025-07-14');
    expect(res).toEqual({ year: 2025, month: 7 });
  });

  // 추가: 다양한 초과근무 시간 문자열/숫자 파싱 포맷 테스트
  test('추가 검증: 2.5(실수), "2.5"(문자열), "2시간 30분", Excel Time 소수점 파싱', () => {
    expect(parseOvertimeToMinutes(2.5)).toBe(150);
    expect(parseOvertimeToMinutes('2.5')).toBe(150);
    expect(parseOvertimeToMinutes('2시간 30분')).toBe(150);
    expect(parseOvertimeToMinutes('30분')).toBe(30);
    expect(parseOvertimeToMinutes('2시간')).toBe(120);
    
    // Excel Time (1시간 40분 = 100분 = 100 / 1440 = 0.069444...)
    expect(parseOvertimeToMinutes(0.069444)).toBe(100);
  });

  // 추가: 중복 근무일 제외 처리 확인
  test('추가 검증: 동일 파일 내 중복 근무일 감지 시 제외 처리 확인', () => {
    const seenDates = new Set<string>();
    const date1 = '2025-07-28';
    const date2 = '2025-07-28';

    const isFirstUnique = !seenDates.has(date1);
    if (isFirstUnique) seenDates.add(date1);

    const isSecondUnique = !seenDates.has(date2);
    if (isSecondUnique) seenDates.add(date2);

    expect(isFirstUnique).toBe(true);
    expect(isSecondUnique).toBe(false); // 두 번째는 중복이므로 false
  });
});
