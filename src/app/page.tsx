'use client';

import React, { useState, useMemo, useEffect } from 'react';
import styles from './page.module.css';
import { formatMinutesToHHMM, formatMinutesToDecimal } from '@/lib/calculator';
import { exportToCSV, YearlySummary, MonthlySummary } from '@/lib/exporter';
import { FileParseResult, RowDebugInfo } from '@/lib/parser';

export default function OvertimeDashboard() {
  // 테마 상태 (기본 dark)
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  
  // 데이터 상태
  const [fileResults, setFileResults] = useState<FileParseResult[]>([]);
  const [yearlySummary, setYearlySummary] = useState<YearlySummary[]>([]);
  const [monthlySummary, setMonthlySummary] = useState<MonthlySummary[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  
  // UI 상태
  const [activeTab, setActiveTab] = useState<'yearly' | 'monthly' | 'files'>('yearly');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [formatType, setFormatType] = useState<'hhmm' | 'decimal'>('hhmm');
  const [debugFileIdx, setDebugFileIdx] = useState<number | null>(null);
  
  // 정렬 상태
  const [sortConfig, setSortConfig] = useState<{
    tab: 'yearly' | 'monthly' | 'files';
    key: string;
    direction: 'asc' | 'desc';
  }>({
    tab: 'yearly',
    key: 'year',
    direction: 'desc'
  });

  // 시스템 다크모드/라이트모드 제어
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => (prev === 'light' ? 'dark' : 'light'));
  };

  // 시간 포맷 변환 헬퍼
  const formatTime = (minutes: number) => {
    if (formatType === 'hhmm') {
      return formatMinutesToHHMM(minutes);
    } else {
      return `${formatMinutesToDecimal(minutes)}시간`;
    }
  };

  // 파일 업로드 처리
  const handleFilesUpload = async (uploadedFiles: FileList) => {
    setIsLoading(true);
    setWarnings([]);
    
    const formData = new FormData();
    for (let i = 0; i < uploadedFiles.length; i++) {
      formData.append('files', uploadedFiles[i]);
    }

    try {
      const response = await fetch('/api/parse', {
        method: 'POST',
        body: formData
      });

      const data = await response.json();
      if (data.success) {
        setFileResults(data.fileResults);
        setYearlySummary(data.yearlySummary);
        setMonthlySummary(data.monthlySummary);
        setWarnings(data.warnings || []);
        
        // 데이터가 있는 경우 활성 탭 결정
        if (data.yearlySummary.length > 0) {
          setActiveTab('yearly');
        }
      } else {
        alert(`분석 실패: ${data.error}`);
      }
    } catch (err: any) {
      alert(`서버 요청 중 오류가 발생했습니다: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 드래그앤드롭 이벤트 핸들러
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesUpload(e.dataTransfer.files);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      handleFilesUpload(e.target.files);
    }
  };

  // 정렬 핸들러
  const requestSort = (tab: 'yearly' | 'monthly' | 'files', key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.tab === tab && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ tab, key, direction });
  };

  // 1. 정렬된 연도별 요약
  const sortedYearlySummary = useMemo(() => {
    const data = [...yearlySummary];
    if (sortConfig.tab !== 'yearly') return data;
    
    data.sort((a: any, b: any) => {
      if (a[sortConfig.key] < b[sortConfig.key]) return sortConfig.direction === 'asc' ? -1 : 1;
      if (a[sortConfig.key] > b[sortConfig.key]) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return data;
  }, [yearlySummary, sortConfig]);

  // 2. 정렬된 월별 상세
  const sortedMonthlySummary = useMemo(() => {
    const data = [...monthlySummary];
    if (sortConfig.tab !== 'monthly') return data;

    data.sort((a: any, b: any) => {
      // 연월 특수 정렬 키 처리
      if (sortConfig.key === 'year-month') {
        const aVal = a.year * 100 + a.month;
        const bVal = b.year * 100 + b.month;
        return sortConfig.direction === 'asc' ? aVal - bVal : bVal - aVal;
      }
      if (a[sortConfig.key] < b[sortConfig.key]) return sortConfig.direction === 'asc' ? -1 : 1;
      if (a[sortConfig.key] > b[sortConfig.key]) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return data;
  }, [monthlySummary, sortConfig]);

  // 3. 정렬된 파일별 상세
  const sortedFileResults = useMemo(() => {
    const data = [...fileResults];
    if (sortConfig.tab !== 'files') return data;

    data.sort((a: any, b: any) => {
      if (sortConfig.key === 'year-month') {
        const aVal = a.year * 100 + a.month;
        const bVal = b.year * 100 + b.month;
        return sortConfig.direction === 'asc' ? aVal - bVal : bVal - aVal;
      }
      if (a[sortConfig.key] < b[sortConfig.key]) return sortConfig.direction === 'asc' ? -1 : 1;
      if (a[sortConfig.key] > b[sortConfig.key]) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
    return data;
  }, [fileResults, sortConfig]);

  // CSV 다운로드 구현
  const handleCSVDownload = () => {
    if (yearlySummary.length === 0 && monthlySummary.length === 0) {
      alert('다운로드할 집계 데이터가 없습니다. 먼저 엑셀 파일을 업로드해주세요.');
      return;
    }
    const csvContent = exportToCSV(yearlySummary, monthlySummary, formatType);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    
    const timeLabel = formatType === 'hhmm' ? '시분포맷' : '소수포맷';
    link.setAttribute('download', `초과근무_집계결과_${timeLabel}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // 정렬 아이콘 렌더링
  const renderSortIcon = (tab: 'yearly' | 'monthly' | 'files', key: string) => {
    if (sortConfig.tab !== tab || sortConfig.key !== key) {
      return <span className={styles.sortIcon}>↕</span>;
    }
    return sortConfig.direction === 'asc' ? (
      <span className={styles.sortIcon}>▲</span>
    ) : (
      <span className={styles.sortIcon}>▼</span>
    );
  };

  // 파싱 실패 파일 수 계산
  const failedFilesCount = useMemo(() => {
    return fileResults.filter(r => r.year === 0 && r.warnings.length > 0).length;
  }, [fileResults]);

  return (
    <div className={styles.container}>
      {/* 1. 헤더 */}
      <header className={styles.header}>
        <div className={styles.titleArea}>
          <h1 className={styles.title}>Overtime Hub</h1>
          <p className={styles.subtitle}>초과근무 연도별 · 월별 스마트 집계 대시보드</p>
        </div>
        <button className={styles.themeToggle} onClick={toggleTheme}>
          {theme === 'light' ? '🌙 Dark Mode' : '☀️ Light Mode'}
        </button>
      </header>

      {/* 2. 드래그앤드롭 업로더 */}
      <section className={styles.card}>
        <div 
          className={`${styles.uploadArea} ${dragActive ? styles.uploadAreaActive : ''}`}
          onDragEnter={handleDrag}
          onDragOver={handleDrag}
          onDragLeave={handleDrag}
          onDrop={handleDrop}
          onClick={() => document.getElementById('excel-file-input')?.click()}
        >
          <input 
            type="file" 
            id="excel-file-input" 
            multiple 
            accept=".xlsx"
            style={{ display: 'none' }}
            onChange={handleFileInputChange}
          />
          <div className={styles.uploadIcon}>📥</div>
          <p className={styles.uploadText}>근무현황 엑셀 파일(.xlsx)을 드래그하여 놓거나 클릭하여 선택하세요</p>
          <p className={styles.uploadSubtext}>여러 개 파일 동시 업로드 가능 (2024년 ~ 2026년 근무 데이터 지원)</p>
        </div>

        {/* 로딩 표시 */}
        {isLoading && (
          <div className={styles.loaderContainer}>
            <div className={styles.spinner}></div>
            <p className={styles.loadingText}>엑셀 시트 2단 헤더 및 셀 데이터를 파싱 분석 중입니다...</p>
          </div>
        )}
      </section>

      {/* 중복 월 경고 노티스 */}
      {warnings.length > 0 && (
        <section className={`${styles.alert} ${styles.alertWarning}`}>
          <div className={styles.alertTitle}>
            ⚠️ 동일 연월 파일 중복 경고
          </div>
          <div className={styles.alertContent}>
            <ul className={styles.alertList}>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* 3. 분석 결과 섹션 */}
      {fileResults.length > 0 && (
        <>
          {/* 수치 요약 대형 카드 그리드 (연도별 총합이 존재할 때 누계 표시) */}
          <section className={styles.summaryGrid}>
            <div className={`${styles.statCard} ${styles.weekday}`}>
              <span className={styles.statLabel}>총 평일 초과근무</span>
              <span className={styles.statValue}>
                {formatTime(yearlySummary.reduce((acc, curr) => acc + curr.weekdayMinutes, 0))}
              </span>
              <span className={styles.statSubvalue}>전체 업로드 파일 누계</span>
            </div>
            <div className={`${styles.statCard} ${styles.weekend}`}>
              <span className={styles.statLabel}>총 주말 초과근무</span>
              <span className={styles.statValue}>
                {formatTime(yearlySummary.reduce((acc, curr) => acc + curr.weekendMinutes, 0))}
              </span>
              <span className={styles.statSubvalue}>주말 근무시간 합산</span>
            </div>
            <div className={`${styles.statCard} ${styles.holiday}`}>
              <span className={styles.statLabel}>총 휴일 초과근무</span>
              <span className={styles.statValue}>
                {formatTime(yearlySummary.reduce((acc, curr) => acc + curr.holidayMinutes, 0))}
              </span>
              <span className={styles.statSubvalue}>법정 공휴일 근무 합산</span>
            </div>
            <div className={`${styles.statCard} ${styles.total}`}>
              <span className={styles.statLabel}>총 초과근무 합계</span>
              <span className={styles.statValue}>
                {formatTime(yearlySummary.reduce((acc, curr) => acc + curr.totalMinutes, 0))}
              </span>
              <span className={styles.statSubvalue}>총 파싱 반영 완료 시간</span>
            </div>
          </section>

          {/* 탭 네비게이션 및 컨트롤러 */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
            <div className={styles.tabs}>
              <button 
                className={`${styles.tab} ${activeTab === 'yearly' ? styles.tabActive : ''}`}
                onClick={() => setActiveTab('yearly')}
              >
                📅 연도별 요약
              </button>
              <button 
                className={`${styles.tab} ${activeTab === 'monthly' ? styles.tabActive : ''}`}
                onClick={() => setActiveTab('monthly')}
              >
                📊 월별 상세
              </button>
              <button 
                className={`${styles.tab} ${activeTab === 'files' ? styles.tabActive : ''}`}
                onClick={() => setActiveTab('files')}
              >
                📂 파일별 처리 결과
                {failedFilesCount > 0 && <span style={{ color: 'var(--error)', marginLeft: '4px' }}>({failedFilesCount}건 오류)</span>}
              </button>
            </div>

            <div className={styles.btnGroup}>
              {/* 시간 포맷 스위치 */}
              <label className={styles.toggleLabel}>
                <span>HH:MM 포맷</span>
                <input 
                  type="checkbox" 
                  className={styles.toggleSwitch} 
                  checked={formatType === 'decimal'}
                  onChange={(e) => setFormatType(e.target.checked ? 'decimal' : 'hhmm')}
                />
                <span>소수점 시간</span>
              </label>

              <button className={`${styles.btn} ${styles.btnPrimary}`} onClick={handleCSVDownload}>
                📥 CSV 다운로드
              </button>
            </div>
          </div>

          {/* 테이블 카드 영역 */}
          <section className={styles.card} style={{ padding: '24px' }}>
            {/* 3-1. 연도별 요약 탭 */}
            {activeTab === 'yearly' && (
              <div>
                <div className={styles.tableControls}>
                  <span className={styles.subtitle}>각 연도별 평일, 주말, 휴일의 초과근무 총합 요약입니다. (컬럼명을 누르면 정렬됩니다)</span>
                </div>
                <div className={styles.tableContainer}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th className={styles.th} onClick={() => requestSort('yearly', 'year')}>
                          연도 {renderSortIcon('yearly', 'year')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('yearly', 'weekdayMinutes')}>
                          평일 초과근무 합계 {renderSortIcon('yearly', 'weekdayMinutes')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('yearly', 'weekendMinutes')}>
                          주말 초과근무 합계 {renderSortIcon('yearly', 'weekendMinutes')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('yearly', 'holidayMinutes')}>
                          휴일 초과근무 합계 {renderSortIcon('yearly', 'holidayMinutes')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('yearly', 'totalMinutes')}>
                          총합 {renderSortIcon('yearly', 'totalMinutes')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedYearlySummary.map((row) => (
                        <tr key={row.year} className={styles.tr}>
                          <td className={styles.td} style={{ fontWeight: '700' }}>{row.year}년</td>
                          <td className={styles.td}>{formatTime(row.weekdayMinutes)}</td>
                          <td className={styles.td}>{formatTime(row.weekendMinutes)}</td>
                          <td className={styles.td}>{formatTime(row.holidayMinutes)}</td>
                          <td className={styles.td} style={{ color: 'var(--primary)', fontWeight: '700' }}>
                            {formatTime(row.totalMinutes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 3-2. 월별 상세 탭 */}
            {activeTab === 'monthly' && (
              <div>
                <div className={styles.tableControls}>
                  <span className={styles.subtitle}>월 단위로 상세화된 초과근무 집계 정보입니다.</span>
                </div>
                <div className={styles.tableContainer}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th className={styles.th} onClick={() => requestSort('monthly', 'year-month')}>
                          연월 {renderSortIcon('monthly', 'year-month')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('monthly', 'weekdayMinutes')}>
                          평일 초과근무 합계 {renderSortIcon('monthly', 'weekdayMinutes')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('monthly', 'weekendMinutes')}>
                          주말 초과근무 합계 {renderSortIcon('monthly', 'weekendMinutes')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('monthly', 'holidayMinutes')}>
                          휴일 초과근무 합계 {renderSortIcon('monthly', 'holidayMinutes')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('monthly', 'totalMinutes')}>
                          총합 {renderSortIcon('monthly', 'totalMinutes')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedMonthlySummary.map((row) => (
                        <tr key={`${row.year}-${row.month}`} className={styles.tr}>
                          <td className={styles.td} style={{ fontWeight: '700' }}>{row.year}년 {row.month}월</td>
                          <td className={styles.td}>{formatTime(row.weekdayMinutes)}</td>
                          <td className={styles.td}>{formatTime(row.weekendMinutes)}</td>
                          <td className={styles.td}>{formatTime(row.holidayMinutes)}</td>
                          <td className={styles.td} style={{ color: 'var(--primary)', fontWeight: '700' }}>
                            {formatTime(row.totalMinutes)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 3-3. 파일별 처리 결과 탭 */}
            {activeTab === 'files' && (
              <div>
                <div className={styles.tableControls}>
                  <span className={styles.subtitle}>각 파일의 파싱 성공/실패 여부, 판별된 연월 및 행 단위 제외 통계입니다.</span>
                </div>
                <div className={styles.tableContainer}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th className={styles.th} onClick={() => requestSort('files', 'filename')}>
                          파일명 {renderSortIcon('files', 'filename')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'year-month')}>
                          판별 연월 {renderSortIcon('files', 'year-month')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'totalRows')}>
                          전체 행 {renderSortIcon('files', 'totalRows')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'processedRows')}>
                          반영 행 {renderSortIcon('files', 'processedRows')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'subtotalExcludedRows')}>
                          소계제외 {renderSortIcon('files', 'subtotalExcludedRows')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'businessTripExcludedRows')}>
                          출장제외 {renderSortIcon('files', 'businessTripExcludedRows')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'cardMissingExcludedRows')}>
                          미태그제외 {renderSortIcon('files', 'cardMissingExcludedRows')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'duplicateExcludedRows')}>
                          중복제외 {renderSortIcon('files', 'duplicateExcludedRows')}
                        </th>
                        <th className={styles.th} onClick={() => requestSort('files', 'totalMinutes')}>
                          총 합산시간 {renderSortIcon('files', 'totalMinutes')}
                        </th>
                        <th className={styles.th}>디버그 / 로그</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sortedFileResults.map((row, idx) => {
                        const isFailed = row.year === 0;
                        return (
                          <tr key={idx} className={styles.tr}>
                            <td className={styles.td} style={{ fontWeight: '600' }}>
                              {row.filename}
                            </td>
                            <td className={styles.td}>
                              {isFailed ? (
                                <span className={styles.badgeError}>판별불가</span>
                              ) : (
                                `${row.year}년 ${row.month}월`
                              )}
                            </td>
                            <td className={styles.td}>{row.totalRows}</td>
                            <td className={styles.td} style={{ color: 'var(--success)', fontWeight: '600' }}>
                              {row.processedRows}
                            </td>
                            <td className={styles.td}>{row.subtotalExcludedRows}</td>
                            <td className={styles.td}>{row.businessTripExcludedRows}</td>
                            <td className={styles.td}>{row.cardMissingExcludedRows}</td>
                            <td className={styles.td}>{row.duplicateExcludedRows}</td>
                            <td className={styles.td} style={{ fontWeight: '600' }}>
                              {formatTime(row.totalMinutes)}
                            </td>
                            <td className={styles.td}>
                              {isFailed ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <span className={styles.errorText}>⚠️ 파싱 에러</span>
                                  <span style={{ fontSize: '0.75rem', color: 'var(--error)' }}>
                                    {row.warnings[0] || '에러 알 수 없음'}
                                  </span>
                                </div>
                              ) : (
                                <button 
                                  className={styles.btn} 
                                  style={{ padding: '4px 10px', borderRadius: '4px' }}
                                  onClick={() => setDebugFileIdx(idx)}
                                >
                                  🔍 행 데이터 보기
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}

      {/* 4. 디버그 모달 (행별 상세 분석 뷰어) */}
      {debugFileIdx !== null && fileResults[debugFileIdx] && (
        <div className={styles.modalOverlay} onClick={() => setDebugFileIdx(null)}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div>
                <h3 className={styles.modalTitle}>📄 {fileResults[debugFileIdx].filename} 상세 행 분석 로그</h3>
                <span className={styles.subtitle} style={{ fontSize: '0.85rem' }}>
                  판별된 대상 연월: {fileResults[debugFileIdx].year}년 {fileResults[debugFileIdx].month}월
                </span>
              </div>
              <button className={styles.closeBtn} onClick={() => setDebugFileIdx(null)}>×</button>
            </div>
            
            <div className={styles.modalBody}>
              {/* 요약 */}
              <div className={styles.debugStats}>
                <span className={`${styles.badge} ${styles.badgeInfo}`}>
                  전체 분석 행: {fileResults[debugFileIdx].totalRows}개
                </span>
                <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                  정상 반영 행: {fileResults[debugFileIdx].processedRows}개
                </span>
                <span className={`${styles.badge} ${styles.badgeWarning}`}>
                  제외된 소계: {fileResults[debugFileIdx].subtotalExcludedRows}개
                </span>
                <span className={`${styles.badge} ${styles.badgeWarning}`}>
                  제외된 출장: {fileResults[debugFileIdx].businessTripExcludedRows}개
                </span>
                <span className={`${styles.badge} ${styles.badgeWarning}`} style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', color: 'rgb(239, 68, 68)' }}>
                  카드 미태그 제외: {fileResults[debugFileIdx].cardMissingExcludedRows}개
                </span>
                <span className={`${styles.badge} ${styles.badgeWarning}`}>
                  제외된 중복일: {fileResults[debugFileIdx].duplicateExcludedRows}개
                </span>
                {fileResults[debugFileIdx].unknownCategoryExcludedRows > 0 && (
                  <span className={`${styles.badge} ${styles.badgeError}`}>
                    잘못된 구분 행: {fileResults[debugFileIdx].unknownCategoryExcludedRows}개
                  </span>
                )}
                {fileResults[debugFileIdx].failedRows > 0 && (
                  <span className={`${styles.badge} ${styles.badgeError}`}>
                    파싱 에러: {fileResults[debugFileIdx].failedRows}개
                  </span>
                )}
              </div>

              {/* 테이블 */}
              <div className={styles.tableContainer} style={{ maxHeight: '55vh' }}>
                <table className={styles.table}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                    <tr>
                      <th className={styles.th}>행 번호</th>
                      <th className={styles.th}>근무일</th>
                      <th className={styles.th}>요일</th>
                      <th className={styles.th}>구분</th>
                      <th className={styles.th}>출근</th>
                      <th className={styles.th}>퇴근</th>
                      <th className={styles.th}>초과근무(원문)</th>
                      <th className={styles.th}>파싱 결과(분)</th>
                      <th className={styles.th}>상태 및 제외 사유</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fileResults[debugFileIdx].debugRows.map((dRow: RowDebugInfo) => (
                      <tr key={dRow.rowNum} className={styles.tr}>
                        <td className={styles.td} style={{ fontWeight: 'bold' }}>{dRow.rowNum}행</td>
                        <td className={styles.td}>{dRow.dateStr || '-'}</td>
                        <td className={styles.td}>{dRow.dayOfWeek || '-'}</td>
                        <td className={styles.td}>{dRow.category || '-'}</td>
                        <td className={styles.td}>{dRow.checkIn || '-'}</td>
                        <td className={styles.td}>{dRow.checkOut || '-'}</td>
                        <td className={styles.td}>{String(dRow.rawOvertime ?? '-')}</td>
                        <td className={styles.td}>
                          {dRow.parsedOvertimeMinutes > 0 ? (
                            <span style={{ fontWeight: '600', color: 'var(--primary)' }}>
                              {formatTime(dRow.parsedOvertimeMinutes)} ({dRow.parsedOvertimeMinutes}분)
                            </span>
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className={styles.td}>
                          {dRow.status === 'success' && (
                            <span className={`${styles.badge} ${styles.badgeSuccess}`}>정상 반영</span>
                          )}
                          {dRow.status === 'excluded_subtotal' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className={`${styles.badge} ${styles.badgeWarning}`}>소계 행 제외</span>
                              <span style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>{dRow.reason}</span>
                            </div>
                          )}
                          {dRow.status === 'excluded_business_trip' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className={`${styles.badge} ${styles.badgeWarning}`}>출장 간주 제외</span>
                              <span style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>{dRow.reason}</span>
                            </div>
                          )}
                          {dRow.status === 'excluded_card_missing' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className={`${styles.badge} ${styles.badgeWarning}`} style={{ backgroundColor: 'rgba(239, 68, 68, 0.15)', color: 'rgb(239, 68, 68)' }}>카드 미태그 제외</span>
                              <span style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>{dRow.reason}</span>
                            </div>
                          )}
                          {dRow.status === 'excluded_duplicate_date' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className={`${styles.badge} ${styles.badgeWarning}`}>중복 근무일 제외</span>
                              <span style={{ fontSize: '0.7rem', color: 'var(--muted)' }}>{dRow.reason}</span>
                            </div>
                          )}
                          {dRow.status === 'excluded_unknown_category' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className={`${styles.badge} ${styles.badgeError}`}>구분 에러 제외</span>
                              <span style={{ fontSize: '0.7rem', color: 'var(--error)' }}>{dRow.reason}</span>
                            </div>
                          )}
                          {dRow.status === 'failed_parsing' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className={`${styles.badge} ${styles.badgeError}`}>파싱 에러 제외</span>
                              <span style={{ fontSize: '0.7rem', color: 'var(--error)' }}>{dRow.reason}</span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
