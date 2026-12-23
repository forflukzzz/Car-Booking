import { useEffect, useRef, useState } from "react";
import "./history.css";

export type BorrowStatus = "in-use" | "reserved" | "returned" | "cancelled";
export type BorrowRecord = {
  id: number;
  date: string;
  startTime?: string;
  endTime?: string;
  reservedAt?: string;
  borrowedAt?: string;
  returnedAt?: string;
  returnedBy?: string;
  plate: string;
  model: string;
  requester: string;
  requesterUid?: string;
  carId?: number;
  image?: string;
  purpose: string;
  mileage: string;
  startMileage?: string;
  endMileage?: string;
  returnDate: string;
  distance: string;
  status: BorrowStatus;
  issueReport?: string;
};

const borrowStatusLabels: Record<BorrowStatus, string> = {
  "in-use": "กำลังใช้งาน",
  reserved: "จองแล้ว",
  returned: "คืนรถสำเร็จ",
  cancelled: "ยกเลิกแล้ว",
};

type HistoryProps = {
  onNewRequest: () => void;
  onReturn: (record: BorrowRecord) => void;
  onCancelReservation: (id: number) => void;
  records: BorrowRecord[];
  storageError: string | null;
  userUid?: string;
  userName?: string;
  isAdmin?: boolean;
  canViewIssueReports?: boolean;
};

export default function History({ onNewRequest, onReturn, onCancelReservation, records, storageError, userUid, userName, isAdmin = false, canViewIssueReports = false }: HistoryProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("");
  const [pendingCancellation, setPendingCancellation] = useState<BorrowRecord | null>(null);
  const [selectedReport, setSelectedReport] = useState<BorrowRecord | null>(null);
  const touchGestureRef = useRef({ x: 0, y: 0, axis: null as "x" | "y" | null });
  useEffect(() => {
    if (!selectedReport) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedReport(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedReport]);
  const isRecordOwner = (record: BorrowRecord) => {
    if (!userUid) return false;
    const normalizedUserUid = userUid.trim().toLocaleLowerCase();
    const embeddedUid = record.requester.match(/\(UID:\s*([^)]+)\)\s*$/i)?.[1]?.trim();
    const recordUid = (record.requesterUid || embeddedUid || "").trim().toLocaleLowerCase();
    if (recordUid) return recordUid === normalizedUserUid;
    const requesterName = record.requester.replace(/\s*\(UID:\s*[^)]+\)\s*$/i, "").trim().toLocaleLowerCase();
    return Boolean(userName?.trim() && requesterName === userName.trim().toLocaleLowerCase());
  };
  const visibleRecords = records;
  const counts = {
    inUse: visibleRecords.filter((record) => record.status === "in-use").length,
    reserved: visibleRecords.filter((record) => record.status === "reserved").length,
    cancelled: visibleRecords.filter((record) => record.status === "cancelled").length,
    returned: visibleRecords.filter((record) => record.status === "returned").length,
  };
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
  const normalizedRecords = visibleRecords.map((record) => {
    const match = record.requester.match(/^(.*?)\s*\(UID:\s*(.*?)\)$/);
    return match ? { ...record, requester: match[1], requesterUid: record.requesterUid || match[2] } : record;
  });
  const getRecordMonth = (dateValue: string) => {
    const isoDate = dateValue.match(/^\d{4}-(\d{2})-\d{2}$/);
    const slashDate = dateValue.match(/^\d{1,2}\/(\d{1,2})\//);
    return isoDate?.[1] || (slashDate ? slashDate[1].padStart(2, "0") : "");
  };
  const formatHistoryDate = (dateValue: string) => {
    const isoDate = dateValue.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/);
    if (isoDate) return `${isoDate[3].padStart(2, "0")}/${isoDate[2].padStart(2, "0")}/${String(Number(isoDate[1]) + 543)}`;

    const slashDate = dateValue.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s|$)/);
    if (slashDate) {
      const rawYear = Number(slashDate[3]);
      const year = slashDate[3].length === 2 ? 2500 + rawYear - 543 : rawYear;
      return `${slashDate[1].padStart(2, "0")}/${slashDate[2].padStart(2, "0")}/${String(year < 2400 ? year + 543 : year)}`;
    }

    return dateValue;
  };
  const formatHistoryTime = (dateTimeValue?: string) => {
    if (!dateTimeValue) return "";
    if (/^\d{1,2}:\d{2}/.test(dateTimeValue)) return dateTimeValue.slice(0, 5).replace(":", ".");
    const parsed = new Date(dateTimeValue);
    if (Number.isNaN(parsed.getTime())) return dateTimeValue;
    return parsed.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false }).replace(":", ".");
  };
  const getBorrowDisplayTime = (record: BorrowRecord) => formatHistoryTime(record.startTime || record.borrowedAt || record.reservedAt);
  const getReturnDisplayTime = (record: BorrowRecord) => formatHistoryTime(record.returnedAt || record.returnDate.match(/(?:\s|T)(\d{1,2}:\d{2})/)?.[1]);
  const availableMonths = [...new Set(normalizedRecords.map((record) => getRecordMonth(record.date)).filter(Boolean))]
    .sort((first, second) => Number(second) - Number(first));
  const filteredRecords = normalizedRecords.filter((record) => (!selectedMonth || getRecordMonth(record.date) === selectedMonth) && [
    record.date,
    record.plate,
    record.model,
    record.requester,
    record.requesterUid || "",
    record.returnedBy || "",
    record.purpose,
    record.issueReport || "",
    record.startMileage || record.mileage,
    record.returnDate,
    record.endMileage || "",
    record.distance,
    borrowStatusLabels[record.status],
  ].some((value) => value.toLocaleLowerCase().includes(normalizedQuery)));
  const exportToExcel = () => {
    const csvRows = [
      ["วันที่ยืม", "ทะเบียนรถ", "รุ่นรถ", "ชื่อผู้ใช้", "UID", "วัตถุประสงค์", "เลขไมล์ก่อนใช้", "วันที่คืน", "คืนโดย", "เลขไมล์หลังใช้", "ระยะทาง", "สถานะ", "ปัญหาระหว่างใช้งาน"],
      ...filteredRecords.map((record) => [
        `${formatHistoryDate(record.date)}${getBorrowDisplayTime(record) ? ` ${getBorrowDisplayTime(record)} น.` : ""}`,
        record.plate,
        record.model,
        record.requester,
        record.requesterUid || "",
        record.purpose,
        record.startMileage || record.mileage,
        `${formatHistoryDate(record.returnDate)}${getReturnDisplayTime(record) ? ` ${getReturnDisplayTime(record)} น.` : ""}`,
        record.returnedBy || "-",
        record.status === "returned" ? record.endMileage || "-" : "-",
        record.distance,
        borrowStatusLabels[record.status],
        record.issueReport || "-",
      ]),
    ];
    const csvContent = csvRows.map((row) => row.map((value) => {
      const safeValue = /^[\t\r ]*[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safeValue.replace(/"/g, '""')}"`;
    }).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csvContent], { type: "text/csv;charset=utf-8" });
    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = `car-booking-history-${selectedMonth || "all"}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);
  };
  const canReturn = (record: BorrowRecord) => isAdmin || isRecordOwner(record);
  const confirmCancellation = () => {
    if (!pendingCancellation) return;
    onCancelReservation(pendingCancellation.id);
    setPendingCancellation(null);
  };
  const handleHistoryTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    touchGestureRef.current = { x: touch.clientX, y: touch.clientY, axis: null };
  };
  const handleHistoryTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    const gesture = touchGestureRef.current;
    const deltaX = touch.clientX - gesture.x;
    const deltaY = touch.clientY - gesture.y;
    if (!gesture.axis && Math.max(Math.abs(deltaX), Math.abs(deltaY)) > 5) {
      gesture.axis = Math.abs(deltaX) >= Math.abs(deltaY) ? "x" : "y";
    }
    if (gesture.axis === "x") event.currentTarget.scrollLeft -= deltaX;
    gesture.x = touch.clientX;
    gesture.y = touch.clientY;
  };

  return <main className="borrow-history-page">
    {storageError && <p className="borrow-history-storage-error" role="alert">ไม่สามารถโหลดข้อมูลได้: {storageError}</p>}
    <section className="borrow-history-summary" aria-label="สรุปประวัติการใช้รถ"><article className="borrow-history-stat borrow-history-stat--total"><span className="borrow-history-stat-icon" aria-hidden="true">▣</span><div><p>รายการทั้งหมด</p><strong>{visibleRecords.length}</strong></div></article><article className="borrow-history-stat borrow-history-stat--active"><span className="borrow-history-stat-icon" aria-hidden="true">▶</span><div><p>กำลังใช้งาน</p><strong>{counts.inUse}</strong></div></article><article className="borrow-history-stat borrow-history-stat--reserved"><span className="borrow-history-stat-icon" aria-hidden="true">◆</span><div><p>จองรถ</p><strong>{counts.reserved}</strong></div></article><article className="borrow-history-stat borrow-history-stat--returned"><span className="borrow-history-stat-icon" aria-hidden="true">✓</span><div><p>คืนรถแล้ว</p><strong>{counts.returned}</strong></div></article><article className="borrow-history-stat borrow-history-stat--cancelled"><span className="borrow-history-stat-icon" aria-hidden="true">×</span><div><p>ยกเลิกแล้ว</p><strong>{counts.cancelled}</strong></div></article></section>
    <section className="borrow-history-panel"><div className="borrow-history-panel-heading"><div><h2>รายการยืมและจองรถ</h2><p>รายละเอียดการใช้งานและการคืนรถ</p></div><div className="borrow-history-tools"><label className="borrow-history-month"><span>กรองเดือน</span><select value={selectedMonth} onChange={(event) => setSelectedMonth(event.target.value)} aria-label="กรองรายการตามเดือน"><option value="">ทุกเดือน</option>{availableMonths.map((month) => <option key={month} value={month}>{new Intl.DateTimeFormat("th-TH", { month: "long" }).format(new Date(2024, Number(month) - 1, 1))}</option>)}</select></label><label className="borrow-history-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg><input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="ค้นหาทะเบียนรถ ผู้ขอใช้ UID หรือสถานะ..." aria-label="ค้นหาประวัติการใช้รถ" />{searchQuery && <button type="button" className="borrow-history-search-clear" onClick={() => setSearchQuery("")} aria-label="ล้างการค้นหา">×</button>}</label>{isAdmin && <button className="borrow-history-export" type="button" onClick={exportToExcel} disabled={filteredRecords.length === 0}>ส่งออก Excel</button>}<span className="borrow-history-total">{normalizedQuery || selectedMonth ? `${filteredRecords.length} / ${visibleRecords.length} รายการ` : `${visibleRecords.length} รายการ`}</span></div></div>
      <div className="borrow-history-scroll" onTouchStart={handleHistoryTouchStart} onTouchMove={handleHistoryTouchMove}>
        <table className="borrow-history-table">
          <thead><tr><th>วันที่ยืม</th><th>ทะเบียนรถ</th><th>ชื่อผู้ใช้</th><th>วัตถุประสงค์</th><th>เลขไมล์ก่อนใช้</th><th>วันที่คืน</th><th>เลขไมล์หลังใช้</th><th>ระยะทาง</th><th>สถานะ</th><th>ปัญหาระหว่างใช้งาน</th><th>จัดการ</th></tr></thead>
          <tbody>
            {filteredRecords.map((record) => <tr key={record.id}>
              <td className="borrow-history-date">{record.status === "reserved" && isRecordOwner(record) && <button className="borrow-history-mobile-cancel" type="button" onClick={() => setPendingCancellation(record)}>ยกเลิก</button>}{record.status === "in-use" && canReturn(record) && <button className="borrow-history-mobile-return" type="button" onClick={() => onReturn(record)}>คืนรถ</button>}<span>{formatHistoryDate(record.date)}{getBorrowDisplayTime(record) && ` ${getBorrowDisplayTime(record)} น.`}</span></td>
              <td><span className="borrow-history-plate">{record.plate}</span><small className="borrow-history-model">{record.model}</small></td>
              <td><span>{record.requester}</span></td>
              <td>{record.purpose}</td>
              <td>{record.startMileage || record.mileage}</td>
              <td><span>{formatHistoryDate(record.returnDate)}{getReturnDisplayTime(record) && ` ${getReturnDisplayTime(record)} น.`}</span>{record.returnedBy && <small className="borrow-history-returned-by">คืนโดย {record.returnedBy}</small>}</td>
              <td>{record.status === "returned" ? record.endMileage || "-" : "-"}</td>
              <td>{record.distance}</td>
              <td><span className={`borrow-history-status borrow-history-status--${record.status}`}><span aria-hidden="true" />{borrowStatusLabels[record.status]}</span></td>
              <td className="borrow-history-issue">
                <span
                  className={canViewIssueReports && record.issueReport?.trim() ? "borrow-history-issue-text is-viewable" : "borrow-history-issue-text"}
                  onDoubleClick={canViewIssueReports && record.issueReport?.trim() ? () => setSelectedReport(record) : undefined}
                  onKeyDown={canViewIssueReports && record.issueReport?.trim() ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedReport(record);
                    }
                  } : undefined}
                  role={canViewIssueReports && record.issueReport?.trim() ? "button" : undefined}
                  tabIndex={canViewIssueReports && record.issueReport?.trim() ? 0 : undefined}
                  title={canViewIssueReports && record.issueReport?.trim() ? "ดับเบิลคลิกเพื่อดูรายงาน" : undefined}
                  aria-label={canViewIssueReports && record.issueReport?.trim() ? `ดับเบิลคลิกเพื่อดูรายงานปัญหาของ ${record.plate}` : undefined}
                >
                  {record.issueReport || "-"}
                </span>
              </td>
              <td className="borrow-history-actions">{record.status === "in-use" && canReturn(record) && <button className="borrow-history-return" type="button" onClick={() => onReturn(record)}>คืนรถ</button>}{record.status === "reserved" && isRecordOwner(record) && <button className="borrow-history-cancel" type="button" onClick={() => setPendingCancellation(record)}>ยกเลิก</button>}{(record.status === "returned" || record.status === "cancelled") && <span className="borrow-history-completed">{record.status === "returned" ? "เสร็จสิ้น" : "ยกเลิกแล้ว"}</span>}</td>
            </tr>)}
            {filteredRecords.length === 0 && <tr><td className="borrow-history-empty" colSpan={11}>{visibleRecords.length === 0 ? "ยังไม่มีประวัติการใช้รถ" : "ไม่พบข้อมูลที่ตรงกับการค้นหา"}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
    {pendingCancellation && <div className="borrow-history-confirm-backdrop" role="presentation">
      <section className="borrow-history-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="borrow-history-confirm-title">
        <span className="borrow-history-confirm-icon" aria-hidden="true">!</span>
        <h2 id="borrow-history-confirm-title">ยืนยันการยกเลิกการจอง</h2>
        <p>รายละเอียดการใช้งานและการคืนรถ</p>
        <div className="borrow-history-confirm-actions">
          <button type="button" className="borrow-history-confirm-back" onClick={() => setPendingCancellation(null)}>กลับ</button>
          <button type="button" className="borrow-history-confirm-submit" onClick={confirmCancellation}>ยืนยันยกเลิก</button>
        </div>
      </section>
    </div>}
    {selectedReport && canViewIssueReports && <div className="borrow-history-report-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedReport(null); }}>
      <section className="borrow-history-report-dialog" role="dialog" aria-modal="true" aria-labelledby="borrow-history-report-title">
        <button className="borrow-history-report-close" type="button" aria-label="ปิดรายงาน" onClick={() => setSelectedReport(null)}>×</button>
        <p className="borrow-history-report-eyebrow">รายงานปัญหา</p>
        <h2 className="borrow-history-report-car" id="borrow-history-report-title">
          {selectedReport.model || "-"} <span>{selectedReport.plate || "-"}</span>
        </h2>
        <div className="borrow-history-report-summary">
          <p><strong>ใช้งานวันที่</strong> {formatHistoryDate(selectedReport.date || "-")}{getBorrowDisplayTime(selectedReport) && ` ${getBorrowDisplayTime(selectedReport)} น.`}</p>
          <p><strong>วัตถุประสงค์</strong> {selectedReport.purpose || "-"}</p>
          <p className="borrow-history-report-problem"><strong>ระหว่างใช้งานพบปัญหา :</strong> {selectedReport.issueReport?.trim() || "-"}</p>
          <p><strong>ผู้แจ้ง</strong> {selectedReport.requester || "-"}</p>
        </div>
        <section className="borrow-history-report-trip" aria-label="รายละเอียดการเดินทาง">
          <h3>รายละเอียดการเดินทาง</h3>
          <div className="borrow-history-report-grid">
            <div><span>เลขไมค์ก่อน</span><strong>{selectedReport.startMileage || selectedReport.mileage || "-"}</strong></div>
            <div><span>วันที่คืน</span><strong>{formatHistoryDate(selectedReport.returnDate || "-")}{getReturnDisplayTime(selectedReport) && ` ${getReturnDisplayTime(selectedReport)} น.`}</strong></div>
            <div><span>เลขไมค์หลัง</span><strong>{selectedReport.status === "returned" ? selectedReport.endMileage || "-" : "-"}</strong></div>
            <div><span>ระยะทาง</span><strong>{selectedReport.distance || "-"}</strong></div>
          </div>
        </section>
      </section>
    </div>}
  </main>;
}
