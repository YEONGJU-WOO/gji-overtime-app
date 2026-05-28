import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "초과근무 집계 대시보드 - Overtime Hub",
  description: "연도별, 월별, 구분별 초과근무 시간을 엑셀 업로드만으로 간편하고 안전하게 자동 집계하는 프리미엄 스마트 대시보드",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
