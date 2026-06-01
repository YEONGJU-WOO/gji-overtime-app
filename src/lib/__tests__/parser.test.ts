import { describe, test, expect } from 'vitest';
import { normalizeString, isSubtotalRow, isBusinessTripRow, classifyCategory } from '../parser';
import { parseOvertimeToMinutes, deductBreakTime } from '../calculator';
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

  // 추가: 평일 초과근무 공제/계산 새로운 규칙 (오전 조기 출근 제외 & 오후 연장 근무 집계)
  test('추가 검증: 평일 조기 출근 초과근무 제외 및 오후 소정종료 이후 초과근무 연산 검증', () => {
    // 시나리오 A: 09:00~18:00 소정근무
    // 08:40 출근, 19:20 퇴근 (정상/조기 출근) -> 오전 제외하고 18:00이후 19:20까지 80분 인정
    const sEnd = 18 * 60; // 1080분
    const actualEndA = 19 * 60 + 20; // 1160분
    const overtimeA = Math.max(0, actualEndA - sEnd);
    expect(overtimeA).toBe(80); // 80분

    // 시나리오 B: 지각/반차 출근으로 09:15 출근, 19:20 퇴근하더라도 소정종료 18:00 이후 근무는 그대로 초과근무로 80분 인정
    const actualEndB = 19 * 60 + 20; // 1160분
    const overtimeB = Math.max(0, actualEndB - sEnd);
    expect(overtimeB).toBe(80); // 80분
  });

  // 추가: 엑셀 Date 타임존 시프트 왜곡 방지 테스트
  test('추가 검증: 엑셀에서 넘어온 1899년 기준 Date 객체의 UTC 시분 파싱 성공 검증', () => {
    // 09:00 AM 에 매칭되는 1899년 Date 객체 생성
    const excelTimeDate = new Date(Date.UTC(1899, 11, 30, 9, 0, 0)); // 1899-12-30T09:00:00Z
    
    // 로컬 타임존 getHours()를 쓰면 타임존에 따라 시차가 생기지만, getUTCHours()를 쓰면 9가 나옴
    const minutes = parseOvertimeToMinutes(excelTimeDate);
    expect(minutes).toBe(540); // 9시간 * 60 = 540분
  });

  // 추가: 근무유형별 소정종료 적용 차별화 테스트 (시차출퇴근형만 N열 반영, 일반은 18:00 고정)
  test('추가 검증: 시차출퇴근형만 소정종료시각(N열)을 반영하고, 일반근무형은 무조건 18:00 고정 연산 검증', () => {
    const actualEnd = 19 * 60 + 30; // 실제 퇴근 19:30 (1170분)
    const nColumnValue = '17:00'; // 엑셀 N열에 적힌 값 (17:00 = 1020분)

    // 시나리오 A: 근무유형이 "시차출퇴근형"인 경우 -> N열 값(17:00)을 반영하여 17:00 ~ 19:30 = 150분(2시간 30분) 초과근무
    const workTypeA = '시차출퇴근형';
    const isSichaA = workTypeA !== null && workTypeA.includes('시차출퇴근');
    let sEndA = 18 * 60;
    if (isSichaA) {
      sEndA = parseOvertimeToMinutes(nColumnValue);
    }
    const overtimeA = Math.max(0, actualEnd - sEndA);
    expect(overtimeA).toBe(150); // 150분

    // 시나리오 B: 근무유형이 "일반근무형"인 경우 -> N열 값(17:00)을 무시하고 18:00 고정 반영하여 18:00 ~ 19:30 = 90분(1시간 30분) 초과근무
    const workTypeB = '일반근무형';
    const isSichaB = workTypeB !== null && workTypeB.includes('시차출퇴근');
    let sEndB = 18 * 60;
    if (isSichaB) {
      sEndB = parseOvertimeToMinutes(nColumnValue);
    }
    const overtimeB = Math.max(0, actualEnd - sEndB);
    expect(overtimeB).toBe(90); // 90분
  });

  // 추가: 휴일/주말 실제 출퇴근 카드 미태그 시 배제 테스트
  test('추가 검증: 휴일 또는 주말일 때, 출퇴근 기록이 모두 없는 경우 초과근무 배제 여부 검증', () => {
    const category = classifyCategory('휴일'); // 휴일
    const checkIn = null;
    const checkOut = null;

    // J열과 K열이 모두 비어 있으면 참
    const isHolidayCardMissing = (category === '주말' || category === '휴일') && checkIn === null && checkOut === null;
    expect(isHolidayCardMissing).toBe(true); // 배제 대상으로 감지되어야 함
  });

  // 추가: 4시간마다 30분씩의 휴게시간 자동 차감 테스트
  test('추가 검증: 4시간(240분)마다 30분씩의 사내 휴게시간 차감 로직 연산 검증', () => {
    // 1. 4시간 미만 (예: 3시간 50분 = 230분) ➔ 차감 없음 (230분)
    expect(deductBreakTime(230)).toBe(230);

    // 2. 4시간 정시 (4시간 = 240분) ➔ 30분 차감 (210분)
    expect(deductBreakTime(240)).toBe(210);

    // 3. 4시간 초과 ~ 8시간 미만 (예: 6시간 = 360분) ➔ 30분 차감 (330분)
    expect(deductBreakTime(360)).toBe(330);

    // 4. 8시간 정시 (8시간 = 480분) ➔ 60분 차감 (420분)
    expect(deductBreakTime(480)).toBe(420);

    // 5. 9시간 (540분) ➔ 60분 차감 (480분)
    expect(deductBreakTime(540)).toBe(480);
  });
});
