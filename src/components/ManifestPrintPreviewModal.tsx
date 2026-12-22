import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  X,
  ZoomIn,
  ZoomOut,
  Building2,
  Calendar as CalendarIcon,
  Filter,
  LayoutTemplate,
  SlidersHorizontal,
  PenLine,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  Parcel,
  DormitoryTheme,
  getDormitoryTheme,
  compareDormitoryNatural,
  formatThaiSlashDate,
  formatStudentCode,
  formatParcelRegistrationDateTime,
  isGreenHighlightTrackingNumber,
  buildStudentParcelSummaryMap,
  getRelativeDateString,
} from '../types/parcel';

export type PrintOrientation = 'portrait' | 'landscape';
export type RowDensity = 'normal' | 'compact' | 'comfortable';
export type PrintFontSize = 'small' | 'normal' | 'large';
export type PrintMarginPreset = 'narrow' | 'normal' | 'wide';

export interface PrintFilterOption {
  value: string;
  label: string;
}

export const SEPARATE_BY_DORM_VALUE = 'SEPARATE_BY_DORM';

interface ManifestPrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  parcels: Parcel[];
  allStatusFilteredParcels?: Parcel[];
  allParcels?: Parcel[];
  availableDormitories?: string[];
  dormitory: string;
  initialDormitoryMode?: string;
  activeTheme: DormitoryTheme;
  printDateDisplay: string;
  selectedStatus?: string;
  onStatusChange?: (status: string) => void;
  statusFilterOptions?: PrintFilterOption[];
  selectedStatusLabel: string;
  selectedDate?: string;
  onDateChange?: (date: string) => void;
  selectedSort?: string;
  onSortChange?: (sort: string) => void;
  sortOptions?: PrintFilterOption[];
  selectedSortLabel?: string;
}

interface ManifestPrintGroup {
  key: string;
  dormitory: string;
  theme: DormitoryTheme;
  parcels: Parcel[];
}

interface PageChunk {
  parcels: Parcel[];
  startIndex: number;
}

const MM_TO_PX = 3.7795275591;

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const THAI_WEEKDAYS = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

function formatThaiDateDisplay(isoDateStr: string): string {
  if (!isoDateStr) return '';
  const parts = isoDateStr.split('-');
  if (parts.length !== 3) return isoDateStr;
  const yearAD = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(yearAD) || isNaN(monthIdx) || isNaN(day) || !THAI_MONTHS[monthIdx]) {
    return isoDateStr;
  }
  return `${day} ${THAI_MONTHS[monthIdx]} ${yearAD + 543}`;
}

const MARGIN_CONFIG: Record<
  PrintMarginPreset,
  { label: string; vMm: number; hMm: number }
> = {
  narrow: { label: 'แคบ (5 มม.)', vMm: 5, hMm: 6 },
  normal: { label: 'ปกติ (10 มม.)', vMm: 10, hMm: 10 },
  wide: { label: 'กว้าง (15 มม.)', vMm: 15, hMm: 14 },
};

const FONT_SIZE_CONFIG: Record<
  PrintFontSize,
  { label: string; tableClassPortrait: string; tableClassLandscape: string; headClass: string }
> = {
  small: {
    label: 'เล็ก',
    tableClassPortrait: 'text-[9px]',
    tableClassLandscape: 'text-[9.5px]',
    headClass: 'text-[9px]',
  },
  normal: {
    label: 'ปกติ',
    tableClassPortrait: 'text-[10px]',
    tableClassLandscape: 'text-[10.5px]',
    headClass: 'text-[10px]',
  },
  large: {
    label: 'ใหญ่',
    tableClassPortrait: 'text-[11px]',
    tableClassLandscape: 'text-[11.5px]',
    headClass: 'text-[10.5px]',
  },
};

function buildFallbackChunks(parcels: Parcel[], perPage: number): PageChunk[] {
  if (parcels.length === 0) {
    return [{ parcels: [], startIndex: 0 }];
  }
  const chunks: PageChunk[] = [];
  for (let i = 0; i < parcels.length; i += perPage) {
    chunks.push({
      parcels: parcels.slice(i, i + perPage),
      startIndex: i,
    });
  }
  return chunks;
}

export const ManifestPrintPreviewModal: React.FC<ManifestPrintPreviewModalProps> = ({
  isOpen,
  onClose,
  parcels,
  allStatusFilteredParcels,
  allParcels,
  availableDormitories,
  dormitory,
  initialDormitoryMode,
  printDateDisplay,
  selectedStatus,
  onStatusChange,
  statusFilterOptions,
  selectedStatusLabel,
  selectedDate,
  onDateChange,
  selectedSort,
  onSortChange,
  sortOptions,
  selectedSortLabel,
}) => {
  const [orientation, setOrientation] = useState<PrintOrientation>('portrait');
  const [density, setDensity] = useState<RowDensity>('compact');
  const [fontSize, setFontSize] = useState<PrintFontSize>('normal');
  const [marginPreset, setMarginPreset] = useState<PrintMarginPreset>('narrow');
  const [showSignatureFooter, setShowSignatureFooter] = useState<boolean>(true);
  const [showLayoutPanel, setShowLayoutPanel] = useState<boolean>(true);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [printDormitory, setPrintDormitory] = useState<string>(
    initialDormitoryMode || dormitory || 'ALL'
  );
  const [measuredChunksByGroup, setMeasuredChunksByGroup] = useState<Record<string, PageChunk[]>>({});

  const measureRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLElement | null>(null);
  const calendarContainerRef = useRef<HTMLDivElement | null>(null);
  const todayIso = useMemo(() => getRelativeDateString(0), []);

  const [isThaiCalendarOpen, setIsThaiCalendarOpen] = useState<boolean>(false);
  const [calViewYearAD, setCalViewYearAD] = useState<number>(() => new Date().getFullYear());
  const [calViewMonth, setCalViewMonth] = useState<number>(() => new Date().getMonth());

  const calendarDays = useMemo(() => {
    const firstDayOfWeek = new Date(calViewYearAD, calViewMonth, 1).getDay();
    const daysInMonth = new Date(calViewYearAD, calViewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [calViewYearAD, calViewMonth]);

  const yearOptionsAD = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years: number[] = [];
    for (let y = currentYear - 3; y <= currentYear + 2; y++) years.push(y);
    return years;
  }, []);

  useEffect(() => {
    if (!isThaiCalendarOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        calendarContainerRef.current &&
        !calendarContainerRef.current.contains(e.target as Node)
      ) {
        setIsThaiCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isThaiCalendarOpen]);

  // ซิงค์โหมดการเลือกหอพักเมื่อเปิดหน้าต่างตัวอย่างการพิมพ์
  useEffect(() => {
    if (isOpen) {
      setPrintDormitory(initialDormitoryMode || dormitory || 'ALL');
    }
  }, [isOpen, dormitory, initialDormitoryMode]);

  const sourceParcels = useMemo(() => {
    return allStatusFilteredParcels ?? parcels;
  }, [allStatusFilteredParcels, parcels]);

  // รายชื่อหอพักทั้งหมดที่มีในข้อมูลและจากรายการที่ส่งเข้ามา
  const dormitoryOptions = useMemo(() => {
    const set = new Set<string>(availableDormitories || []);
    for (const p of sourceParcels) {
      const d = (p.dormitory || '').trim();
      if (d && d !== '-') {
        set.add(d);
      }
    }
    if (dormitory && dormitory !== 'ALL' && dormitory !== SEPARATE_BY_DORM_VALUE) {
      set.add(dormitory.trim());
    }
    return Array.from(set).sort(compareDormitoryNatural);
  }, [availableDormitories, sourceParcels, dormitory]);

  const dormCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of sourceParcels) {
      const d = (p.dormitory || '').trim() || 'ยังไม่ระบุหอพัก';
      map.set(d, (map.get(d) || 0) + 1);
    }
    return map;
  }, [sourceParcels]);

  const studentParcelSummaryMap = useMemo(() => {
    return buildStudentParcelSummaryMap(allParcels || sourceParcels, selectedDate);
  }, [allParcels, sourceParcels, selectedDate]);

  // จัดกลุ่มรายการพิมพ์ตามตัวเลือก "เลือกพิมพ์หอพัก"
  const manifestGroups = useMemo<ManifestPrintGroup[]>(() => {
    if (printDormitory === 'ALL') {
      return [
        {
          key: 'ALL',
          dormitory: 'ALL',
          theme: getDormitoryTheme('ทุกหอพักรวม'),
          parcels: sourceParcels,
        },
      ];
    }

    if (printDormitory === SEPARATE_BY_DORM_VALUE) {
      const grouped = new Map<string, Parcel[]>();
      for (const p of sourceParcels) {
        const d = (p.dormitory || '').trim() || 'ยังไม่ระบุหอพัก';
        const list = grouped.get(d);
        if (list) {
          list.push(p);
        } else {
          grouped.set(d, [p]);
        }
      }

      if (grouped.size === 0) {
        return [
          {
            key: 'EMPTY',
            dormitory: 'ALL',
            theme: getDormitoryTheme('ทุกหอพักรวม'),
            parcels: [],
          },
        ];
      }

      const sortedKeys = Array.from(grouped.keys()).sort((a, b) => {
        if (a === 'ยังไม่ระบุหอพัก') return 1;
        if (b === 'ยังไม่ระบุหอพัก') return -1;
        return compareDormitoryNatural(a, b);
      });

      return sortedKeys.map((dormName) => ({
        key: `DORM::${dormName}`,
        dormitory: dormName,
        theme: getDormitoryTheme(dormName === 'ยังไม่ระบุหอพัก' ? '' : dormName),
        parcels: grouped.get(dormName) || [],
      }));
    }

    const targetDorm = printDormitory.trim();
    const filtered = sourceParcels.filter(
      (p) => ((p.dormitory || '').trim() || 'ยังไม่ระบุหอพัก') === targetDorm
    );
    return [
      {
        key: `SINGLE::${targetDorm}`,
        dormitory: targetDorm,
        theme: getDormitoryTheme(targetDorm === 'ยังไม่ระบุหอพัก' ? '' : targetDorm),
        parcels: filtered,
      },
    ];
  }, [printDormitory, sourceParcels]);

  const isLandscape = orientation === 'landscape';
  const activeMargin = MARGIN_CONFIG[marginPreset];
  const activeFont = FONT_SIZE_CONFIG[fontSize];

  const pageWidthMm = isLandscape ? 297 : 210;
  const pageHeightMm = isLandscape ? 210 : 297;
  const pageWidthPx = Math.round(pageWidthMm * MM_TO_PX);
  const pageHeightPx = Math.round(pageHeightMm * MM_TO_PX);
  const padVPx = Math.round(activeMargin.vMm * MM_TO_PX);
  const padHPx = Math.round(activeMargin.hMm * MM_TO_PX);
  const printableWidthPx = pageWidthPx - padHPx * 2;
  const printableHeightPx = Math.round((pageHeightMm - activeMargin.vMm * 2 - 2) * MM_TO_PX);
  const printPageMaxHeightMm = pageHeightMm - activeMargin.vMm * 2 - 1;

  // คำนวณการแบ่งหน้าอัตโนมัติตามความสูงจริงของแต่ละแถว + กล่องลงนามท้ายชุด
  useLayoutEffect(() => {
    if (!isOpen) return;
    const root = measureRootRef.current;
    if (!root) return;

    const topBarEl = root.querySelector('[data-measure="top-bar"]') as HTMLElement | null;
    const theadEl = root.querySelector('[data-measure="thead"]') as HTMLElement | null;
    const signFooterEl = root.querySelector('[data-measure="sign-footer"]') as HTMLElement | null;

    const topBarHeight = topBarEl ? topBarEl.getBoundingClientRect().height + 4 : 22;
    const theadHeight = theadEl ? theadEl.getBoundingClientRect().height : 30;
    const signFooterHeight =
      showSignatureFooter && signFooterEl
        ? signFooterEl.getBoundingClientRect().height + 10
        : 0;

    const nextMap: Record<string, PageChunk[]> = {};

    for (const group of manifestGroups) {
      const headerEl = root.querySelector(
        `[data-measure-header="${CSS.escape(group.key)}"]`
      ) as HTMLElement | null;
      const headerHeight = headerEl ? headerEl.getBoundingClientRect().height + 6 : 60;

      const availableBodyHeight = Math.max(
        120,
        printableHeightPx - topBarHeight - headerHeight - theadHeight - 8
      );

      if (group.parcels.length === 0) {
        nextMap[group.key] = [{ parcels: [], startIndex: 0 }];
        continue;
      }

      const chunks: PageChunk[] = [];
      let currentParcels: Parcel[] = [];
      let currentStartIndex = 0;
      let currentHeight = 0;

      group.parcels.forEach((p, idx) => {
        const rowKey = `${group.key}::${p.id}::${idx}`;
        const rowEl = root.querySelector(
          `[data-measure-row="${CSS.escape(rowKey)}"]`
        ) as HTMLElement | null;
        const rowHeight = rowEl
          ? rowEl.getBoundingClientRect().height
          : density === 'compact'
          ? 30
          : density === 'comfortable'
          ? 44
          : 38;

        const isLastItem = idx === group.parcels.length - 1;
        const extraFooterNeeded = isLastItem ? signFooterHeight : 0;

        if (
          currentParcels.length > 0 &&
          currentHeight + rowHeight + extraFooterNeeded > availableBodyHeight
        ) {
          chunks.push({
            parcels: currentParcels,
            startIndex: currentStartIndex,
          });
          currentParcels = [p];
          currentStartIndex = idx;
          currentHeight = rowHeight;
        } else {
          currentParcels.push(p);
          currentHeight += rowHeight;
        }
      });

      if (currentParcels.length > 0) {
        chunks.push({
          parcels: currentParcels,
          startIndex: currentStartIndex,
        });
      }

      nextMap[group.key] = chunks;
    }

    setMeasuredChunksByGroup((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextMap);
      if (prevKeys.length === nextKeys.length) {
        let same = true;
        for (const k of nextKeys) {
          const a = prev[k];
          const b = nextMap[k];
          if (!a || !b || a.length !== b.length) {
            same = false;
            break;
          }
          for (let i = 0; i < a.length; i++) {
            if (
              a[i].startIndex !== b[i].startIndex ||
              a[i].parcels.length !== b[i].parcels.length
            ) {
              same = false;
              break;
            }
          }
          if (!same) break;
        }
        if (same) return prev;
      }
      return nextMap;
    });
  }, [
    isOpen,
    orientation,
    density,
    fontSize,
    marginPreset,
    showSignatureFooter,
    manifestGroups,
    printableHeightPx,
    studentParcelSummaryMap,
  ]);

  // ปิดปฏิทินหรือหน้าต่างตัวอย่างด้วยปุ่ม Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isThaiCalendarOpen) {
          setIsThaiCalendarOpen(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isThaiCalendarOpen, onClose]);

  // ล็อค scroll ของ body เมื่อเปิด modal
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const fallbackPerPage = isLandscape
    ? density === 'compact'
      ? 16
      : density === 'comfortable'
      ? 11
      : 13
    : density === 'compact'
    ? 25
    : density === 'comfortable'
    ? 17
    : 20;

  const resolvedPages = manifestGroups.flatMap((group, groupIdx) => {
    const chunks =
      measuredChunksByGroup[group.key] ||
      buildFallbackChunks(group.parcels, fallbackPerPage);
    const totalPagesInGroup = chunks.length;
    return chunks.map((chunk, pageIndexInGroup) => ({
      group,
      groupIdx,
      totalGroups: manifestGroups.length,
      chunk,
      pageNumber: pageIndexInGroup + 1,
      totalPages: totalPagesInGroup,
      isFirstPageOfGroup: pageIndexInGroup === 0,
      isLastPageOfGroup: pageIndexInGroup === totalPagesInGroup - 1,
      pageKey: `${group.key}::page-${pageIndexInGroup + 1}`,
    }));
  });

  const totalDisplayedParcels = manifestGroups.reduce((sum, g) => sum + g.parcels.length, 0);
  const totalPagesCount = resolvedPages.length;
  const isSeparateMode = printDormitory === SEPARATE_BY_DORM_VALUE;
  const separateDormCount = manifestGroups.filter((g) => g.parcels.length > 0).length;

  const currentDormSummaryText =
    printDormitory === 'ALL'
      ? 'ทุกหอพักรวมกัน'
      : isSeparateMode
      ? `พิมพ์แยกทีละหอพัก (${separateDormCount} ชุด · 1 ชุด/หอ)`
      : `${getDormitoryTheme(printDormitory).name} (${getDormitoryTheme(printDormitory).basketCode})`;

  const handlePrint = () => {
    window.print();
  };

  const handleJumpToGroup = (groupKey: string) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const target = container.querySelector(
      `[data-preview-group-start="${CSS.escape(groupKey)}"]`
    ) as HTMLElement | null;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const cellPy =
    density === 'compact'
      ? 'py-1'
      : density === 'comfortable'
      ? 'py-2.5'
      : 'py-1.5';

  // Helper แสดงหัวตาราง
  const renderTableHeader = () =>
    isLandscape ? (
      <thead
        data-measure="thead"
        className={`table-header-group border-y-2 border-slate-900 bg-slate-100 text-slate-900 font-bold ${activeFont.headClass}`}
      >
        <tr className="border-y-2 border-slate-900 bg-slate-100">
          <th className="py-1.5 px-1 border border-slate-400 text-center align-middle w-[4%] bg-slate-100 font-bold text-slate-900">ลำดับ</th>
          <th className="py-1.5 px-2 border border-slate-400 text-center align-middle w-[18%] bg-slate-100 font-bold text-slate-900">เลขพัสดุ (Tracking)</th>
          <th className="py-1.5 px-2 border border-slate-400 text-center align-middle w-[11%] bg-slate-100 font-bold text-slate-900">ขนส่ง</th>
          <th className="py-1.5 px-1 border border-slate-400 text-center align-middle w-[9%] bg-slate-100 font-bold text-slate-900">รหัส นร.</th>
          <th className="py-1.5 px-2 border border-slate-400 text-center align-middle w-[20%] bg-slate-100 font-bold text-slate-900">
            ชื่อ-นามสกุลนักเรียน
          </th>
          <th className="py-1.5 px-2 border border-slate-400 text-center align-middle w-[19%] bg-slate-100 font-bold text-slate-900">ประเภทสิ่งของ</th>
          <th className="py-1.5 px-1.5 border border-slate-400 text-center align-middle w-[12%] bg-slate-100 font-bold text-slate-900">
            ลายมือชื่อผู้รับ
          </th>
          <th className="py-1.5 px-1.5 border border-slate-400 text-center align-middle w-[7%] bg-slate-100 font-bold text-slate-900">
            วันที่รับ
          </th>
        </tr>
      </thead>
    ) : (
      <thead
        data-measure="thead"
        className={`table-header-group border-y-2 border-slate-900 bg-slate-100 text-slate-900 font-bold ${activeFont.headClass}`}
      >
        <tr className="border-y-2 border-slate-900 bg-slate-100">
          <th className="py-1.5 px-1 border border-slate-400 text-center align-middle w-[5%] bg-slate-100 font-bold text-slate-900">ลำดับ</th>
          <th className="py-1.5 px-2 border border-slate-400 text-center align-middle w-[16%] bg-slate-100 font-bold text-slate-900">เลขพัสดุ / ขนส่ง</th>
          <th className="py-1.5 px-1 border border-slate-400 text-center align-middle w-[9%] bg-slate-100 font-bold text-slate-900">รหัส นร.</th>
          <th className="py-1.5 px-2 border border-slate-400 text-center align-middle w-[21%] bg-slate-100 font-bold text-slate-900">
            ชื่อ-นามสกุลนักเรียน
          </th>
          <th className="py-1.5 px-2 border border-slate-400 text-center align-middle w-[27%] bg-slate-100 font-bold text-slate-900">ประเภทสิ่งของ</th>
          <th className="py-1.5 px-1 border border-slate-400 text-center align-middle w-[12%] bg-slate-100 font-bold text-slate-900">
            ลายมือชื่อผู้รับ
          </th>
          <th className="py-1.5 px-1 border border-slate-400 text-center align-middle w-[10%] bg-slate-100 font-bold text-slate-900">
            วันที่รับ
          </th>
        </tr>
      </thead>
    );

  const renderParcelRow = (
    p: Parcel,
    displaySeq: number,
    keyStr: string,
    measureRowAttr?: string
  ) => {
    const isSigned = p.status === 'ส่งมอบสำเร็จ';
    const isLegalHold = p.status === 'ติดนิติการ';
    const isInfirmary = p.status === 'ติดต่องานพยาบาล';
    const isGreenTracking = isGreenHighlightTrackingNumber(p.trackingNumber, p);
    const isRdCategory = Boolean(p.category?.trim().toUpperCase().endsWith('-RD'));
    const recordedDate = isSigned
      ? formatThaiSlashDate(p.deliveredDate || p.receivedDate || p.updatedAt)
      : '';

    const rowStyle = isLegalHold
      ? { backgroundColor: '#FEF1F0', WebkitPrintColorAdjust: 'exact' as const, printColorAdjust: 'exact' as const }
      : isInfirmary
      ? { backgroundColor: '#FFFBEB', WebkitPrintColorAdjust: 'exact' as const, printColorAdjust: 'exact' as const }
      : undefined;

    const rowClass = `border-b break-inside-avoid ${
      isLegalHold
        ? 'bg-[#FEF1F0] text-rose-950 font-medium border-rose-300 print-highlight-legal print:bg-[#FEF1F0]'
        : isInfirmary
        ? 'bg-amber-50/70 text-amber-950 font-medium border-amber-300 print-highlight-infirmary print:bg-[#FFFBEB]'
        : 'bg-white border-slate-300'
    }`;

    if (isLandscape) {
      return (
        <tr key={keyStr} data-measure-row={measureRowAttr} style={rowStyle} className={rowClass}>
          <td className={`${cellPy} px-1 border border-slate-300 text-center font-mono font-semibold tabular-nums text-slate-700`}>
            {displaySeq}
          </td>
          <td className={`${cellPy} px-2 border border-slate-300 font-mono font-bold tabular-nums truncate`}>
            <div
              style={{
                color: isLegalHold ? '#DC2626' : isGreenTracking ? '#166534' : '#000000',
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
              className={`font-mono tabular-nums truncate font-extrabold ${
                isLegalHold
                  ? 'text-red-600 font-black print-legal-tracking'
                  : isGreenTracking
                  ? 'text-emerald-800 font-black print-green-tracking'
                  : 'text-slate-900 print-black-tracking'
              }`}
            >
              {p.trackingNumber}
            </div>
          </td>
          <td className={`${cellPy} px-2 border border-slate-300 text-slate-700 truncate`}>
            {p.courier}
          </td>
          <td className={`${cellPy} px-1 border border-slate-300 text-center font-mono font-semibold text-slate-900 tabular-nums`}>
            {formatStudentCode(p.studentCode)}
          </td>
          <td className={`${cellPy} px-2 border border-slate-300 leading-tight`}>
            <div className="font-bold text-slate-900 truncate">
              <span>{p.studentFullName}</span>
              {p.nickname && <span className="text-slate-600 font-normal ml-1">({p.nickname})</span>}
              {p.gradeRoom && <span className="text-slate-500 font-normal text-[9.5px] ml-1.5">ชั้น {p.gradeRoom}</span>}
            </div>
            {studentParcelSummaryMap.get(p.id) && (
              <div
                style={{ color: '#166534', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
                className="text-[8.5px] font-mono text-emerald-800 font-semibold leading-tight mt-0.5 truncate print-student-parcel-summary"
              >
                {studentParcelSummaryMap.get(p.id)!.displayText}
              </div>
            )}
          </td>
          <td className={`${cellPy} px-2 border border-slate-300 leading-tight`}>
            <div
              style={isRdCategory ? { color: '#DC2626', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } : undefined}
              className={`font-semibold truncate ${
                isRdCategory ? 'text-red-600 print-rd-category font-bold' : 'text-slate-800'
              }`}
            >
              {p.category}
            </div>
            <div className="text-[9px] leading-tight mt-0.5">
              <span
                style={{ color: '#166534', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
                className="font-bold text-emerald-800 print-reg-date-time font-mono"
              >
                {formatParcelRegistrationDateTime(p)}
              </span>
              {isLegalHold && (
                <span
                  style={{ color: '#DC2626', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
                  className="font-bold text-red-700 print-legal-tag ml-1"
                >
                  [ติดนิติการ{p.note && p.note.trim() && p.note !== 'ส่งตรวจห้องนิติการ/ครูหอพักตามระเบียบ' ? `: ${p.note.trim()}` : ''}]
                </span>
              )}
              {isInfirmary && (
                <span className="font-bold text-amber-800 ml-1">
                  [ติดต่องานพยาบาล]
                </span>
              )}
            </div>
          </td>
          <td className={`${cellPy} px-1 border border-slate-300 text-center`}>
            {isSigned ? (
              <div className="text-emerald-700 font-bold text-[9.5px] text-center leading-tight">
                เซ็นรับแล้ว
              </div>
            ) : (
              <div className="w-16 mx-auto pt-2.5 border-b border-dotted border-slate-400 text-[8px] text-slate-400 text-center">
                ลงชื่อ
              </div>
            )}
          </td>
          <td className={`${cellPy} px-1 border border-slate-300 text-center`}>
            {isSigned ? (
              <div className="text-emerald-700 font-bold text-[9.5px] text-center leading-tight">
                {recordedDate}
              </div>
            ) : (
              <div className="w-12 mx-auto pt-2.5 border-b border-dotted border-slate-400 text-[8px] text-slate-400 text-center">
                ว/ด/ป
              </div>
            )}
          </td>
        </tr>
      );
    }

    return (
      <tr key={keyStr} data-measure-row={measureRowAttr} style={rowStyle} className={rowClass}>
        <td className={`${cellPy} px-1 border border-slate-300 text-center font-mono font-semibold tabular-nums text-slate-700`}>
          {displaySeq}
        </td>
        <td className={`${cellPy} px-2 border border-slate-300 leading-tight`}>
          <div
            style={{
              color: isLegalHold ? '#DC2626' : isGreenTracking ? '#166534' : '#000000',
              WebkitPrintColorAdjust: 'exact',
              printColorAdjust: 'exact',
            }}
            className={`font-mono tabular-nums truncate font-extrabold ${
              isLegalHold
                ? 'text-red-600 font-black print-legal-tracking'
                : isGreenTracking
                ? 'text-emerald-800 font-black print-green-tracking'
                : 'text-slate-900 print-black-tracking'
            }`}
          >
            {p.trackingNumber}
          </div>
          <div className="text-[9px] text-slate-500 truncate">{p.courier}</div>
        </td>
        <td className={`${cellPy} px-1 border border-slate-300 text-center font-mono font-semibold text-slate-900 tabular-nums`}>
          {formatStudentCode(p.studentCode)}
        </td>
        <td
          className={`${cellPy} px-2 border border-slate-300 leading-tight`}
          title={`${p.studentFullName} ${p.nickname ? `(${p.nickname})` : ''} ชั้น ${p.gradeRoom}`}
        >
          <div className="font-bold text-slate-900 truncate">
            <span>{p.studentFullName}</span>
            {p.nickname && <span className="text-slate-600 font-normal ml-1">({p.nickname})</span>}
            {p.gradeRoom && <span className="text-slate-500 font-normal text-[9px] ml-1">ชั้น {p.gradeRoom}</span>}
          </div>
          {studentParcelSummaryMap.get(p.id) && (
            <div
              style={{ color: '#166534', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              className="text-[8px] sm:text-[8.5px] font-mono text-emerald-800 font-semibold leading-tight mt-0.5 truncate print-student-parcel-summary"
            >
              {studentParcelSummaryMap.get(p.id)!.displayText}
            </div>
          )}
        </td>
        <td className={`${cellPy} px-2 border border-slate-300 leading-tight`}>
          <div
            style={isRdCategory ? { color: '#DC2626', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } : undefined}
            className={`font-semibold truncate ${
              isRdCategory ? 'text-red-600 print-rd-category font-bold' : 'text-slate-800'
            }`}
          >
            {p.category}
          </div>
          <div className="text-[8.5px] leading-tight mt-0.5">
            <span
              style={{ color: '#166534', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
              className="font-bold text-emerald-800 print-reg-date-time font-mono"
            >
              {formatParcelRegistrationDateTime(p)}
            </span>
            {isLegalHold && (
              <span
                style={{ color: '#DC2626', WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
                className="font-bold text-red-700 print-legal-tag ml-1"
              >
                [ติดนิติการ{p.note && p.note.trim() && p.note !== 'ส่งตรวจห้องนิติการ/ครูหอพักตามระเบียบ' ? `: ${p.note.trim()}` : ''}]
              </span>
            )}
            {isInfirmary && (
              <span className="font-bold text-amber-800 ml-1">
                [ติดต่องานพยาบาล]
              </span>
            )}
          </div>
        </td>
        <td className={`${cellPy} px-1 border border-slate-300 text-center`}>
          {isSigned ? (
            <div className="text-emerald-700 font-bold text-[9.5px] text-center leading-tight">
              เซ็นรับแล้ว
            </div>
          ) : (
            <div className="w-16 mx-auto pt-2 border-b border-dotted border-slate-400 text-[8px] text-slate-400 text-center">
              ลงชื่อ
            </div>
          )}
        </td>
        <td className={`${cellPy} px-1 border border-slate-300 text-center`}>
          {isSigned ? (
            <div className="text-emerald-700 font-bold text-[9.5px] text-center leading-tight">
              {recordedDate}
            </div>
          ) : (
            <div className="w-14 mx-auto pt-2 border-b border-dotted border-slate-400 text-[8px] text-slate-400 text-center">
              ว/ด/ป
            </div>
          )}
        </td>
      </tr>
    );
  };

  const renderDocumentHeader = (group: ManifestPrintGroup) => {
    const signedCount = group.parcels.filter((p) => p.status === 'ส่งมอบสำเร็จ').length;
    const unsignedCount = group.parcels.length - signedCount;
    const legalHoldCount = group.parcels.filter((p) => p.status === 'ติดนิติการ').length;
    const infirmaryCount = group.parcels.filter((p) => p.status === 'ติดต่องานพยาบาล').length;

    return (
      <header className="border-b-2 border-slate-900 pb-1.5 mb-1.5 flex flex-row items-center justify-between gap-3 shrink-0">
        <div className="space-y-0.5 min-w-0">
          <h1 className="text-base sm:text-[17px] font-extrabold text-slate-900 tracking-tight leading-snug">
            ใบรายการนำส่งและลงนามรับพัสดุนักเรียนประจำหอพัก
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-600 font-mono">
            <span>วันที่พิมพ์: <strong className="text-slate-900">{printDateDisplay}</strong></span>
            <span>
              · รับเข้า:{' '}
              <strong className="text-slate-900">
                {selectedDate ? formatThaiSlashDate(selectedDate) : 'ทุกวัน'}
              </strong>
            </span>
            {selectedStatusLabel && (
              <span>· สถานะ: <strong className="text-slate-900">{selectedStatusLabel}</strong></span>
            )}
            {selectedSortLabel && (
              <span>· เรียงตาม: <strong className="text-slate-900">{selectedSortLabel}</strong></span>
            )}
            <span>· รวม <strong className="text-slate-900">{group.parcels.length}</strong> ชิ้น</span>
            <span>
              (เซ็นแล้ว {signedCount} / รอเซ็น {unsignedCount}
              {infirmaryCount > 0 ? `, งานพยาบาล ${infirmaryCount}` : ''}
              {legalHoldCount > 0 ? `, ติดนิติการ ${legalHoldCount}` : ''})
            </span>
          </div>
        </div>

        <div
          className={`dorm-basket-badge border-2 ${group.theme.borderClass} ${group.theme.bgClass} rounded-lg px-2.5 py-1 text-right shrink-0 shadow-2xs`}
          style={{
            borderColor: group.theme.hexColor || undefined,
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        >
          <div className={`text-xs sm:text-sm font-extrabold leading-tight ${group.theme.textClass}`}>
            {group.dormitory === 'ALL' ? 'ทุกหอพักรวม' : group.theme.name}
          </div>
          <div className="text-[10px] font-mono font-bold text-slate-800 flex items-center justify-end gap-1.5 mt-0.5">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full border border-slate-900/20 shrink-0"
              style={{
                backgroundColor: group.theme.hexColor,
                WebkitPrintColorAdjust: 'exact',
                printColorAdjust: 'exact',
              }}
            />
            <span>
              {group.theme.basketCode} ({group.theme.colorName})
            </span>
          </div>
        </div>
      </header>
    );
  };

  const renderSignatureFooter = (group: ManifestPrintGroup, measureAttr?: string) => {
    const signedCount = group.parcels.filter((p) => p.status === 'ส่งมอบสำเร็จ').length;
    const unsignedCount = group.parcels.length - signedCount;
    const legalHoldCount = group.parcels.filter((p) => p.status === 'ติดนิติการ').length;

    return (
      <footer
        data-measure={measureAttr}
        className="mt-auto pt-2.5 border-t border-slate-400 shrink-0 break-inside-avoid print-sign-footer"
      >
        <div className="grid grid-cols-3 gap-3 text-[10px] text-slate-800">
          <div className="text-center space-y-1">
            <div className="font-bold text-slate-900">ผู้ส่งมอบพัสดุ (เจ้าหน้าที่ห้องพัสดุ)</div>
            <div className="pt-5 border-b border-dotted border-slate-500 mx-3" />
            <div className="text-[9px] text-slate-600">(...........................................)</div>
            <div className="text-[9px] text-slate-500">วันที่ ....... / ....... / ...........</div>
          </div>

          <div className="text-center space-y-1">
            <div className="font-bold text-slate-900">
              ผู้รับมอบพัสดุ ({group.dormitory === 'ALL' ? 'ครูหอพัก/ตัวแทน' : group.theme.name})
            </div>
            <div className="pt-5 border-b border-dotted border-slate-500 mx-3" />
            <div className="text-[9px] text-slate-600">(...........................................)</div>
            <div className="text-[9px] text-slate-500">วันที่ ....... / ....... / ...........</div>
          </div>

          <div className="border border-slate-300 rounded-lg p-2 bg-slate-50 flex flex-col justify-center gap-0.5 text-left">
            <div className="font-bold text-slate-900 text-[9.5px] border-b border-slate-300 pb-0.5 mb-0.5 truncate">
              สรุปชุด: {group.dormitory === 'ALL' ? 'ทุกหอพักรวม' : group.theme.name}
            </div>
            <div className="flex justify-between text-[9.5px]">
              <span>พัสดุทั้งหมด:</span>
              <strong className="font-mono">{group.parcels.length} ชิ้น</strong>
            </div>
            <div className="flex justify-between text-[9.5px]">
              <span>เซ็นแล้ว / รอเซ็น:</span>
              <strong className="font-mono">{signedCount} / {unsignedCount}</strong>
            </div>
            {legalHoldCount > 0 && (
              <div className="flex justify-between text-[9.5px] text-red-700 font-semibold">
                <span>ติดนิติการ:</span>
                <strong className="font-mono">{legalHoldCount} ชิ้น</strong>
              </div>
            )}
          </div>
        </div>
      </footer>
    );
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ตัวอย่างการพิมพ์ใบนำส่งหอพัก"
      className="fixed inset-0 z-50 flex flex-col bg-white modal-print-wrapper overflow-hidden"
    >
      {/* Dynamic @page CSS rule and A4 multi-page layout rules */}
      <style>{`
        @media print {
          @page {
            size: A4 ${orientation};
            margin: ${activeMargin.vMm}mm ${activeMargin.hMm}mm;
          }
          html, body {
            background-color: #FFFFFF !important;
            background: #FFFFFF !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            color: #000000 !important;
          }
          #root,
          .no-print,
          .print-container {
            display: none !important;
          }
          .modal-print-wrapper,
          .print-preview-scroll-area {
            position: static !important;
            inset: auto !important;
            background: #FFFFFF !important;
            background-color: #FFFFFF !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
            height: auto !important;
            min-height: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            display: block !important;
          }
          .manifest-pages-stack {
            transform: none !important;
            gap: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            width: 100% !important;
            display: block !important;
          }
          .manifest-a4-page {
            box-shadow: none !important;
            border: none !important;
            border-radius: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            height: ${printPageMaxHeightMm}mm !important;
            min-height: 0 !important;
            max-height: ${printPageMaxHeightMm}mm !important;
            display: flex !important;
            flex-direction: column !important;
            box-sizing: border-box !important;
            background-color: #FFFFFF !important;
            background: #FFFFFF !important;
            overflow: hidden !important;
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            break-after: page !important;
            page-break-after: always !important;
          }
          .manifest-a4-page:last-child,
          .manifest-a4-page:last-of-type {
            break-after: auto !important;
            page-break-after: auto !important;
          }

          .print-page-number {
            color: #000000 !important;
            font-weight: 800 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .print-sign-footer {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          table {
            width: 100% !important;
            max-width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            box-sizing: border-box !important;
            background-color: #FFFFFF !important;
            background: #FFFFFF !important;
            border: 1px solid #000000 !important;
          }

          thead {
            display: table-header-group !important;
          }
          thead tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            border-top: 2px solid #000000 !important;
            border-bottom: 2px solid #000000 !important;
            background-color: #F1F5F9 !important;
            background: #F1F5F9 !important;
          }
          thead th {
            background-color: #F1F5F9 !important;
            background: #F1F5F9 !important;
            color: #000000 !important;
            border: 1px solid #334155 !important;
            border-top: 2px solid #000000 !important;
            border-bottom: 2px solid #000000 !important;
            font-weight: 700 !important;
            text-align: center !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          tbody {
            display: table-row-group !important;
            background-color: #FFFFFF !important;
            background: #FFFFFF !important;
          }
          tbody tr {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          tbody tr:not(.print-highlight-legal):not(.print-highlight-infirmary),
          tbody tr:not(.print-highlight-legal):not(.print-highlight-infirmary) td {
            background-color: #FFFFFF !important;
            background: #FFFFFF !important;
            color: #000000 !important;
            border: 1px solid #64748B !important;
          }
          tbody tr.print-highlight-legal,
          tbody tr.print-highlight-legal td {
            background-color: #FEF1F0 !important;
            background: #FEF1F0 !important;
            color: #000000 !important;
            border: 1px solid #64748B !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          tbody tr.print-highlight-infirmary,
          tbody tr.print-highlight-infirmary td {
            background-color: #FFFBEB !important;
            background: #FFFBEB !important;
            color: #000000 !important;
            border: 1px solid #64748B !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .dorm-basket-badge,
          .dorm-basket-badge * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .print-rd-category,
          tbody tr td.print-rd-category,
          tbody tr td .print-rd-category {
            color: #DC2626 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .print-green-tracking,
          td.print-green-tracking,
          td .print-green-tracking,
          div.print-green-tracking,
          span.print-green-tracking,
          tbody tr td.print-green-tracking,
          tbody tr td .print-green-tracking,
          tbody tr:not(.print-highlight-legal):not(.print-highlight-infirmary) td.print-green-tracking,
          tbody tr:not(.print-highlight-legal):not(.print-highlight-infirmary) td .print-green-tracking,
          tbody tr.print-highlight-infirmary td.print-green-tracking,
          tbody tr.print-highlight-infirmary td .print-green-tracking {
            color: #166534 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .print-legal-tracking,
          td.print-legal-tracking,
          td .print-legal-tracking,
          div.print-legal-tracking,
          span.print-legal-tracking,
          tbody tr td.print-legal-tracking,
          tbody tr td .print-legal-tracking,
          tbody tr.print-highlight-legal td.print-legal-tracking,
          tbody tr.print-highlight-legal td .print-legal-tracking,
          tbody tr.print-highlight-legal .print-legal-tracking {
            color: #DC2626 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .print-black-tracking,
          td .print-black-tracking,
          div.print-black-tracking,
          span.print-black-tracking,
          tbody tr td.print-black-tracking,
          tbody tr td .print-black-tracking {
            color: #000000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }

          .print-reg-date-time,
          .print-student-parcel-summary {
            color: #166534 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-legal-tag {
            color: #DC2626 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* ตัววัดขนาดความสูงแถวแบบซ่อนบนหน้าจอ เพื่อให้การแบ่งหน้า A4 แม่นยำตรงกับการพิมพ์จริง */}
      <div
        ref={measureRootRef}
        aria-hidden="true"
        style={{ width: `${printableWidthPx}px` }}
        className="no-print fixed -left-[99999px] top-0 pointer-events-none opacity-0 bg-white text-slate-900"
      >
        <div
          data-measure="top-bar"
          className="flex items-center justify-between gap-2 mb-1 pb-1 border-b border-slate-200 text-xs font-mono"
        >
          <span className="text-[10.5px] font-semibold text-slate-600">ชุดที่ 1/1 · ใบนำส่ง</span>
          <span className="font-extrabold text-xs tabular-nums px-2 py-0.5 rounded bg-slate-100 border border-slate-300 text-slate-900">
            หน้าที่ 1 / 1
          </span>
        </div>

        {manifestGroups.map((group) => (
          <div key={`m-hdr-${group.key}`} data-measure-header={group.key}>
            {renderDocumentHeader(group)}
          </div>
        ))}

        <table className="w-full table-fixed border-collapse text-left border border-slate-400 bg-white">
          {renderTableHeader()}
          <tbody
            className={`table-row-group ${
              isLandscape ? activeFont.tableClassLandscape : activeFont.tableClassPortrait
            }`}
          >
            {manifestGroups.flatMap((group) =>
              group.parcels.map((p, idx) =>
                renderParcelRow(
                  p,
                  idx + 1,
                  `m-row-${group.key}-${p.id}-${idx}`,
                  `${group.key}::${p.id}::${idx}`
                )
              )
            )}
          </tbody>
        </table>

        {manifestGroups[0] && renderSignatureFooter(manifestGroups[0], 'sign-footer')}
      </div>

      {/* แถบเครื่องมือควบคุมการพิมพ์ (Toolbar) - ซ่อนอัตโนมัติเมื่อพิมพ์ */}
      <header className="no-print bg-white border-b border-slate-200 px-4 py-2.5 shrink-0 text-slate-900 shadow-xs">
        <div className="max-w-[1400px] mx-auto flex flex-col gap-2">
          {/* แถวที่ 1: หัวเรื่อง + ปุ่มหลัก */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 w-full">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                <Printer className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight truncate">
                    ตัวอย่างการพิมพ์ใบนำส่งหอพัก
                  </h2>
                  <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                    A4 {isLandscape ? 'แนวนอน' : 'แนวตั้ง'}
                  </span>
                  {isSeparateMode && (
                    <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                      แยก {separateDormCount} ชุด
                    </span>
                  )}
                  <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                    {totalPagesCount} หน้า
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate">
                  {currentDormSummaryText} · รวม {totalDisplayedParcels} ชิ้น · ขอบกระดาษ {activeMargin.vMm}/{activeMargin.hMm} มม.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              <button
                type="button"
                onClick={() => setShowLayoutPanel((v) => !v)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-xl border transition-colors flex items-center gap-1.5 cursor-pointer ${
                  showLayoutPanel
                    ? 'bg-slate-100 border-slate-300 text-slate-900'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">ตัวกรอง & จัดหน้า</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="min-h-[36px] px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
              >
                <Printer className="w-4 h-4" />
                <span>
                  {isSeparateMode
                    ? `สั่งพิมพ์ทุกหอ (${separateDormCount} ชุด)`
                    : 'สั่งพิมพ์ (Print A4)'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="min-h-[36px] px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl border border-slate-300 transition-colors flex items-center gap-1 cursor-pointer"
                aria-label="ปิดหน้าต่างตัวอย่าง"
                title="ปิด (Esc)"
              >
                <X className="w-4 h-4" />
                <span className="hidden sm:inline">ปิด</span>
              </button>
            </div>
          </div>

          {/* แถวที่ 2: แผงควบคุมการพิมพ์แยกหอพัก / สถานะ / วันที่รับเข้า / การจัดหน้า & รูปแบบ */}
          {showLayoutPanel && (
            <div className="pt-2 border-t border-slate-100 flex flex-col gap-2">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2">
                {/* 1. ปุ่มพิมพ์แยกทุกหอพัก + Dropdown เลือกหอพัก */}
                <div className="flex flex-col gap-1 bg-emerald-50/70 border border-emerald-200 rounded-xl p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-emerald-950 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-emerald-700" />
                      หอพักที่ต้องการพิมพ์
                    </span>
                    <button
                      type="button"
                      onClick={() => setPrintDormitory(SEPARATE_BY_DORM_VALUE)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                        isSeparateMode
                          ? 'bg-emerald-700 text-white border-emerald-800'
                          : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                      }`}
                    >
                      พิมพ์แยกทุกหอ (1 ชุด/หอ)
                    </button>
                  </div>
                  <select
                    id="print-dorm-select"
                    value={printDormitory}
                    onChange={(e) => setPrintDormitory(e.target.value)}
                    className="w-full bg-white border border-emerald-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-900 focus:outline-none focus:border-emerald-600 cursor-pointer"
                  >
                    <option value={SEPARATE_BY_DORM_VALUE}>
                      พิมพ์แยกทีละหอพัก (ทุกหอ · {dormCountMap.size} ชุด · {sourceParcels.length} ชิ้น)
                    </option>
                    <option value="ALL">
                      ทุกหอพักรวมกัน ({sourceParcels.length} ชิ้น)
                    </option>
                    {dormitoryOptions.map((dormName) => {
                      const count = dormCountMap.get(dormName) || 0;
                      const theme = getDormitoryTheme(dormName);
                      return (
                        <option key={dormName} value={dormName}>
                          {dormName} ({theme.basketCode}) · {count} ชิ้น
                        </option>
                      );
                    })}
                    {(dormCountMap.get('ยังไม่ระบุหอพัก') || 0) > 0 && (
                      <option value="ยังไม่ระบุหอพัก">
                        ยังไม่ระบุหอพัก · {dormCountMap.get('ยังไม่ระบุหอพัก')} ชิ้น
                      </option>
                    )}
                  </select>
                </div>

                {/* 2. เลือกพิมพ์ตามสถานะพัสดุ */}
                <div className="flex flex-col gap-1 bg-slate-50 border border-slate-200 rounded-xl p-2">
                  <label
                    htmlFor="print-status-select"
                    className="text-[11px] font-bold text-slate-700 flex items-center gap-1"
                  >
                    <Filter className="w-3.5 h-3.5 text-slate-500" />
                    สถานะพัสดุที่พิมพ์
                  </label>
                  {onStatusChange && statusFilterOptions ? (
                    <select
                      id="print-status-select"
                      value={selectedStatus}
                      onChange={(e) => onStatusChange(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-none focus:border-slate-700 cursor-pointer"
                    >
                      {statusFilterOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="px-2 py-1 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg truncate">
                      {selectedStatusLabel}
                    </div>
                  )}
                </div>

                {/* 3. วันที่รับเข้า + การเรียงลำดับ */}
                <div className="flex flex-col gap-1 bg-slate-50 border border-slate-200 rounded-xl p-2">
                  <div className="flex items-center justify-between gap-1">
                    <label
                      htmlFor="print-date-input"
                      className="text-[11px] font-bold text-slate-700 flex items-center gap-1"
                    >
                      <CalendarIcon className="w-3.5 h-3.5 text-slate-500" />
                      วันที่รับเข้า
                    </label>
                    {onDateChange && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onDateChange('')}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                            !selectedDate
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          ทุกวัน
                        </button>
                        <button
                          type="button"
                          onClick={() => onDateChange(todayIso)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                            selectedDate === todayIso
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
                          }`}
                        >
                          วันนี้
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {onDateChange ? (
                      <div ref={calendarContainerRef} className="relative flex-1 min-w-0">
                        <button
                          id="print-date-input"
                          type="button"
                          onClick={() => {
                            if (selectedDate) {
                              const parts = selectedDate.split('-');
                              if (parts.length === 3) {
                                const y = parseInt(parts[0], 10);
                                const m = parseInt(parts[1], 10) - 1;
                                if (!isNaN(y) && !isNaN(m)) {
                                  setCalViewYearAD(y);
                                  setCalViewMonth(m);
                                }
                              }
                            }
                            setIsThaiCalendarOpen((v) => !v);
                          }}
                          className="w-full min-w-0 bg-white border border-slate-300 hover:border-slate-500 rounded-lg px-2 py-1 pr-7 text-left text-[11px] font-semibold text-slate-900 flex items-center justify-between gap-1 cursor-pointer focus:outline-none focus:border-slate-700"
                        >
                          <span className={`truncate ${selectedDate ? 'text-slate-900' : 'text-slate-500 font-normal'}`}>
                            {selectedDate ? formatThaiDateDisplay(selectedDate) : 'เลือกวันที่ (ทุกวัน)'}
                          </span>
                          <CalendarIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        </button>

                        {selectedDate && (
                          <button
                            type="button"
                            aria-label="ล้างวันที่รับเข้า"
                            onClick={() => {
                              onDateChange('');
                              setIsThaiCalendarOpen(false);
                            }}
                            className="absolute right-6 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}

                        {isThaiCalendarOpen && (
                          <div className="absolute z-50 mt-1.5 left-0 w-72 bg-white border border-slate-300 rounded-2xl shadow-2xl p-3 space-y-2.5">
                            <div className="flex items-center justify-between gap-1">
                              <button
                                type="button"
                                aria-label="เดือนก่อนหน้า"
                                onClick={() => {
                                  if (calViewMonth === 0) {
                                    setCalViewMonth(11);
                                    setCalViewYearAD((y) => y - 1);
                                  } else {
                                    setCalViewMonth((m) => m - 1);
                                  }
                                }}
                                className="p-1 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>

                              <div className="flex items-center gap-1">
                                <select
                                  aria-label="เลือกเดือนภาษาไทย"
                                  value={calViewMonth}
                                  onChange={(e) => setCalViewMonth(Number(e.target.value))}
                                  className="px-1.5 py-0.5 text-[11px] font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none cursor-pointer"
                                >
                                  {THAI_MONTHS.map((mName, idx) => (
                                    <option key={mName} value={idx}>
                                      {mName}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  aria-label="เลือกปี พ.ศ."
                                  value={calViewYearAD}
                                  onChange={(e) => setCalViewYearAD(Number(e.target.value))}
                                  className="px-1.5 py-0.5 text-[11px] font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none cursor-pointer"
                                >
                                  {yearOptionsAD.map((yAD) => (
                                    <option key={yAD} value={yAD}>
                                      พ.ศ. {yAD + 543}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <button
                                type="button"
                                aria-label="เดือนถัดไป"
                                onClick={() => {
                                  if (calViewMonth === 11) {
                                    setCalViewMonth(0);
                                    setCalViewYearAD((y) => y + 1);
                                  } else {
                                    setCalViewMonth((m) => m + 1);
                                  }
                                }}
                                className="p-1 rounded-lg hover:bg-slate-100 text-slate-700 cursor-pointer"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>

                            <div className="grid grid-cols-7 gap-0.5 text-center">
                              {THAI_WEEKDAYS.map((wd) => (
                                <div key={wd} className="text-[10px] font-bold text-slate-500 py-0.5">
                                  {wd}
                                </div>
                              ))}
                              {calendarDays.map((day, idx) => {
                                if (day === null) {
                                  return <div key={`cal-empty-${idx}`} className="h-7" />;
                                }
                                const cellIso = `${calViewYearAD}-${String(
                                  calViewMonth + 1
                                ).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                                const isSelected = selectedDate === cellIso;
                                const isToday = todayIso === cellIso;

                                return (
                                  <button
                                    key={cellIso}
                                    type="button"
                                    onClick={() => {
                                      onDateChange(cellIso);
                                      setIsThaiCalendarOpen(false);
                                    }}
                                    className={`h-7 rounded-lg text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'bg-emerald-700 text-white font-bold shadow-xs'
                                        : isToday
                                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-300 font-bold'
                                        : 'text-slate-800 hover:bg-slate-100'
                                    }`}
                                  >
                                    {day}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  onDateChange('');
                                  setIsThaiCalendarOpen(false);
                                }}
                                className="px-2.5 py-1 text-[10.5px] font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                              >
                                เว้นว่าง (ทุกวัน)
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const now = new Date();
                                  setCalViewYearAD(now.getFullYear());
                                  setCalViewMonth(now.getMonth());
                                  onDateChange(todayIso);
                                  setIsThaiCalendarOpen(false);
                                }}
                                className="px-2.5 py-1 text-[10.5px] font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer"
                              >
                                เลือกวันนี้
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="flex-1 px-2 py-1 text-xs font-mono bg-white border border-slate-200 rounded-lg">
                        {selectedDate ? formatThaiDateDisplay(selectedDate) : 'ทุกวัน'}
                      </span>
                    )}
                    {onSortChange && sortOptions && (
                      <div className="relative shrink-0" title="เรียงลำดับรายการ">
                        <ArrowUpDown className="w-3 h-3 text-slate-400 pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2" />
                        <select
                          aria-label="เรียงลำดับรายการพิมพ์"
                          value={selectedSort}
                          onChange={(e) => onSortChange(e.target.value)}
                          className="pl-5 pr-1.5 py-1 bg-white border border-slate-300 rounded-lg text-[10.5px] font-semibold text-slate-800 max-w-[130px] focus:outline-none cursor-pointer"
                        >
                          {sortOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label.split(' [')[0]}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. การจัดหน้า รูปแบบการพิมพ์ */}
                <div className="flex flex-col gap-1 bg-slate-50 border border-slate-200 rounded-xl p-2">
                  <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                    <LayoutTemplate className="w-3.5 h-3.5 text-slate-500" />
                    การจัดหน้า & รูปแบบการพิมพ์
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setOrientation('portrait')}
                      className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        !isLandscape
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      แนวตั้ง
                    </button>
                    <button
                      type="button"
                      onClick={() => setOrientation('landscape')}
                      className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                        isLandscape
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      แนวนอน
                    </button>
                  </div>
                </div>
              </div>

              {/* แถวตัวเลือกย่อย: ความหนาแน่น / ขนาดตัวอักษร / ขอบกระดาษ / ช่องลงนาม / ซูม */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  {/* ความหนาแน่นแถว */}
                  <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                    <span className="px-1.5 text-[10px] font-semibold text-slate-500">แถว:</span>
                    {(
                      [
                        { v: 'compact', label: 'กะทัดรัด' },
                        { v: 'normal', label: 'ปกติ' },
                        { v: 'comfortable', label: 'กว้าง' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.v}
                        type="button"
                        onClick={() => setDensity(opt.v)}
                        className={`px-2 py-0.5 rounded text-[10.5px] font-semibold cursor-pointer ${
                          density === opt.v
                            ? 'bg-white text-emerald-800 font-bold shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* ขนาดตัวอักษร */}
                  <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                    <span className="px-1.5 text-[10px] font-semibold text-slate-500">ตัวอักษร:</span>
                    {(['small', 'normal', 'large'] as PrintFontSize[]).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setFontSize(sz)}
                        className={`px-2 py-0.5 rounded text-[10.5px] font-semibold cursor-pointer ${
                          fontSize === sz
                            ? 'bg-white text-emerald-800 font-bold shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {FONT_SIZE_CONFIG[sz].label}
                      </button>
                    ))}
                  </div>

                  {/* ระยะขอบกระดาษ */}
                  <div className="flex items-center gap-1 bg-slate-100 border border-slate-200 rounded-lg p-0.5">
                    <span className="px-1.5 text-[10px] font-semibold text-slate-500">ขอบ:</span>
                    {(['narrow', 'normal', 'wide'] as PrintMarginPreset[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMarginPreset(m)}
                        className={`px-2 py-0.5 rounded text-[10.5px] font-semibold cursor-pointer ${
                          marginPreset === m
                            ? 'bg-white text-emerald-800 font-bold shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {MARGIN_CONFIG[m].label}
                      </button>
                    ))}
                  </div>

                  {/* แสดงช่องลงนามท้ายชุด */}
                  <button
                    type="button"
                    onClick={() => setShowSignatureFooter((v) => !v)}
                    className={`px-2.5 py-1 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                      showSignatureFooter
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <PenLine className="w-3 h-3" />
                    <span>ช่องลงนามท้ายชุด: {showSignatureFooter ? 'แสดง' : 'ซ่อน'}</span>
                  </button>
                </div>

                {/* ซูม */}
                <div className="flex items-center bg-slate-100 border border-slate-200 rounded-lg px-1.5 py-0.5 gap-1 text-slate-700 ml-auto">
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.max(50, z - 10))}
                    disabled={zoomLevel <= 50}
                    className="p-0.5 text-slate-500 hover:text-slate-800 disabled:opacity-40 cursor-pointer"
                    aria-label="ลดขนาดตัวอย่าง"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono font-bold text-[10.5px] w-14 text-center">
                    ซูม {zoomLevel}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoomLevel((z) => Math.min(130, z + 10))}
                    disabled={zoomLevel >= 130}
                    className="p-0.5 text-slate-500 hover:text-slate-800 disabled:opacity-40 cursor-pointer"
                    aria-label="เพิ่มขนาดตัวอย่าง"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomLevel(100)}
                    className="px-1.5 py-0.5 text-[10px] bg-white hover:bg-slate-50 rounded border border-slate-200 cursor-pointer font-medium"
                  >
                    100%
                  </button>
                </div>
              </div>

              {/* แถบข้ามไปยังแต่ละชุดหอพักอย่างรวดเร็วเมื่ออยู่ในโหมดพิมพ์แยกทุกหอ */}
              {isSeparateMode && manifestGroups.length > 1 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pt-1 border-t border-slate-100">
                  <span className="text-[10.5px] font-bold text-slate-500 shrink-0">
                    ข้ามไปดูชุด:
                  </span>
                  {manifestGroups.map((g, idx) => (
                    <button
                      key={`jump-${g.key}`}
                      type="button"
                      onClick={() => handleJumpToGroup(g.key)}
                      className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10.5px] font-bold cursor-pointer hover:opacity-90 ${g.theme.bgClass} ${g.theme.borderClass} ${g.theme.textClass}`}
                    >
                      <span
                        className="w-2 h-2 rounded-full border border-slate-900/20 shrink-0"
                        style={{ backgroundColor: g.theme.hexColor }}
                      />
                      <span>
                        ชุด {idx + 1}: {g.theme.name} ({g.parcels.length})
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* พื้นที่แสดงตัวอย่างเอกสาร A4 แยกทีละหน้า (แยก 1 ชุดต่อหอพักเมื่อเลือกพิมพ์แยก) */}
      <main
        ref={scrollContainerRef}
        className="flex-1 overflow-auto print-preview-scroll-area p-4 sm:p-6 lg:p-8 flex justify-center items-start bg-slate-100"
      >
        <div
          style={{
            transform: zoomLevel !== 100 ? `scale(${zoomLevel / 100})` : undefined,
            transformOrigin: 'top center',
            transition: 'transform 0.15s ease-out',
          }}
          className="manifest-pages-stack flex flex-col items-center gap-6"
        >
          {resolvedPages.map(
            ({
              group,
              groupIdx,
              totalGroups,
              chunk,
              pageNumber,
              totalPages,
              isFirstPageOfGroup,
              isLastPageOfGroup,
              pageKey,
            }) => {
              const colSpan = isLandscape ? 8 : 7;

              return (
                <section
                  key={pageKey}
                  data-preview-group-start={isFirstPageOfGroup ? group.key : undefined}
                  aria-label={`ใบนำส่ง ${group.dormitory === 'ALL' ? 'ทุกหอพักรวม' : group.theme.name} หน้าที่ ${pageNumber} จาก ${totalPages}`}
                  style={{
                    width: `${pageWidthPx}px`,
                    minHeight: `${pageHeightPx}px`,
                    padding: `${padVPx}px ${padHPx}px`,
                  }}
                  className="manifest-a4-page bg-white text-slate-900 shadow-xl rounded-sm border border-slate-300 flex flex-col box-border shrink-0"
                >
                  {/* แถวบนสุด: ชุดหอพัก + เลขหน้าที่ */}
                  <div className="flex items-center justify-between gap-2 mb-1 pb-1 border-b border-slate-200 text-xs font-mono shrink-0">
                    <span className="text-[10.5px] font-semibold text-slate-700 truncate">
                      {isSeparateMode && totalGroups > 1
                        ? `ชุดที่ ${groupIdx + 1} / ${totalGroups} · ${group.theme.name} (${group.theme.basketCode})`
                        : group.dormitory === 'ALL'
                        ? 'ใบนำส่งรวมทุกหอพัก'
                        : `${group.theme.name} (${group.theme.basketCode})`}
                    </span>
                    <span className="font-extrabold text-xs text-slate-900 tabular-nums shrink-0 px-2 py-0.5 rounded bg-slate-100 border border-slate-300 print-page-number">
                      หน้าที่ {pageNumber} / {totalPages}
                    </span>
                  </div>

                  {/* หัวกระดาษ (พิมพ์ซ้ำทุกหน้า) */}
                  {renderDocumentHeader(group)}

                  {/* ตารางรายการพัสดุสำหรับหน้านี้ */}
                  <div className="w-full overflow-hidden">
                    <table className="w-full table-fixed border-collapse text-left border border-slate-400 bg-white">
                      {renderTableHeader()}
                      <tbody
                        className={`table-row-group ${
                          isLandscape
                            ? activeFont.tableClassLandscape
                            : activeFont.tableClassPortrait
                        }`}
                      >
                        {chunk.parcels.length === 0 ? (
                          <tr>
                            <td
                              colSpan={colSpan}
                              className="py-8 text-center text-slate-500 border border-slate-300"
                            >
                              ไม่มีรายการพัสดุที่ตรงกับเงื่อนไขในขณะนี้
                            </td>
                          </tr>
                        ) : (
                          chunk.parcels.map((p, idxInPage) =>
                            renderParcelRow(
                              p,
                              chunk.startIndex + idxInPage + 1,
                              `${pageKey}::${p.id}::${idxInPage}`
                            )
                          )
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* กล่องลงนามส่งมอบ-รับมอบท้ายชุดหอพัก (แสดงหน้าสุดท้ายของแต่ละหอพัก) */}
                  {showSignatureFooter && isLastPageOfGroup && renderSignatureFooter(group)}
                </section>
              );
            }
          )}
        </div>
      </main>
    </div>,
    document.body
  );
};
