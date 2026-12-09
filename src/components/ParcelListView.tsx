import React, { useState, useMemo, useEffect } from 'react';
import {
  ClipboardList,
  Package,
  HeartHandshake,
  AlertOctagon,
  HelpCircle,
  CheckCircle2,
  Clock,
  Building2,
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Edit3,
  Trash2,
  Calendar,
  RotateCcw,
  CheckSquare,
  Square,
  ArrowUpDown,
  ListChecks,
  Barcode,
  Check,
  Printer,
} from 'lucide-react';
import { useParcelSystem } from '../context/ParcelSystemContext';
import { DeliveryDateModal } from './DeliveryDateModal';
import { EditInboundParcelModal } from './EditInboundParcelModal';
import { ManifestPrintPreviewModal } from './ManifestPrintPreviewModal';
import {
  Parcel,
  getAvailableDormitories,
  getDormitoryTheme,
  compareDormitoryNatural,
  compareStudentCodeDesc,
  formatStudentCode,
  formatThaiSlashDate,
  isUnknownOwnerParcel,
  isRedHighlightTrackingNumber,
  getRelativeDateString,
  extractParcelLocalYMD,
} from '../types/parcel';

export type ParcelListCategoryKey =
  | 'ALL_REGISTERED'
  | 'INFIRMARY'
  | 'LEGAL'
  | 'UNKNOWN_OWNER'
  | 'DELIVERED'
  | 'UNSIGNED';

type SortOption = 'newest' | 'oldest' | 'dormitory' | 'student_desc';

interface CategoryTabConfig {
  key: ParcelListCategoryKey;
  label: string;
  shortDesc: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
  badgeActiveClass: string;
  badgeInactiveClass: string;
}

const CATEGORY_TABS: CategoryTabConfig[] = [
  {
    key: 'ALL_REGISTERED',
    label: 'พัสดุลงทะเบียนทั้งหมด',
    shortDesc: 'รายการพัสดุที่ลงทะเบียนในระบบทั้งหมด',
    icon: Package,
    activeClass: 'bg-slate-900 text-white border-slate-900 shadow-xs',
    badgeActiveClass: 'bg-white/20 text-white',
    badgeInactiveClass: 'bg-slate-100 text-slate-700',
  },
  {
    key: 'INFIRMARY',
    label: 'พัสดุติดต่องานพยาบาล',
    shortDesc: 'พัสดุยา/เวชภัณฑ์หรือรายการที่ต้องติดต่องานพยาบาล',
    icon: HeartHandshake,
    activeClass: 'bg-amber-600 text-white border-amber-600 shadow-xs',
    badgeActiveClass: 'bg-white/20 text-white',
    badgeInactiveClass: 'bg-amber-100 text-amber-800',
  },
  {
    key: 'LEGAL',
    label: 'พัสดุติดนิติการ',
    shortDesc: 'พัสดุที่ติดนิติการหรือรอตรวจสอบตามระเบียบ',
    icon: AlertOctagon,
    activeClass: 'bg-red-600 text-white border-red-600 shadow-xs',
    badgeActiveClass: 'bg-white/20 text-white',
    badgeInactiveClass: 'bg-red-100 text-red-800',
  },
  {
    key: 'UNKNOWN_OWNER',
    label: 'พัสดุไม่ทราบเจ้าของ',
    shortDesc: 'พัสดุที่ยังไม่มีข้อมูลหรือยังไม่ระบุตัวตนผู้รับ',
    icon: HelpCircle,
    activeClass: 'bg-slate-700 text-white border-slate-700 shadow-xs',
    badgeActiveClass: 'bg-white/20 text-white',
    badgeInactiveClass: 'bg-slate-200 text-slate-700',
  },
  {
    key: 'DELIVERED',
    label: 'พัสดุส่งมอบสำเร็จ',
    shortDesc: 'พัสดุที่นักเรียนหรือผู้แทนลงชื่อรับเรียบร้อยแล้ว',
    icon: CheckCircle2,
    activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-xs',
    badgeActiveClass: 'bg-white/20 text-white',
    badgeInactiveClass: 'bg-emerald-100 text-emerald-800',
  },
  {
    key: 'UNSIGNED',
    label: 'พัสดุยังไม่ลงชื่อรับ',
    shortDesc: 'พัสดุที่ค้างรับและยังไม่ได้บันทึกส่งมอบสำเร็จ',
    icon: Clock,
    activeClass: 'bg-indigo-600 text-white border-indigo-600 shadow-xs',
    badgeActiveClass: 'bg-white/20 text-white',
    badgeInactiveClass: 'bg-indigo-100 text-indigo-800',
  },
];

const UNASSIGNED_DORM_FILTER = '__UNASSIGNED__';

function matchesCategory(parcel: Parcel, categoryKey: ParcelListCategoryKey): boolean {
  switch (categoryKey) {
    case 'ALL_REGISTERED':
      return true;
    case 'INFIRMARY':
      return parcel.status === 'ติดต่องานพยาบาล';
    case 'LEGAL':
      return parcel.status === 'ติดนิติการ';
    case 'UNKNOWN_OWNER':
      return isUnknownOwnerParcel(parcel);
    case 'DELIVERED':
      return parcel.status === 'ส่งมอบสำเร็จ';
    case 'UNSIGNED':
      return parcel.status !== 'ส่งมอบสำเร็จ';
    default:
      return true;
  }
}

function isUnassignedDormitoryName(dorm?: string): boolean {
  const norm = (dorm || '').trim();
  return (
    !norm ||
    norm === '-' ||
    norm === 'ไม่ระบุหอ' ||
    norm === 'ไม่ระบุหอพัก' ||
    norm.includes('รอระบุหอ')
  );
}

function formatTimeFromParcel(parcel: Parcel): string {
  if (parcel.createdAt) {
    const d = new Date(parcel.createdAt);
    if (!isNaN(d.getTime())) {
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  }
  return `${String(parcel.receivedHour ?? 0).padStart(2, '0')}:00`;
}

function getStatusDisplayLabel(status: Parcel['status']): string {
  if (status === 'ลงทะเบียนรับพัสดุ') return 'รอลงชื่อรับพัสดุ';
  if (status === 'ติดนิติการ') return 'พัสดุติดนิติการ';
  return status;
}

const THAI_MONTHS_FULL = [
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

function formatThaiFullDateDisplay(isoDateStr: string): string {
  if (!isoDateStr) return '';
  const parts = isoDateStr.split('-');
  if (parts.length !== 3) return isoDateStr;
  const yearAD = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(yearAD) || isNaN(monthIdx) || isNaN(day) || !THAI_MONTHS_FULL[monthIdx]) {
    return isoDateStr;
  }
  return `${day} ${THAI_MONTHS_FULL[monthIdx]} ${yearAD + 543}`;
}

function buildPaginationItems(current: number, total: number): (number | 'ellipsis-left' | 'ellipsis-right')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const items: (number | 'ellipsis-left' | 'ellipsis-right')[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) items.push('ellipsis-left');
  for (let p = left; p <= right; p++) {
    items.push(p);
  }
  if (right < total - 1) items.push('ellipsis-right');
  items.push(total);
  return items;
}

export const ParcelListView: React.FC = () => {
  const {
    students,
    parcels,
    currentMember,
    canCurrentMemberEdit,
    canCurrentMemberDelete,
    updateParcelStatus,
    bulkUpdateParcelStatus,
    deleteParcel,
  } = useParcelSystem();

  const [activeCategory, setActiveCategory] = useState<ParcelListCategoryKey>('ALL_REGISTERED');
  const [selectedDormitory, setSelectedDormitory] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');

  // Pagination state
  const [pageSize, setPageSize] = useState<number>(15);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Selection & Modals state
  const [selectedParcelIds, setSelectedParcelIds] = useState<string[]>([]);
  const [deliveryModalParcel, setDeliveryModalParcel] = useState<Parcel | null>(null);
  const [isDeliveryModalOpen, setIsDeliveryModalOpen] = useState<boolean>(false);
  const [isBatchDeliveryModalOpen, setIsBatchDeliveryModalOpen] = useState<boolean>(false);
  const [editingParcel, setEditingParcel] = useState<Parcel | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);

  // Bulk Sign-Off Modal state (ลงชื่อรับพัสดุจำนวนมาก)
  const [isBulkSignModalOpen, setIsBulkSignModalOpen] = useState<boolean>(false);
  const [bulkSignMode, setBulkSignMode] = useState<'list' | 'scan'>('list');
  const [bulkSignDorm, setBulkSignDorm] = useState<string>('ALL');
  const [bulkSignSearch, setBulkSignSearch] = useState<string>('');
  const [bulkSignSelectedIds, setBulkSignSelectedIds] = useState<string[]>([]);
  const [bulkSignScanText, setBulkSignScanText] = useState<string>('');
  const [bulkSignDate, setBulkSignDate] = useState<string>(() => getRelativeDateString(0));
  const [bulkSignNote, setBulkSignNote] = useState<string>('');
  const [isBulkSubmitting, setIsBulkSubmitting] = useState<boolean>(false);

  // Print Preview Modal state (เหมือนใบนำส่ง)
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState<boolean>(false);
  const [printSelectedOnly, setPrintSelectedOnly] = useState<boolean>(false);

  const todayIsoStr = useMemo(() => getRelativeDateString(0), []);
  const yesterdayIsoStr = useMemo(() => getRelativeDateString(1), []);
  const todayThaiDisplay = useMemo(() => formatThaiFullDateDisplay(todayIsoStr), [todayIsoStr]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPrintSelectedOnly(false);
        setIsPrintPreviewOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const availableDormitories = useMemo(() => {
    const rawList = getAvailableDormitories(students, parcels);
    return rawList.filter((d) => !isUnassignedDormitoryName(d));
  }, [students, parcels]);

  const hasUnassignedParcels = useMemo(
    () => parcels.some((p) => isUnassignedDormitoryName(p.dormitory)),
    [parcels]
  );

  // พัสดุที่ผ่านตัวกรองคำค้นหา (ใช้ร่วมกับการคำนวณนับแยกหอพักและหมวดหมู่)
  const searchMatchedParcels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return parcels;
    return parcels.filter((p) => {
      const haystack = [
        p.trackingNumber,
        p.studentCode,
        formatStudentCode(p.studentCode),
        p.studentFullName,
        p.nickname,
        p.gradeRoom,
        p.dormitory,
        p.dormRoom,
        p.courier,
        p.category,
        p.status,
        getStatusDisplayLabel(p.status),
        p.note,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [parcels, searchQuery]);

  // จำนวนรายการในแต่ละแท็บ (ตามตัวกรองหอพัก + คำค้นหาปัจจุบัน)
  const categoryCounts = useMemo(() => {
    const counts: Record<ParcelListCategoryKey, number> = {
      ALL_REGISTERED: 0,
      INFIRMARY: 0,
      LEGAL: 0,
      UNKNOWN_OWNER: 0,
      DELIVERED: 0,
      UNSIGNED: 0,
    };

    for (const p of searchMatchedParcels) {
      if (selectedDormitory !== 'ALL') {
        if (selectedDormitory === UNASSIGNED_DORM_FILTER) {
          if (!isUnassignedDormitoryName(p.dormitory)) continue;
        } else if ((p.dormitory || '').trim() !== selectedDormitory) {
          continue;
        }
      }

      counts.ALL_REGISTERED++;
      if (p.status === 'ติดต่องานพยาบาล') counts.INFIRMARY++;
      if (p.status === 'ติดนิติการ') counts.LEGAL++;
      if (isUnknownOwnerParcel(p)) counts.UNKNOWN_OWNER++;
      if (p.status === 'ส่งมอบสำเร็จ') counts.DELIVERED++;
      if (p.status !== 'ส่งมอบสำเร็จ') counts.UNSIGNED++;
    }

    return counts;
  }, [searchMatchedParcels, selectedDormitory]);

  // จำนวนรายการแยกตามหอพักในหมวดหมู่ปัจจุบัน
  const dormitoryCountsInCategory = useMemo(() => {
    const map = new Map<string, number>();
    let unassignedCount = 0;
    let totalInCategory = 0;

    for (const p of searchMatchedParcels) {
      if (!matchesCategory(p, activeCategory)) continue;
      totalInCategory++;
      const dorm = (p.dormitory || '').trim();
      if (isUnassignedDormitoryName(dorm)) {
        unassignedCount++;
      } else {
        map.set(dorm, (map.get(dorm) || 0) + 1);
      }
    }

    return { map, unassignedCount, totalInCategory };
  }, [searchMatchedParcels, activeCategory]);

  // กรองตามหมวดหมู่ + คำค้นหา และเรียงลำดับ (ก่อนกรองหอพัก เพื่อให้หน้าตัวอย่างการพิมพ์สลับหอพักได้เหมือนใบนำส่ง)
  const categoryAndSearchSortedParcels = useMemo(() => {
    const filtered = searchMatchedParcels.filter((p) => matchesCategory(p, activeCategory));
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === 'oldest') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      }
      if (sortBy === 'dormitory') {
        const dormCmp = compareDormitoryNatural(a.dormitory || '', b.dormitory || '');
        if (dormCmp !== 0) return dormCmp;
        const roomCmp = (a.dormRoom || '').localeCompare(b.dormRoom || '', 'th', { numeric: true });
        if (roomCmp !== 0) return roomCmp;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      if (sortBy === 'student_desc') {
        const codeCmp = compareStudentCodeDesc(a.studentCode, b.studentCode);
        if (codeCmp !== 0) return codeCmp;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      // newest
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return sorted;
  }, [searchMatchedParcels, activeCategory, sortBy]);

  // กรองตามหอพักที่เลือกสำหรับตาราง
  const filteredAndSortedParcels = useMemo(() => {
    if (selectedDormitory === 'ALL') {
      return categoryAndSearchSortedParcels;
    }
    if (selectedDormitory === UNASSIGNED_DORM_FILTER) {
      return categoryAndSearchSortedParcels.filter((p) => isUnassignedDormitoryName(p.dormitory));
    }
    return categoryAndSearchSortedParcels.filter(
      (p) => (p.dormitory || '').trim() === selectedDormitory
    );
  }, [categoryAndSearchSortedParcels, selectedDormitory]);

  // รีเซ็ตหน้าเป็นหน้า 1 เมื่อเปลี่ยนหมวดหมู่ หอพัก คำค้นหา การเรียง หรือจำนวนต่อหน้า
  useEffect(() => {
    setCurrentPage(1);
    setSelectedParcelIds([]);
  }, [activeCategory, selectedDormitory, searchQuery, sortBy, pageSize]);

  // ป้องกันหน้าปัจจุบันเกินจำนวนหน้าทั้งหมดเมื่อมีการลบข้อมูล
  const effectivePageSize = pageSize === -1 ? Math.max(1, filteredAndSortedParcels.length) : pageSize;
  const totalItems = filteredAndSortedParcels.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / effectivePageSize));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const startIndex = (currentPage - 1) * effectivePageSize;
  const endIndex = Math.min(startIndex + effectivePageSize, totalItems);
  const paginatedParcels = useMemo(
    () => filteredAndSortedParcels.slice(startIndex, endIndex),
    [filteredAndSortedParcels, startIndex, endIndex]
  );

  const paginationItems = useMemo(
    () => buildPaginationItems(currentPage, totalPages),
    [currentPage, totalPages]
  );

  const selectedParcelsList = useMemo(() => {
    const set = new Set(selectedParcelIds);
    return parcels.filter((p) => set.has(p.id));
  }, [parcels, selectedParcelIds]);

  const unsignedFilteredParcels = useMemo(
    () => filteredAndSortedParcels.filter((p) => p.status !== 'ส่งมอบสำเร็จ'),
    [filteredAndSortedParcels]
  );

  const isAllUnsignedFilteredSelected =
    unsignedFilteredParcels.length > 0 &&
    unsignedFilteredParcels.every((p) => selectedParcelIds.includes(p.id));

  const isAllOnPageSelected =
    paginatedParcels.length > 0 &&
    paginatedParcels.every((p) => selectedParcelIds.includes(p.id));

  const handleToggleSelectPage = () => {
    if (isAllOnPageSelected) {
      const pageIdSet = new Set(paginatedParcels.map((p) => p.id));
      setSelectedParcelIds((prev) => prev.filter((id) => !pageIdSet.has(id)));
    } else {
      const next = new Set(selectedParcelIds);
      for (const p of paginatedParcels) {
        next.add(p.id);
      }
      setSelectedParcelIds(Array.from(next));
    }
  };

  const handleToggleSelectAllUnsignedFiltered = () => {
    if (isAllUnsignedFilteredSelected) {
      const unsignedSet = new Set(unsignedFilteredParcels.map((p) => p.id));
      setSelectedParcelIds((prev) => prev.filter((id) => !unsignedSet.has(id)));
    } else {
      const next = new Set(selectedParcelIds);
      for (const p of unsignedFilteredParcels) {
        next.add(p.id);
      }
      setSelectedParcelIds(Array.from(next));
    }
  };

  const handleToggleSelectOne = (parcelId: string) => {
    setSelectedParcelIds((prev) =>
      prev.includes(parcelId) ? prev.filter((id) => id !== parcelId) : [...prev, parcelId]
    );
  };

  const handleConfirmDelivery = async (deliveredDate: string, note?: string) => {
    if (!deliveryModalParcel) return;
    await updateParcelStatus(
      deliveryModalParcel.id,
      'ส่งมอบสำเร็จ',
      note !== undefined ? note : deliveryModalParcel.note,
      deliveredDate
    );
  };

  const handleConfirmBatchDelivery = async (deliveredDate: string, note?: string) => {
    if (selectedParcelIds.length === 0) return;
    await bulkUpdateParcelStatus(selectedParcelIds, 'ส่งมอบสำเร็จ', deliveredDate, note);
    setSelectedParcelIds([]);
  };

  // รายการพัสดุที่ยังไม่ลงชื่อรับทั้งหมดสำหรับ Modal ลงชื่อรับพัสดุจำนวนมาก
  const allUnsignedParcels = useMemo(
    () => parcels.filter((p) => p.status !== 'ส่งมอบสำเร็จ'),
    [parcels]
  );

  const bulkModalFilteredUnsigned = useMemo(() => {
    const q = bulkSignSearch.trim().toLowerCase();
    return allUnsignedParcels.filter((p) => {
      if (bulkSignDorm !== 'ALL') {
        if (bulkSignDorm === UNASSIGNED_DORM_FILTER) {
          if (!isUnassignedDormitoryName(p.dormitory)) return false;
        } else if ((p.dormitory || '').trim() !== bulkSignDorm) {
          return false;
        }
      }
      if (!q) return true;
      return [
        p.trackingNumber,
        p.studentCode,
        formatStudentCode(p.studentCode),
        p.studentFullName,
        p.nickname,
        p.dormitory,
        p.category,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [allUnsignedParcels, bulkSignDorm, bulkSignSearch]);

  const bulkScanMatchResult = useMemo(() => {
    const tokens = bulkSignScanText
      .split(/[\n,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const uniqueTokens = Array.from(new Set(tokens));
    const matchedMap = new Map<string, Parcel>();
    const unmatched: string[] = [];
    const alreadyDelivered: string[] = [];

    for (const token of uniqueTokens) {
      const upper = token.toUpperCase();
      const unsignedMatches = allUnsignedParcels.filter((p) => {
        const tn = (p.trackingNumber || '').trim().toUpperCase();
        const id = (p.id || '').trim().toUpperCase();
        if (tn === upper || id === upper) return true;
        if (upper.length >= 6 && (tn.endsWith(upper) || id.endsWith(upper))) return true;
        return false;
      });

      if (unsignedMatches.length > 0) {
        for (const m of unsignedMatches) {
          matchedMap.set(m.id, m);
        }
        continue;
      }

      const deliveredMatch = parcels.find((p) => {
        if (p.status !== 'ส่งมอบสำเร็จ') return false;
        const tn = (p.trackingNumber || '').trim().toUpperCase();
        const id = (p.id || '').trim().toUpperCase();
        return tn === upper || id === upper;
      });

      if (deliveredMatch) {
        alreadyDelivered.push(token);
      } else {
        unmatched.push(token);
      }
    }

    return {
      totalTokens: uniqueTokens.length,
      matchedParcels: Array.from(matchedMap.values()),
      unmatched,
      alreadyDelivered,
    };
  }, [bulkSignScanText, allUnsignedParcels, parcels]);

  const handleOpenBulkSignModal = () => {
    setBulkSignDorm(selectedDormitory);
    setBulkSignSearch('');
    setBulkSignDate(todayIsoStr);
    setBulkSignNote('');
    setBulkSignScanText('');
    const preSelectedUnsigned = selectedParcelIds.filter((id) =>
      allUnsignedParcels.some((p) => p.id === id)
    );
    setBulkSignSelectedIds(preSelectedUnsigned);
    setBulkSignMode('list');
    setIsBulkSignModalOpen(true);
  };

  const handleToggleBulkModalAllVisible = () => {
    const visibleIds = bulkModalFilteredUnsigned.map((p) => p.id);
    const allChecked =
      visibleIds.length > 0 && visibleIds.every((id) => bulkSignSelectedIds.includes(id));
    if (allChecked) {
      const visibleSet = new Set(visibleIds);
      setBulkSignSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const next = new Set(bulkSignSelectedIds);
      for (const id of visibleIds) next.add(id);
      setBulkSignSelectedIds(Array.from(next));
    }
  };

  const handleConfirmBulkSignModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetIds =
      bulkSignMode === 'scan'
        ? bulkScanMatchResult.matchedParcels.map((p) => p.id)
        : bulkSignSelectedIds;

    if (targetIds.length === 0 || !bulkSignDate) return;
    setIsBulkSubmitting(true);
    try {
      await bulkUpdateParcelStatus(
        targetIds,
        'ส่งมอบสำเร็จ',
        bulkSignDate,
        bulkSignNote.trim() || undefined
      );
      setSelectedParcelIds([]);
      setBulkSignSelectedIds([]);
      setIsBulkSignModalOpen(false);
    } finally {
      setIsBulkSubmitting(false);
    }
  };

  const handleDeleteOne = async (parcel: Parcel) => {
    if (!canCurrentMemberDelete) return;
    if (!window.confirm(`ยืนยันลบพัสดุ ${parcel.trackingNumber} ออกจากระบบหรือไม่?`)) {
      return;
    }
    await deleteParcel(parcel.id);
    setSelectedParcelIds((prev) => prev.filter((id) => id !== parcel.id));
  };

  const activeCategoryMeta = CATEGORY_TABS.find((t) => t.key === activeCategory) || CATEGORY_TABS[0];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-100">
              <ClipboardList className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
                รายการพัสดุ
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {activeCategoryMeta.shortDesc} · ทั้งหมดในระบบ{' '}
                <span className="font-mono font-bold text-slate-800 tabular-nums">
                  {parcels.length.toLocaleString()}
                </span>{' '}
                รายการ
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(() => {
            const allTab = CATEGORY_TABS[0];
            const AllIcon = allTab.icon;
            const isAllActive = activeCategory === allTab.key;
            const allCount = categoryCounts[allTab.key];

            return (
              <button
                type="button"
                onClick={() => setActiveCategory(allTab.key)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  isAllActive
                    ? allTab.activeClass
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <AllIcon className="w-4 h-4 shrink-0" />
                <span>{allTab.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-extrabold tabular-nums ${
                    isAllActive ? allTab.badgeActiveClass : allTab.badgeInactiveClass
                  }`}
                >
                  {allCount.toLocaleString()}
                </span>
              </button>
            );
          })()}

          {canCurrentMemberEdit && (
            <button
              type="button"
              onClick={handleOpenBulkSignModal}
              disabled={allUnsignedParcels.length === 0}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <ListChecks className="w-4 h-4" />
              <span>ลงชื่อรับพัสดุจำนวนมาก</span>
            </button>
          )}

          {canCurrentMemberEdit && selectedParcelIds.length > 0 && (
            <button
              type="button"
              onClick={() => setIsBatchDeliveryModalOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>ลงชื่อรับที่เลือก ({selectedParcelIds.length} รายการ)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setPrintSelectedOnly(false);
              setIsPrintPreviewOpen(true);
            }}
            disabled={filteredAndSortedParcels.length === 0}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4 text-emerald-400" />
            <span>พิมพ์ใบรายการ (Print A4)</span>
          </button>
        </div>
      </div>

      {/* Category Tabs (5 หมวดหมู่ย่อย) */}
      <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORY_TABS.filter((tab) => tab.key !== 'ALL_REGISTERED').map((tab) => {
            const Icon = tab.icon;
            const isActive = activeCategory === tab.key;
            const count = categoryCounts[tab.key];

            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveCategory(tab.key)}
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? tab.activeClass
                    : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                <span
                  className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-extrabold tabular-nums ${
                    isActive ? tab.badgeActiveClass : tab.badgeInactiveClass
                  }`}
                >
                  {count.toLocaleString()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Dormitory Separation + Search + Sort Controls */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          {/* Search Input */}
          <div className="md:col-span-5 relative">
            <label htmlFor="parcel-list-search" className="sr-only">
              ค้นหาพัสดุในตาราง
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="parcel-list-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาเลขพัสดุ, รหัสนักเรียน, ชื่อ-สกุล, ชื่อเล่น, ห้อง..."
              className="w-full min-h-[42px] pl-10 pr-9 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="ล้างคำค้นหา"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Dormitory Filter Dropdown (แยกหอพัก) */}
          <div className="md:col-span-4 relative">
            <label htmlFor="parcel-list-dorm-select" className="sr-only">
              แยกตามหอพัก
            </label>
            <Building2 className="w-4 h-4 text-indigo-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              id="parcel-list-dorm-select"
              value={selectedDormitory}
              onChange={(e) => setSelectedDormitory(e.target.value)}
              className="w-full min-h-[42px] pl-10 pr-8 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="ALL">
                ทุกหอพัก ({dormitoryCountsInCategory.totalInCategory.toLocaleString()} รายการ)
              </option>
              {availableDormitories.map((dorm) => {
                const theme = getDormitoryTheme(dorm);
                const c = dormitoryCountsInCategory.map.get(dorm) || 0;
                return (
                  <option key={dorm} value={dorm}>
                    {dorm} ({theme.basketCode}) · {c.toLocaleString()} รายการ
                  </option>
                );
              })}
              {hasUnassignedParcels && (
                <option value={UNASSIGNED_DORM_FILTER}>
                  ส่วนกลาง / ไม่ระบุหอพัก ({dormitoryCountsInCategory.unassignedCount.toLocaleString()} รายการ)
                </option>
              )}
            </select>
          </div>

          {/* Sort Dropdown */}
          <div className="md:col-span-3 relative">
            <label htmlFor="parcel-list-sort-select" className="sr-only">
              เรียงลำดับข้อมูล
            </label>
            <ArrowUpDown className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              id="parcel-list-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="w-full min-h-[42px] pl-10 pr-4 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none cursor-pointer"
            >
              <option value="newest">เรียง: รับเข้าล่าสุดก่อน</option>
              <option value="oldest">เรียง: รับเข้าเก่าสุดก่อน</option>
              <option value="dormitory">เรียง: แยกตามหอพัก / ห้อง</option>
              <option value="student_desc">เรียง: รหัสนักเรียน (มาก → น้อย)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Data Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {/* Table Top Info Bar */}
        <div className="px-4 py-3 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-700">
            <span className="font-bold text-slate-900">{activeCategoryMeta.label}</span>
            {selectedDormitory !== 'ALL' && (
              <>
                <span className="text-slate-300">/</span>
                <span className="font-bold text-indigo-700">
                  {selectedDormitory === UNASSIGNED_DORM_FILTER
                    ? 'ส่วนกลาง / ไม่ระบุหอพัก'
                    : selectedDormitory}
                </span>
              </>
            )}
            <span className="text-slate-300">·</span>
            <span className="font-mono tabular-nums text-slate-600">
              {totalItems === 0
                ? 'พบ 0 รายการ'
                : `แสดง ${startIndex + 1} - ${endIndex} จากทั้งหมด ${totalItems.toLocaleString()} รายการ`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="parcel-list-page-size" className="text-slate-500 font-medium whitespace-nowrap">
              แสดงหน้าละ:
            </label>
            <select
              id="parcel-list-page-size"
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-none focus:border-slate-900 cursor-pointer"
            >
              <option value={10}>10</option>
              <option value={15}>15</option>
              <option value={20}>20</option>
              <option value={30}>30</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={-1}>ทั้งหมด</option>
            </select>
          </div>
        </div>

        {/* Bulk Selection & Batch Sign-Off Bar */}
        {canCurrentMemberEdit && (unsignedFilteredParcels.length > 0 || selectedParcelIds.length > 0) && (
          <div className="px-4 py-2.5 bg-emerald-50/70 border-b border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {unsignedFilteredParcels.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleSelectAllUnsignedFiltered}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    isAllUnsignedFilteredSelected
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white hover:bg-emerald-50 text-emerald-900 border-emerald-300'
                  }`}
                >
                  {isAllUnsignedFilteredSelected ? (
                    <CheckSquare className="w-3.5 h-3.5" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isAllUnsignedFilteredSelected
                      ? `ยกเลิกเลือกที่ยังไม่ลงชื่อรับ (${unsignedFilteredParcels.length})`
                      : `เลือกที่ยังไม่ลงชื่อรับทั้งหมดตามตัวกรอง (${unsignedFilteredParcels.length})`}
                  </span>
                </button>
              )}

              {selectedParcelIds.length > 0 && (
                <span className="font-mono font-bold text-emerald-950 tabular-nums">
                  เลือกแล้ว {selectedParcelIds.length.toLocaleString()} รายการ
                </span>
              )}
            </div>

            {selectedParcelIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedParcelIds([])}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  ล้างที่เลือก
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintSelectedOnly(true);
                    setIsPrintPreviewOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-emerald-400" />
                  <span>พิมพ์ที่เลือก ({selectedParcelIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsBatchDeliveryModalOpen(true)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>ลงชื่อรับพัสดุที่เลือก ({selectedParcelIds.length} รายการ)</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Table Body */}
        {paginatedParcels.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
              <Package className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-800">
                ไม่พบรายการพัสดุตามเงื่อนไขที่เลือก
              </p>
              <p className="text-xs text-slate-500">
                ลองเปลี่ยนหมวดหมู่ เลือกหอพักอื่น หรือล้างคำค้นหา
              </p>
            </div>
            {(activeCategory !== 'ALL_REGISTERED' || selectedDormitory !== 'ALL' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('ALL_REGISTERED');
                  setSelectedDormitory('ALL');
                  setSearchQuery('');
                }}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>ล้างตัวกรองทั้งหมด</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                  {canCurrentMemberEdit && (
                    <th className="py-3 px-3 w-10 text-center">
                      <button
                        type="button"
                        onClick={handleToggleSelectPage}
                        aria-label={isAllOnPageSelected ? 'ยกเลิกเลือกทั้งหน้า' : 'เลือกทั้งหน้า'}
                        className="inline-flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        {isAllOnPageSelected ? (
                          <CheckSquare className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
                  )}
                  <th className="py-3 px-3 w-14 text-center whitespace-nowrap">ลำดับ</th>
                  <th className="py-3 px-3 whitespace-nowrap">เลขพัสดุ / ขนส่ง</th>
                  <th className="py-3 px-3 whitespace-nowrap">รหัสนักเรียน</th>
                  <th className="py-3 px-3 whitespace-nowrap">ชื่อ-นามสกุลนักเรียน</th>
                  <th className="py-3 px-3 whitespace-nowrap">หอพัก</th>
                  <th className="py-3 px-3 whitespace-nowrap">ประเภท / หมายเหตุ</th>
                  <th className="py-3 px-3 whitespace-nowrap">วันที่รับเข้า / ลงชื่อรับ</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">การจัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedParcels.map((parcel, idx) => {
                  const rowNum = startIndex + idx + 1;
                  const dormTheme = getDormitoryTheme(parcel.dormitory);
                  const isSelected = selectedParcelIds.includes(parcel.id);
                  const isUnknown = isUnknownOwnerParcel(parcel);
                  const isRedTrack = isRedHighlightTrackingNumber(parcel.trackingNumber, parcel);
                  const isDelivered = parcel.status === 'ส่งมอบสำเร็จ';

                  const isReceivedToday =
                    extractParcelLocalYMD(parcel) === todayIsoStr ||
                    parcel.receivedDate === todayIsoStr;
                  const isStaffOrAdmin =
                    currentMember?.role === 'ผู้ดูแลระบบ' ||
                    currentMember?.role === 'เจ้าหน้าที่';
                  const canEditThisParcel = canCurrentMemberEdit && (isStaffOrAdmin || isReceivedToday);

                  return (
                    <tr
                      key={parcel.id}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-emerald-50/50'
                          : parcel.status === 'ติดนิติการ'
                          ? 'bg-red-50/30 hover:bg-red-50/60'
                          : parcel.status === 'ติดต่องานพยาบาล'
                          ? 'bg-amber-50/30 hover:bg-amber-50/60'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {canCurrentMemberEdit && (
                        <td className="py-3 px-3 text-center align-top">
                          <button
                            type="button"
                            onClick={() => handleToggleSelectOne(parcel.id)}
                            aria-label={`เลือกพัสดุ ${parcel.trackingNumber}`}
                            className="inline-flex items-center justify-center text-slate-400 hover:text-slate-800 cursor-pointer mt-0.5"
                          >
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>
                      )}

                      <td className="py-3 px-3 text-center font-mono font-bold text-slate-500 tabular-nums align-top">
                        {rowNum}
                      </td>

                      <td className="py-3 px-3 align-top">
                        <div
                          className={`font-mono font-bold text-xs tabular-nums ${
                            isRedTrack ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {parcel.trackingNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{parcel.courier}</div>
                      </td>

                      <td className="py-3 px-3 font-mono font-semibold text-slate-700 tabular-nums align-top whitespace-nowrap">
                        {isUnknown ? '-' : formatStudentCode(parcel.studentCode)}
                      </td>

                      <td className="py-3 px-3 align-top min-w-[170px]">
                        <div className="font-bold text-slate-900">
                          {parcel.studentFullName || 'ไม่ทราบชื่อผู้รับ'}
                          {parcel.nickname ? (
                            <span className="font-normal text-slate-500 ml-1">
                              ({parcel.nickname})
                            </span>
                          ) : null}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          ชั้น {parcel.gradeRoom || '-'}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-bold border ${dormTheme.bgClass} ${dormTheme.textClass}`}
                          style={{ borderColor: dormTheme.hexColor }}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: dormTheme.hexColor }}
                          />
                          <span>{parcel.dormitory || 'ไม่ระบุหอพัก'}</span>
                        </span>
                      </td>

                      <td className="py-3 px-3 align-top max-w-[240px]">
                        <div className="font-semibold text-slate-800">{parcel.category || '-'}</div>
                        {parcel.note && (
                          <div className="text-[11px] text-slate-500 truncate mt-0.5" title={parcel.note}>
                            หมายเหตุ: {parcel.note}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 align-top whitespace-nowrap font-mono tabular-nums">
                        <div className="text-slate-800 font-semibold">
                          รับเข้า: {formatThaiSlashDate(parcel.receivedDate)}{' '}
                          <span className="text-slate-500 font-normal">
                            {formatTimeFromParcel(parcel)} น.
                          </span>
                        </div>
                        {isDelivered ? (
                          <div className="text-[11px] text-emerald-700 font-bold mt-0.5">
                            เซ็นรับ: {formatThaiSlashDate(parcel.deliveredDate || parcel.receivedDate || parcel.updatedAt)}
                          </div>
                        ) : (
                          <div className="text-[11px] text-indigo-700 font-medium mt-0.5 font-sans">
                            รอลงชื่อรับพัสดุ
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-right align-top whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canCurrentMemberEdit && !isDelivered && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeliveryModalParcel(parcel);
                                setIsDeliveryModalOpen(true);
                              }}
                              title="บันทึกส่งมอบสำเร็จ / ลงชื่อรับพัสดุ"
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>เซ็นรับ</span>
                            </button>
                          )}

                          {canCurrentMemberEdit && isDelivered && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeliveryModalParcel(parcel);
                                setIsDeliveryModalOpen(true);
                              }}
                              title="แก้ไขวันที่รับพัสดุ"
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              <span>วันที่รับ</span>
                            </button>
                          )}

                          {canCurrentMemberEdit && (
                            <button
                              type="button"
                              disabled={!canEditThisParcel}
                              onClick={() => {
                                setEditingParcel(parcel);
                                setIsEditModalOpen(true);
                              }}
                              title={
                                canEditThisParcel
                                  ? 'แก้ไขรายละเอียดหรือสถานะพัสดุ'
                                  : 'แก้ไขได้เฉพาะพัสดุที่รับเข้าวันนี้เท่านั้น'
                              }
                              className={`p-1.5 rounded-lg border transition-colors ${
                                canEditThisParcel
                                  ? 'bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white border-blue-200 cursor-pointer'
                                  : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                              }`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {canCurrentMemberDelete && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteOne(parcel)}
                              title="ลบรายการพัสดุ"
                              aria-label={`ลบพัสดุ ${parcel.trackingNumber}`}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {!canCurrentMemberEdit && !canCurrentMemberDelete && (
                            <span className="text-[11px] text-slate-400 font-medium">ดูข้อมูลเท่านั้น</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Controls Bar */}
        {totalItems > 0 && (
          <div className="px-4 py-3.5 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="text-slate-600 font-mono tabular-nums">
              รายการที่ <strong className="text-slate-900">{startIndex + 1}</strong> -{' '}
              <strong className="text-slate-900">{endIndex}</strong> จากทั้งหมด{' '}
              <strong className="text-slate-900">{totalItems.toLocaleString()}</strong> รายการ · หน้า{' '}
              <strong className="text-slate-900">{currentPage}</strong> /{' '}
              <strong className="text-slate-900">{totalPages}</strong>
            </div>

            {pageSize !== -1 && (
              <nav aria-label="ตัวแบ่งหน้ารายการพัสดุ" className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage <= 1}
                  aria-label="หน้าแรก"
                  className="min-h-[34px] min-w-[34px] px-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ChevronsLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>ก่อนหน้า</span>
                </button>

                {paginationItems.map((item, idx) =>
                  typeof item === 'number' ? (
                    <button
                      key={`page-${item}`}
                      type="button"
                      onClick={() => setCurrentPage(item)}
                      aria-current={currentPage === item ? 'page' : undefined}
                      className={`min-h-[34px] min-w-[34px] px-2.5 rounded-lg border font-mono font-bold tabular-nums transition-colors cursor-pointer ${
                        currentPage === item
                          ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                          : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      {item}
                    </button>
                  ) : (
                    <span key={`${item}-${idx}`} className="px-1.5 text-slate-400 font-mono select-none">
                      ...
                    </span>
                  )
                )}

                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                >
                  <span>ถัดไป</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage >= totalPages}
                  aria-label="หน้าสุดท้าย"
                  className="min-h-[34px] min-w-[34px] px-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer transition-colors"
                >
                  <ChevronsRight className="w-4 h-4" />
                </button>
              </nav>
            )}
          </div>
        )}

        {/* แถบปุ่มพิมพ์เอกสารแบบใบนำส่งท้ายตาราง */}
        {totalItems > 0 && (
          <div className="px-4 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-600">
              <p className="font-bold text-slate-900">
                พิมพ์ใบรายการนำส่งและเซ็นรับพัสดุ (Print A4)
              </p>
              <p className="text-slate-500 mt-0.5">
                แสดงตัวอย่างการพิมพ์เหมือนใบนำส่งหอพัก รองรับกระดาษ A4 แนวตั้งและแนวนอน
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPrintSelectedOnly(false);
                setIsPrintPreviewOpen(true);
              }}
              className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold rounded-xl transition-all inline-flex items-center justify-center gap-2 cursor-pointer shadow-sm shrink-0"
            >
              <Printer className="w-4 h-4 text-emerald-400" />
              <span>พิมพ์ใบรายการ (Print A4)</span>
            </button>
          </div>
        )}
      </div>

      {/* Edit Parcel Modal */}
      <EditInboundParcelModal
        isOpen={isEditModalOpen}
        parcel={editingParcel}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingParcel(null);
        }}
      />

      {/* Single Delivery Date Modal */}
      <DeliveryDateModal
        isOpen={isDeliveryModalOpen}
        onClose={() => {
          setIsDeliveryModalOpen(false);
          setDeliveryModalParcel(null);
        }}
        parcel={deliveryModalParcel}
        onConfirm={handleConfirmDelivery}
      />

      {/* Batch Delivery Date Modal (จากแถวที่เลือกในตาราง) */}
      <DeliveryDateModal
        isOpen={isBatchDeliveryModalOpen}
        onClose={() => setIsBatchDeliveryModalOpen(false)}
        parcel={null}
        parcelsList={selectedParcelsList}
        isBatch={true}
        onConfirm={handleConfirmBatchDelivery}
      />

      {/* Bulk Sign-Off Modal (ลงชื่อรับพัสดุจำนวนมากแบบเลือกรายการหรือสแกน/วางหลายเลขพัสดุ) */}
      {isBulkSignModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-sign-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[92vh] shadow-2xl border border-slate-200 overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-gradient-to-r from-emerald-600 to-teal-700 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                  <ListChecks className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="bulk-sign-modal-title" className="text-base sm:text-lg font-bold">
                    ลงชื่อรับพัสดุจำนวนมาก
                  </h2>
                  <p className="text-xs text-emerald-100">
                    เลือกรายการที่ยังไม่ลงชื่อรับ หรือสแกน/วางหลายเลขพัสดุเพื่อบันทึกส่งมอบพร้อมกัน
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="ปิดหน้าต่าง"
                onClick={() => setIsBulkSignModalOpen(false)}
                className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mode Switcher */}
            <div className="px-6 pt-4 pb-2 border-b border-slate-100 flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setBulkSignMode('list')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                  bulkSignMode === 'list'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <CheckSquare className="w-4 h-4" />
                <span>เลือกจากรายการค้างรับ ({allUnsignedParcels.length.toLocaleString()})</span>
              </button>

              <button
                type="button"
                onClick={() => setBulkSignMode('scan')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border cursor-pointer transition-colors ${
                  bulkSignMode === 'scan'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
              >
                <Barcode className="w-4 h-4" />
                <span>สแกน / วางหลายเลขพัสดุ</span>
              </button>
            </div>

            <form onSubmit={handleConfirmBulkSignModal} className="flex-1 overflow-y-auto p-6 space-y-4">
              {bulkSignMode === 'list' ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={bulkSignSearch}
                        onChange={(e) => setBulkSignSearch(e.target.value)}
                        placeholder="ค้นหาเลขพัสดุ, ชื่อ, รหัสนักเรียน..."
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none"
                      />
                    </div>
                    <select
                      value={bulkSignDorm}
                      onChange={(e) => setBulkSignDorm(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none cursor-pointer"
                    >
                      <option value="ALL">ทุกหอพัก</option>
                      {availableDormitories.map((d) => (
                        <option key={`bulk-dorm-${d}`} value={d}>
                          {d}
                        </option>
                      ))}
                      {hasUnassignedParcels && (
                        <option value={UNASSIGNED_DORM_FILTER}>ส่วนกลาง / ไม่ระบุหอพัก</option>
                      )}
                    </select>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                    <button
                      type="button"
                      onClick={handleToggleBulkModalAllVisible}
                      className="font-bold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CheckSquare className="w-4 h-4" />
                      <span>
                        {bulkModalFilteredUnsigned.length > 0 &&
                        bulkModalFilteredUnsigned.every((p) => bulkSignSelectedIds.includes(p.id))
                          ? 'ยกเลิกเลือกที่แสดงทั้งหมด'
                          : `เลือกทั้งหมดที่แสดง (${bulkModalFilteredUnsigned.length} รายการ)`}
                      </span>
                    </button>
                    <span className="font-mono font-bold text-emerald-700 tabular-nums">
                      เลือกแล้ว {bulkSignSelectedIds.length} รายการ
                    </span>
                  </div>

                  <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {bulkModalFilteredUnsigned.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        ไม่พบรายการพัสดุที่รอลงชื่อรับตามเงื่อนไขที่เลือก
                      </div>
                    ) : (
                      bulkModalFilteredUnsigned.map((p) => {
                        const checked = bulkSignSelectedIds.includes(p.id);
                        return (
                          <label
                            key={`bulk-item-${p.id}`}
                            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                              checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setBulkSignSelectedIds((prev) =>
                                    prev.includes(p.id)
                                      ? prev.filter((id) => id !== p.id)
                                      : [...prev, p.id]
                                  )
                                }
                                className="rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                              />
                              <div className="min-w-0">
                                <div className="font-mono font-bold text-slate-900 truncate tabular-nums">
                                  {p.trackingNumber}{' '}
                                  <span className="font-sans font-semibold text-slate-600">
                                    · {p.studentFullName || 'ไม่ทราบชื่อผู้รับ'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {p.dormitory || 'ไม่ระบุหอพัก'} · {p.category}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                              {formatThaiSlashDate(p.receivedDate)}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="bulk-scan-textarea"
                      className="block text-xs font-bold text-slate-800 mb-1.5"
                    >
                      ยิงบาร์โค้ด หรือวางเลขพัสดุ (บรรทัดละ 1 เลข หรือคั่นด้วยช่องว่าง/จุลภาค · รองรับเลขท้าย 6 หลัก)
                    </label>
                    <textarea
                      id="bulk-scan-textarea"
                      rows={5}
                      value={bulkSignScanText}
                      onChange={(e) => setBulkSignScanText(e.target.value)}
                      placeholder={'เช่น\nTH1234567890\nKER987654321\n456789'}
                      className="w-full p-3 bg-slate-50 border border-slate-300 rounded-xl font-mono text-xs text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[11px] text-emerald-700 font-semibold">พบพร้อมลงชื่อรับ</div>
                      <div className="text-base font-mono font-black text-emerald-900 tabular-nums">
                        {bulkScanMatchResult.matchedParcels.length}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[11px] text-slate-600 font-semibold">ส่งมอบแล้วก่อนหน้า</div>
                      <div className="text-base font-mono font-black text-slate-800 tabular-nums">
                        {bulkScanMatchResult.alreadyDelivered.length}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                      <div className="text-[11px] text-amber-800 font-semibold">ไม่พบในระบบ</div>
                      <div className="text-base font-mono font-black text-amber-900 tabular-nums">
                        {bulkScanMatchResult.unmatched.length}
                      </div>
                    </div>
                  </div>

                  {bulkScanMatchResult.unmatched.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                      <strong>เลขที่ไม่พบ:</strong> {bulkScanMatchResult.unmatched.join(', ')}
                    </div>
                  )}
                </div>
              )}

              {/* วันที่รับพัสดุ & หมายเหตุ */}
              <div className="pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-2">
                  <label htmlFor="bulk-sign-date" className="block text-xs font-bold text-slate-800">
                    วันที่รับพัสดุ *
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBulkSignDate(todayIsoStr)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${
                        bulkSignDate === todayIsoStr
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {bulkSignDate === todayIsoStr && <Check className="w-3 h-3" />}
                      <span>วันนี้</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkSignDate(yesterdayIsoStr)}
                      className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer inline-flex items-center gap-1 ${
                        bulkSignDate === yesterdayIsoStr
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {bulkSignDate === yesterdayIsoStr && <Check className="w-3 h-3" />}
                      <span>เมื่อวาน</span>
                    </button>
                    <input
                      id="bulk-sign-date"
                      type="date"
                      value={bulkSignDate}
                      onChange={(e) => setBulkSignDate(e.target.value)}
                      required
                      className="flex-1 min-w-0 px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="bulk-sign-note" className="block text-xs font-bold text-slate-800">
                    หมายเหตุผู้รับ (ถ้ามี)
                  </label>
                  <input
                    id="bulk-sign-note"
                    type="text"
                    value={bulkSignNote}
                    onChange={(e) => setBulkSignNote(e.target.value)}
                    placeholder="เช่น ครูหอพักรับแทน หรือ นักเรียนรับเอง"
                    maxLength={300}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 focus:bg-white focus:border-slate-900 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1">
                    {['นักเรียนรับเอง', 'ครูหอพักรับแทน', 'เพื่อนร่วมห้องรับแทน'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setBulkSignNote(preset)}
                        className={`text-[10px] px-2 py-0.5 rounded border cursor-pointer ${
                          bulkSignNote === preset
                            ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsBulkSignModalOpen(false)}
                  disabled={isBulkSubmitting}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={
                    isBulkSubmitting ||
                    !bulkSignDate ||
                    (bulkSignMode === 'scan'
                      ? bulkScanMatchResult.matchedParcels.length === 0
                      : bulkSignSelectedIds.length === 0)
                  }
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isBulkSubmitting
                      ? 'กำลังบันทึก...'
                      : `ยืนยันลงชื่อรับพัสดุ (${
                          bulkSignMode === 'scan'
                            ? bulkScanMatchResult.matchedParcels.length
                            : bulkSignSelectedIds.length
                        } รายการ)`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* หน้าต่างตัวอย่างการพิมพ์แบบใบนำส่ง (A4 Portrait / Landscape) */}
      <ManifestPrintPreviewModal
        isOpen={isPrintPreviewOpen}
        onClose={() => {
          setIsPrintPreviewOpen(false);
          setPrintSelectedOnly(false);
        }}
        parcels={printSelectedOnly ? selectedParcelsList : filteredAndSortedParcels}
        allStatusFilteredParcels={
          printSelectedOnly
            ? selectedParcelsList
            : selectedDormitory === UNASSIGNED_DORM_FILTER
            ? filteredAndSortedParcels
            : categoryAndSearchSortedParcels
        }
        allParcels={parcels}
        availableDormitories={availableDormitories}
        dormitory={
          printSelectedOnly || selectedDormitory === UNASSIGNED_DORM_FILTER
            ? 'ALL'
            : selectedDormitory
        }
        activeTheme={
          printSelectedOnly ||
          selectedDormitory === 'ALL' ||
          selectedDormitory === UNASSIGNED_DORM_FILTER
            ? getDormitoryTheme('ทุกหอพักรวม')
            : getDormitoryTheme(selectedDormitory)
        }
        printDateDisplay={todayThaiDisplay}
        selectedStatusLabel={
          printSelectedOnly
            ? `${activeCategoryMeta.label} (เฉพาะที่เลือก ${selectedParcelsList.length} รายการ)`
            : activeCategoryMeta.label
        }
        selectedSortLabel={
          sortBy === 'oldest'
            ? 'รับเข้าเก่าสุดก่อน'
            : sortBy === 'dormitory'
            ? 'แยกตามหอพัก / ห้อง'
            : sortBy === 'student_desc'
            ? 'รหัสนักเรียน (มาก → น้อย)'
            : 'รับเข้าล่าสุดก่อน'
        }
      />
    </div>
  );
};
