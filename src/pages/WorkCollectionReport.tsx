import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TrendingUp,
  TrendingDown,
  RefreshCcw,
  Printer,
  Download,
  Calendar,
  Search,
  ChevronLeft,
  ChevronRight,
  Users,
  Layers,
  ArrowUpRight,
  Wallet,
  XCircle
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { GlobalLoader } from '../components/ui/GlobalLoader';

interface ClientOption {
  id: string;
  party_name: string;
  sr_no: string;
}

interface RawTxn {
  id: string;
  party_id: string;
  transaction_date: string;
  remarks: string;
  credit: number;
  debit: number;
}

type FilterMode = 'daily' | 'monthly' | 'yearly' | 'custom';
type ActiveTab = 'period' | 'clients' | 'entries';
type EntryTypeFilter = 'all' | 'work' | 'receive';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formatLocalDateKey = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const getTodayKey = () => formatLocalDateKey(new Date());

const getYesterdayKey = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return formatLocalDateKey(d);
};

const parseQtyRate = (remarks?: string): { qty: number; rate: number } | null => {
  if (!remarks) return null;
  const match = remarks.match(/(\d+(?:\.\d+)?)\s*\*\s*(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const qty = parseFloat(match[1]);
  const rate = parseFloat(match[2]);
  if (isNaN(qty) || isNaN(rate)) return null;
  return { qty, rate };
};

const formatCurrency = (val: number) => `₹ ${Math.round(Math.abs(val)).toLocaleString('en-IN')}`;

const csvCell = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;

const WorkCollectionReport = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();

  const [{ currentYear, currentMonth }] = useState(() => {
    const d = new Date();
    return { currentYear: d.getFullYear(), currentMonth: d.getMonth() };
  });

  const [filterMode, setFilterMode] = useState<FilterMode>('monthly');
  const [dailyDate, setDailyDate] = useState<string>(getTodayKey);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentMonth);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return formatLocalDateKey(d);
  });
  const [customTo, setCustomTo] = useState<string>(getTodayKey);
  const [selectedClientId, setSelectedClientId] = useState<string>('all');

  const [activeTab, setActiveTab] = useState<ActiveTab>('period');
  const [entryTypeFilter, setEntryTypeFilter] = useState<EntryTypeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 25;

  const [clients, setClients] = useState<ClientOption[]>([]);
  const clientsRef = useRef<ClientOption[]>([]);
  const clientsLoadedRef = useRef<boolean>(false);
  const [todayRows, setTodayRows] = useState<RawTxn[]>([]);
  const [periodRows, setPeriodRows] = useState<RawTxn[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYear + 1; y >= currentYear - 5; y--) {
      years.push(y);
    }
    return years;
  }, [currentYear]);

  const clientMap = useMemo(() => {
    const map = new Map<string, ClientOption>();
    clients.forEach(c => map.set(c.id, c));
    return map;
  }, [clients]);

  const dateRange = useMemo(() => {
    let start: Date;
    let end: Date;
    let label = '';

    if (filterMode === 'daily') {
      const [y, m, d] = (dailyDate || getTodayKey()).split('-').map(Number);
      start = new Date(y, m - 1, d, 0, 0, 0, 0);
      end = new Date(y, m - 1, d, 23, 59, 59, 999);
      label = start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    } else if (filterMode === 'monthly') {
      start = new Date(selectedYear, selectedMonth, 1, 0, 0, 0, 0);
      end = new Date(selectedYear, selectedMonth + 1, 0, 23, 59, 59, 999);
      label = `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;
    } else if (filterMode === 'yearly') {
      start = new Date(selectedYear, 0, 1, 0, 0, 0, 0);
      end = new Date(selectedYear, 11, 31, 23, 59, 59, 999);
      label = `Year ${selectedYear}`;
    } else {
      const [fy, fm, fd] = (customFrom || getTodayKey()).split('-').map(Number);
      const [ty, tm, td] = (customTo || getTodayKey()).split('-').map(Number);
      start = new Date(fy, fm - 1, fd, 0, 0, 0, 0);
      end = new Date(ty, tm - 1, td, 23, 59, 59, 999);
      if (end < start) {
        end = new Date(fy, fm - 1, fd, 23, 59, 59, 999);
      }
      label = `${start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })} to ${end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`;
    }

    return { startIso: start.toISOString(), endIso: end.toISOString(), label };
  }, [filterMode, dailyDate, selectedMonth, selectedYear, customFrom, customTo]);

  const fetchNormalClients = useCallback(async (): Promise<ClientOption[]> => {
    if (!user?.id) return [];
    const { data, error } = await supabase
      .from('parties')
      .select('id, party_name, sr_no')
      .eq('user_id', user.id)
      .eq('system_type', 'normal')
      .order('party_name', { ascending: true });

    if (error) throw error;
    const list = (data || []) as ClientOption[];
    clientsRef.current = list;
    clientsLoadedRef.current = true;
    setClients(list);
    return list;
  }, [user?.id]);

  const fetchTransactionsInRange = useCallback(
    async (partyIds: string[], startIso: string, endIso: string): Promise<RawTxn[]> => {
      if (!user?.id || partyIds.length === 0) return [];

      const idChunks: string[][] = [];
      const partyChunkSize = 200;
      for (let i = 0; i < partyIds.length; i += partyChunkSize) {
        idChunks.push(partyIds.slice(i, i + partyChunkSize));
      }

      const allFetched: RawTxn[] = [];
      const pageSize = 1000;

      for (const idChunk of idChunks) {
        let page = 0;
        let hasMore = true;

        while (hasMore) {
          let query = supabase
            .from('transactions')
            .select('id, party_id, transaction_date, remarks, credit, debit')
            .eq('user_id', user.id)
            .or('is_settlement.is.null,is_settlement.eq.false')
            .gte('transaction_date', startIso)
            .lte('transaction_date', endIso);

          if (idChunk.length === 1) {
            query = query.eq('party_id', idChunk[0]);
          } else {
            query = query.in('party_id', idChunk);
          }

          const { data, error } = await query
            .order('transaction_date', { ascending: false })
            .order('created_at', { ascending: false })
            .range(page * pageSize, (page + 1) * pageSize - 1);

          if (error) throw error;

          if (data && data.length > 0) {
            allFetched.push(...(data as RawTxn[]));
            if (data.length < pageSize) {
              hasMore = false;
            } else {
              page++;
            }
          } else {
            hasMore = false;
          }
        }
      }

      return allFetched;
    },
    [user?.id]
  );

  const fetchTodaySummary = useCallback(
    async (clientList: ClientOption[]) => {
      const partyIds = clientList.map(c => c.id);
      if (partyIds.length === 0) {
        setTodayRows([]);
        return;
      }
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date();
      end.setHours(23, 59, 59, 999);

      const rows = await fetchTransactionsInRange(partyIds, start.toISOString(), end.toISOString());
      setTodayRows(rows);
    },
    [fetchTransactionsInRange]
  );

  const loadPeriodReport = useCallback(
    async (isManualRefresh = false) => {
      if (!user?.id) return;
      if (isManualRefresh || clientsLoadedRef.current) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const shouldReloadClients = !clientsLoadedRef.current || isManualRefresh;
        const activeClients = shouldReloadClients
          ? await fetchNormalClients()
          : clientsRef.current;

        const targetIds = selectedClientId === 'all'
          ? activeClients.map(c => c.id)
          : [selectedClientId];

        const [periodResult] = await Promise.all([
          fetchTransactionsInRange(targetIds, dateRange.startIso, dateRange.endIso),
          shouldReloadClients ? fetchTodaySummary(activeClients) : Promise.resolve()
        ]);

        setPeriodRows(periodResult);
      } catch (err) {
        console.error('Error loading Work & Receive report:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      user?.id,
      selectedClientId,
      dateRange.startIso,
      dateRange.endIso,
      fetchNormalClients,
      fetchTransactionsInRange,
      fetchTodaySummary
    ]
  );

  useEffect(() => {
    loadPeriodReport(false);
  }, [loadPeriodReport]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterMode, dailyDate, selectedMonth, selectedYear, customFrom, customTo, selectedClientId, entryTypeFilter, searchQuery, activeTab]);

  // Default tab switches smoothly when switching filter modes
  const handleFilterModeChange = (mode: FilterMode) => {
    setFilterMode(mode);
    if (mode === 'daily' && activeTab === 'period') {
      setActiveTab('entries');
    } else if (mode !== 'daily' && activeTab === 'entries') {
      setActiveTab('period');
    }
  };

  // Today summary metrics
  const todayStats = useMemo(() => {
    let work = 0;
    let receive = 0;
    let workCount = 0;
    let receiveCount = 0;
    let totalQty = 0;

    todayRows.forEach(t => {
      const debit = Number(t.debit || 0);
      const credit = Number(t.credit || 0);
      if (debit > 0) {
        work += debit;
        workCount += 1;
        const parsed = parseQtyRate(t.remarks);
        if (parsed) totalQty += parsed.qty;
      }
      if (credit > 0) {
        receive += credit;
        receiveCount += 1;
      }
    });

    return {
      work,
      receive,
      workCount,
      receiveCount,
      totalCount: todayRows.length,
      totalQty: Math.round(totalQty * 100) / 100,
      net: receive - work
    };
  }, [todayRows]);

  // Selected period summary metrics
  const periodStats = useMemo(() => {
    let work = 0;
    let receive = 0;
    let workCount = 0;
    let receiveCount = 0;
    let totalQty = 0;

    periodRows.forEach(t => {
      const debit = Number(t.debit || 0);
      const credit = Number(t.credit || 0);
      if (debit > 0) {
        work += debit;
        workCount += 1;
        const parsed = parseQtyRate(t.remarks);
        if (parsed) totalQty += parsed.qty;
      }
      if (credit > 0) {
        receive += credit;
        receiveCount += 1;
      }
    });

    return {
      work,
      receive,
      workCount,
      receiveCount,
      totalCount: periodRows.length,
      totalQty: Math.round(totalQty * 100) / 100,
      net: receive - work
    };
  }, [periodRows]);

  // Yearly 12-month breakdown
  const monthlyBreakdown = useMemo(() => {
    const months = MONTH_NAMES.map((name, idx) => ({
      monthIndex: idx,
      monthName: name,
      shortName: SHORT_MONTHS[idx],
      work: 0,
      receive: 0,
      workCount: 0,
      receiveCount: 0,
      qty: 0
    }));

    periodRows.forEach(t => {
      const d = new Date(t.transaction_date);
      if (isNaN(d.getTime())) return;
      const m = d.getMonth();
      const bucket = months[m];
      if (!bucket) return;
      const debit = Number(t.debit || 0);
      const credit = Number(t.credit || 0);
      if (debit > 0) {
        bucket.work += debit;
        bucket.workCount += 1;
        const parsed = parseQtyRate(t.remarks);
        if (parsed) bucket.qty += parsed.qty;
      }
      if (credit > 0) {
        bucket.receive += credit;
        bucket.receiveCount += 1;
      }
    });

    return months;
  }, [periodRows]);

  // Monthly / Custom date-by-date breakdown
  const dailyBreakdown = useMemo(() => {
    const map = new Map<string, {
      dateKey: string;
      displayDate: string;
      work: number;
      receive: number;
      workCount: number;
      receiveCount: number;
      qty: number;
    }>();

    periodRows.forEach(t => {
      const d = new Date(t.transaction_date);
      if (isNaN(d.getTime())) return;
      const key = formatLocalDateKey(d);
      const existing = map.get(key) || {
        dateKey: key,
        displayDate: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', weekday: 'short' }),
        work: 0,
        receive: 0,
        workCount: 0,
        receiveCount: 0,
        qty: 0
      };

      const debit = Number(t.debit || 0);
      const credit = Number(t.credit || 0);
      if (debit > 0) {
        existing.work += debit;
        existing.workCount += 1;
        const parsed = parseQtyRate(t.remarks);
        if (parsed) existing.qty += parsed.qty;
      }
      if (credit > 0) {
        existing.receive += credit;
        existing.receiveCount += 1;
      }
      map.set(key, existing);
    });

    return Array.from(map.values()).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [periodRows]);

  // Client-wise breakdown
  const clientBreakdown = useMemo(() => {
    const map = new Map<string, {
      partyId: string;
      partyName: string;
      srNo: string;
      work: number;
      receive: number;
      workCount: number;
      receiveCount: number;
      qty: number;
    }>();

    periodRows.forEach(t => {
      const c = clientMap.get(t.party_id);
      const existing = map.get(t.party_id) || {
        partyId: t.party_id,
        partyName: c?.party_name || 'Client',
        srNo: c?.sr_no || '-',
        work: 0,
        receive: 0,
        workCount: 0,
        receiveCount: 0,
        qty: 0
      };

      const debit = Number(t.debit || 0);
      const credit = Number(t.credit || 0);
      if (debit > 0) {
        existing.work += debit;
        existing.workCount += 1;
        const parsed = parseQtyRate(t.remarks);
        if (parsed) existing.qty += parsed.qty;
      }
      if (credit > 0) {
        existing.receive += credit;
        existing.receiveCount += 1;
      }
      map.set(t.party_id, existing);
    });

    const q = searchQuery.trim().toLowerCase();
    return Array.from(map.values())
      .filter(item => !q || item.partyName.toLowerCase().includes(q) || item.srNo.toLowerCase().includes(q))
      .sort((a, b) => (b.work + b.receive) - (a.work + a.receive));
  }, [periodRows, clientMap, searchQuery]);

  // Filtered individual entries list
  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodRows.filter(t => {
      const debit = Number(t.debit || 0);
      const credit = Number(t.credit || 0);
      if (entryTypeFilter === 'work' && debit <= 0) return false;
      if (entryTypeFilter === 'receive' && credit <= 0) return false;
      if (q) {
        const partyName = (clientMap.get(t.party_id)?.party_name || '').toLowerCase();
        const remarks = (t.remarks || '').toLowerCase();
        if (!partyName.includes(q) && !remarks.includes(q)) return false;
      }
      return true;
    });
  }, [periodRows, entryTypeFilter, searchQuery, clientMap]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / ITEMS_PER_PAGE));
  const paginatedEntries = useMemo(
    () => filteredEntries.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE),
    [filteredEntries, currentPage]
  );

  const shiftDailyDate = (deltaDays: number) => {
    const [y, m, d] = (dailyDate || getTodayKey()).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + deltaDays);
    setDailyDate(formatLocalDateKey(dt));
  };

  const handleExportCsv = () => {
    const lines: string[] = [];
    const companyTitle = profile?.company_name || 'Business Ledger';

    lines.push([csvCell(companyTitle), csvCell('Work & Receive Report'), csvCell(dateRange.label)].join(','));
    lines.push([
      csvCell('Total Work Billed'),
      csvCell(Math.round(periodStats.work)),
      csvCell('Total Received'),
      csvCell(Math.round(periodStats.receive)),
      csvCell(periodStats.net >= 0 ? 'Extra Received' : 'Pending Receivable'),
      csvCell(Math.round(Math.abs(periodStats.net)))
    ].join(','));
    lines.push('');

    const getNetStatus = (work: number, receive: number) => {
      if (work === 0 && receive === 0) return 'Settled';
      if (receive > work) return 'Extra Received';
      if (work > receive) return 'Pending';
      return 'Settled';
    };

    if (activeTab === 'period' && filterMode === 'yearly') {
      lines.push(['Month', 'Work Entries', 'Work Billed', 'Receive Entries', 'Received', 'Net Amount', 'Net Status', 'Qty'].map(csvCell).join(','));
      monthlyBreakdown.forEach(m => {
        lines.push([
          csvCell(m.monthName),
          m.workCount,
          Math.round(m.work),
          m.receiveCount,
          Math.round(m.receive),
          Math.round(Math.abs(m.receive - m.work)),
          csvCell(getNetStatus(m.work, m.receive)),
          Math.round(m.qty * 100) / 100
        ].join(','));
      });
    } else if (activeTab === 'period' && (filterMode === 'monthly' || filterMode === 'custom')) {
      lines.push(['Date', 'Work Entries', 'Work Billed', 'Receive Entries', 'Received', 'Net Amount', 'Net Status', 'Qty'].map(csvCell).join(','));
      dailyBreakdown.forEach(day => {
        lines.push([
          csvCell(day.dateKey),
          day.workCount,
          Math.round(day.work),
          day.receiveCount,
          Math.round(day.receive),
          Math.round(Math.abs(day.receive - day.work)),
          csvCell(getNetStatus(day.work, day.receive)),
          Math.round(day.qty * 100) / 100
        ].join(','));
      });
    } else if (activeTab === 'clients' || (activeTab === 'period' && filterMode === 'daily')) {
      lines.push(['SR NO', 'Client Name', 'Work Entries', 'Work Billed', 'Receive Entries', 'Received', 'Net Amount', 'Net Status', 'Qty'].map(csvCell).join(','));
      clientBreakdown.forEach(c => {
        lines.push([
          csvCell(c.srNo),
          csvCell(c.partyName),
          c.workCount,
          Math.round(c.work),
          c.receiveCount,
          Math.round(c.receive),
          Math.round(Math.abs(c.receive - c.work)),
          csvCell(getNetStatus(c.work, c.receive)),
          Math.round(c.qty * 100) / 100
        ].join(','));
      });
    } else {
      lines.push(['Date', 'Client Name', 'Type', 'Remarks', 'Qty', 'Rate', 'Work Billed', 'Received'].map(csvCell).join(','));
      filteredEntries.forEach(t => {
        const partyName = clientMap.get(t.party_id)?.party_name || 'Client';
        const parsed = parseQtyRate(t.remarks);
        const isWork = Number(t.debit || 0) > 0;
        lines.push([
          csvCell(formatLocalDateKey(new Date(t.transaction_date))),
          csvCell(partyName),
          csvCell(isWork ? 'Work' : 'Received'),
          csvCell(t.remarks || ''),
          parsed ? parsed.qty : '',
          parsed ? parsed.rate : '',
          Math.round(Number(t.debit || 0)),
          Math.round(Number(t.credit || 0))
        ].join(','));
      });
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Work_Receive_Report_${dateRange.label.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (loading) return <GlobalLoader fullScreen={true} />;

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      {/* Print Header */}
      <div className="hidden print:block border-b-2 border-slate-800 pb-4 mb-6">
        <div className="flex justify-between items-end">
          <div>
            <h1 className="text-2xl font-black text-slate-900 uppercase">{profile?.company_name || 'Business Ledger'}</h1>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Work &amp; Receive Summary Report</p>
          </div>
          <div className="text-right text-xs font-bold text-slate-600">
            <p>Period: {dateRange.label}</p>
            <p>Client: {selectedClientId === 'all' ? 'All Clients' : (clientMap.get(selectedClientId)?.party_name || 'Selected')}</p>
          </div>
        </div>
      </div>

      {/* Screen Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 print:hidden">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 bg-gradient-to-tr from-blue-600 to-emerald-600 rounded-2xl flex items-center justify-center text-white shadow-lg shadow-blue-200 dark:shadow-none">
            <Wallet className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
              Work &amp; Receive Report
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">
              Daily, monthly &amp; yearly summary of work billed and payments received
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadPeriodReport(true)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-bold text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-all shadow-xs"
          >
            <RefreshCcw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-emerald-200 dark:shadow-none"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel (CSV)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-blue-200 dark:shadow-none"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-1.5 px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-rose-100 dark:shadow-none"
          >
            <XCircle className="w-3.5 h-3.5" />
            Exit
          </button>
        </div>
      </div>

      {/* Always-visible Today Quick Strip */}
      <div className="mb-6 bg-gradient-to-r from-slate-900 to-slate-800 dark:from-slate-900 dark:to-slate-950 border border-slate-800 rounded-3xl p-5 text-white shadow-lg print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="px-3 py-1 bg-blue-500/20 border border-blue-400/30 text-blue-300 rounded-full text-[11px] font-black uppercase tracking-wider">
              Today ({new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})
            </span>
            <span className="text-xs sm:text-sm font-semibold text-slate-300">
              {todayStats.totalCount} total entries today (All Clients)
            </span>
          </div>

          <div className="grid grid-cols-3 gap-4 sm:gap-8">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-rose-300">Today&apos;s Work</p>
              <p className="text-lg sm:text-xl font-black text-white">
                {formatCurrency(todayStats.work)}
              </p>
              <p className="text-[10px] text-slate-400 font-semibold">
                {todayStats.workCount} entries{todayStats.totalQty > 0 ? ` • ${todayStats.totalQty} Qty` : ''}
              </p>
            </div>

            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-emerald-300">Today&apos;s Received</p>
              <p className="text-lg sm:text-xl font-black text-emerald-400">
                {formatCurrency(todayStats.receive)}
              </p>
              <p className="text-[10px] text-slate-400 font-semibold">{todayStats.receiveCount} payments</p>
            </div>

            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-300">
                {todayStats.net >= 0 ? 'Today Surplus' : 'Today Pending'}
              </p>
              <p className={`text-lg sm:text-xl font-black ${todayStats.net >= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                {formatCurrency(todayStats.net)}
              </p>
              <p className="text-[10px] text-slate-400 font-semibold">
                {todayStats.net >= 0 ? 'Surplus received' : 'Pending collection'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Controls Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 mb-6 shadow-xs space-y-4 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Mode Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'daily', label: 'Daily / Today' },
                { id: 'monthly', label: 'Month Wise' },
                { id: 'yearly', label: 'Year Wise' },
                { id: 'custom', label: 'Custom Dates' }
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleFilterModeChange(tab.id)}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all border ${
                  filterMode === tab.id
                    ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Client Dropdown */}
          <div className="flex items-center gap-2 w-full lg:w-72">
            <Users className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={selectedClientId}
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none font-bold text-xs sm:text-sm text-slate-800 dark:text-white"
            >
              <option value="all">All Clients ({clients.length})</option>
              {clients.map(c => (
                <option key={c.id} value={c.id}>
                  ({c.sr_no}) {c.party_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Dynamic Date Controls based on filterMode */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3">
          {filterMode === 'daily' && (
            <>
              <button
                type="button"
                onClick={() => shiftDailyDate(-1)}
                className="p-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-600 dark:text-slate-300"
                title="Previous Day"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={dailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                  className="pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => shiftDailyDate(1)}
                className="p-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-slate-600 dark:text-slate-300"
                title="Next Day"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDailyDate(getTodayKey())}
                className={`px-3 py-2 rounded-xl text-xs font-bold border ${
                  dailyDate === getTodayKey()
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setDailyDate(getYesterdayKey())}
                className={`px-3 py-2 rounded-xl text-xs font-bold border ${
                  dailyDate === getYesterdayKey()
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Yesterday
              </button>
            </>
          )}

          {filterMode === 'monthly' && (
            <>
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(Number(e.target.value))}
                className="px-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs sm:text-sm font-bold text-slate-800 dark:text-white outline-none"
              >
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx}>{m}</option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs sm:text-sm font-bold text-slate-800 dark:text-white outline-none"
              >
                {yearOptions.map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => { setSelectedMonth(currentMonth); setSelectedYear(currentYear); }}
                className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => {
                  const prev = new Date(currentYear, currentMonth - 1, 1);
                  setSelectedMonth(prev.getMonth());
                  setSelectedYear(prev.getFullYear());
                }}
                className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Last Month
              </button>
            </>
          )}

          {filterMode === 'yearly' && (
            <>
              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="px-4 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs sm:text-sm font-bold text-slate-800 dark:text-white outline-none"
              >
                {yearOptions.map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setSelectedYear(currentYear)}
                className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                This Year ({currentYear})
              </button>
              <button
                type="button"
                onClick={() => setSelectedYear(currentYear - 1)}
                className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300"
              >
                Last Year ({currentYear - 1})
              </button>
            </>
          )}

          {filterMode === 'custom' && (
            <>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">From:</span>
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none"
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">To:</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none"
                />
              </div>
            </>
          )}

          <span className="ml-auto text-xs font-bold text-slate-400 dark:text-slate-500">
            Showing: <strong className="text-slate-700 dark:text-slate-200">{dateRange.label}</strong>
          </span>
        </div>
      </div>

      {/* 3 Main Period Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-6">
        {/* Card 1: Total Work Billed */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-black uppercase tracking-wider text-rose-600 dark:text-rose-400">
              Total Work Billed
            </span>
            <div className="w-9 h-9 bg-rose-50 dark:bg-rose-950/30 rounded-xl flex items-center justify-center text-rose-600 dark:text-rose-400">
              <TrendingDown className="w-5 h-5" />
            </div>
          </div>
          <h2 className="text-3xl font-black text-slate-900 dark:text-white">
            {formatCurrency(periodStats.work)}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-semibold">
            {periodStats.workCount} work entries
            {periodStats.totalQty > 0 ? ` • ${periodStats.totalQty.toLocaleString('en-IN')} Total Qty` : ''}
          </p>
        </div>

        {/* Card 2: Total Received */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-xs relative overflow-hidden">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Total Received
            </span>
            <div className="w-9 h-9 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <TrendingUp className="w-5 h-5" />
            </div>
          </div>
          <h2 className="text-3xl font-black text-emerald-600 dark:text-emerald-400">
            {formatCurrency(periodStats.receive)}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-semibold">
            {periodStats.receiveCount} payment entries received
          </p>
        </div>

        {/* Card 3: Net Difference */}
        <div
          className={`border rounded-3xl p-6 shadow-xs ${
            periodStats.net >= 0
              ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/40'
              : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40'
          }`}
        >
          <div className="flex items-center justify-between mb-3">
            <span
              className={`text-xs font-black uppercase tracking-wider ${
                periodStats.net >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {periodStats.net >= 0 ? 'Net Extra Received' : 'Net Pending Receivable'}
            </span>
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                periodStats.net >= 0 ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'
              }`}
            >
              <Layers className="w-5 h-5" />
            </div>
          </div>
          <h2
            className={`text-3xl font-black ${
              periodStats.net >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {formatCurrency(periodStats.net)}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-semibold">
            {periodStats.net >= 0
              ? 'Payments exceeded billed work for this period'
              : 'Remaining receivable balance for this period'}
          </p>
        </div>
      </div>

      {/* View Switcher Tabs + Search */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            {filterMode !== 'daily' && (
              <button
                type="button"
                onClick={() => setActiveTab('period')}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                  activeTab === 'period'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {filterMode === 'yearly' ? 'Month-wise Breakdown' : 'Date-wise Breakdown'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('clients')}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                (activeTab === 'clients' || (activeTab === 'period' && filterMode === 'daily'))
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Clients ({clientBreakdown.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('entries')}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                activeTab === 'entries'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              All Entries ({filteredEntries.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'entries' && (
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                {(['all', 'work', 'receive'] as const).map(t => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setEntryTypeFilter(t)}
                    className={`px-3 py-1 rounded-lg text-[11px] font-black transition-all ${
                      entryTypeFilter === t
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {t === 'all' ? 'All' : t === 'work' ? 'Work' : 'Received'}
                  </button>
                ))}
              </div>
            )}

            {(activeTab === 'clients' || activeTab === 'entries' || filterMode === 'daily') && (
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  placeholder="Search client / remarks..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none w-52 sm:w-64"
                />
              </div>
            )}
          </div>
        </div>

        {/* Tab 1A: Yearly -> Month-by-Month Table */}
        {activeTab === 'period' && filterMode === 'yearly' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 text-[11px] font-black uppercase tracking-wider text-slate-500">
                  <th className="px-6 py-4">Month ({selectedYear})</th>
                  <th className="px-6 py-4 text-right">Work Entries</th>
                  <th className="px-6 py-4 text-right">Work Billed</th>
                  <th className="px-6 py-4 text-right">Payments</th>
                  <th className="px-6 py-4 text-right">Received</th>
                  <th className="px-6 py-4 text-right">Net Difference</th>
                  <th className="px-6 py-4 text-right">Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm font-semibold">
                {monthlyBreakdown.map(m => {
                  const net = m.receive - m.work;
                  const hasActivity = m.work > 0 || m.receive > 0;
                  return (
                    <tr
                      key={m.monthIndex}
                      onClick={() => {
                        setSelectedMonth(m.monthIndex);
                        setFilterMode('monthly');
                      }}
                      className={`transition-colors cursor-pointer ${
                        hasActivity
                          ? 'hover:bg-blue-50/40 dark:hover:bg-blue-950/20'
                          : 'opacity-50 hover:bg-slate-50/50 dark:hover:bg-slate-950/20'
                      }`}
                    >
                      <td className="px-6 py-3.5 font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>{m.monthName}</span>
                        {hasActivity && <ArrowUpRight className="w-3.5 h-3.5 text-blue-500 print:hidden" />}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">{m.workCount}</td>
                      <td className="px-6 py-3.5 text-right text-rose-600 dark:text-rose-400 font-bold">
                        {m.work > 0 ? formatCurrency(m.work) : '-'}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">{m.receiveCount}</td>
                      <td className="px-6 py-3.5 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                        {m.receive > 0 ? formatCurrency(m.receive) : '-'}
                      </td>
                      <td
                        className={`px-6 py-3.5 text-right font-black ${
                          net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {hasActivity ? (
                          <>
                            {formatCurrency(net)}
                            {net !== 0 && (
                              <span className="text-[10px] font-bold uppercase ml-1.5 opacity-80">
                                {net > 0 ? 'Extra' : 'Pending'}
                              </span>
                            )}
                          </>
                        ) : '-'}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">
                        {m.qty > 0 ? (Math.round(m.qty * 100) / 100).toLocaleString('en-IN') : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 dark:bg-slate-950/50 border-t-2 border-slate-200 dark:border-slate-700 font-black text-sm">
                  <td className="px-6 py-4 text-slate-900 dark:text-white">Year {selectedYear} Total</td>
                  <td className="px-6 py-4 text-right text-slate-600 dark:text-slate-300">{periodStats.workCount}</td>
                  <td className="px-6 py-4 text-right text-rose-600 dark:text-rose-400">{formatCurrency(periodStats.work)}</td>
                  <td className="px-6 py-4 text-right text-slate-600 dark:text-slate-300">{periodStats.receiveCount}</td>
                  <td className="px-6 py-4 text-right text-emerald-600 dark:text-emerald-400">{formatCurrency(periodStats.receive)}</td>
                  <td
                    className={`px-6 py-4 text-right ${
                      periodStats.net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {formatCurrency(periodStats.net)}
                    {periodStats.net !== 0 && (
                      <span className="text-[10px] font-bold uppercase ml-1.5 opacity-80">
                        {periodStats.net > 0 ? 'Extra' : 'Pending'}
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-right text-slate-600 dark:text-slate-300">
                    {periodStats.totalQty > 0 ? periodStats.totalQty.toLocaleString('en-IN') : '-'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* Tab 1B: Monthly / Custom -> Date-by-Date Table */}
        {activeTab === 'period' && (filterMode === 'monthly' || filterMode === 'custom') && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 text-[11px] font-black uppercase tracking-wider text-slate-500">
                  <th className="px-6 py-4">Date</th>
                  <th className="px-6 py-4 text-right">Work Entries</th>
                  <th className="px-6 py-4 text-right">Work Billed</th>
                  <th className="px-6 py-4 text-right">Payments</th>
                  <th className="px-6 py-4 text-right">Received</th>
                  <th className="px-6 py-4 text-right">Day Net</th>
                  <th className="px-6 py-4 text-right">Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm font-semibold">
                {dailyBreakdown.map(day => {
                  const net = day.receive - day.work;
                  return (
                    <tr
                      key={day.dateKey}
                      onClick={() => {
                        setDailyDate(day.dateKey);
                        handleFilterModeChange('daily');
                      }}
                      className="hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors cursor-pointer"
                    >
                      <td className="px-6 py-3.5 font-bold text-slate-900 dark:text-white flex items-center gap-2 whitespace-nowrap">
                        <span>{day.displayDate}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-blue-500 print:hidden" />
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">{day.workCount}</td>
                      <td className="px-6 py-3.5 text-right text-rose-600 dark:text-rose-400 font-bold">
                        {day.work > 0 ? formatCurrency(day.work) : '-'}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">{day.receiveCount}</td>
                      <td className="px-6 py-3.5 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                        {day.receive > 0 ? formatCurrency(day.receive) : '-'}
                      </td>
                      <td
                        className={`px-6 py-3.5 text-right font-black ${
                          net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatCurrency(net)}
                        {net !== 0 && (
                          <span className="text-[10px] font-bold uppercase ml-1.5 opacity-80">
                            {net > 0 ? 'Extra' : 'Pending'}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">
                        {day.qty > 0 ? (Math.round(day.qty * 100) / 100).toLocaleString('en-IN') : '-'}
                      </td>
                    </tr>
                  );
                })}
                {dailyBreakdown.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-6 py-16 text-center text-slate-400 dark:text-slate-500 italic">
                      No work or payment entries found for this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2 (or Daily Mode's Client Summary): Client-wise Table */}
        {(activeTab === 'clients' || (activeTab === 'period' && filterMode === 'daily')) && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 text-[11px] font-black uppercase tracking-wider text-slate-500">
                  <th className="px-6 py-4">Client</th>
                  <th className="px-6 py-4 text-right">Work Entries</th>
                  <th className="px-6 py-4 text-right">Work Billed</th>
                  <th className="px-6 py-4 text-right">Payments</th>
                  <th className="px-6 py-4 text-right">Received</th>
                  <th className="px-6 py-4 text-right">Period Net</th>
                  <th className="px-6 py-4 text-right">Qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm font-semibold">
                {clientBreakdown.map(c => {
                  const net = c.receive - c.work;
                  return (
                    <tr
                      key={c.partyId}
                      onClick={() => navigate(`/ledger?partyId=${c.partyId}`)}
                      className="hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors cursor-pointer"
                    >
                      <td className="px-6 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black text-slate-400 w-7">{c.srNo}</span>
                          <span className="font-bold text-slate-900 dark:text-white">{c.partyName}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 text-blue-500 print:hidden" />
                        </div>
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">{c.workCount}</td>
                      <td className="px-6 py-3.5 text-right text-rose-600 dark:text-rose-400 font-bold">
                        {c.work > 0 ? formatCurrency(c.work) : '-'}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">{c.receiveCount}</td>
                      <td className="px-6 py-3.5 text-right text-emerald-600 dark:text-emerald-400 font-bold">
                        {c.receive > 0 ? formatCurrency(c.receive) : '-'}
                      </td>
                      <td
                        className={`px-6 py-3.5 text-right font-black ${
                          net >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatCurrency(net)}
                        {net !== 0 && (
                          <span className="text-[10px] font-bold uppercase ml-1.5 opacity-80">
                            {net > 0 ? 'Extra' : 'Pending'}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3.5 text-right text-slate-500">
                        {c.qty > 0 ? (Math.round(c.qty * 100) / 100).toLocaleString('en-IN') : '-'}
                      </td>
                    </tr>
                  );
                })}
                {clientBreakdown.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-6 py-16 text-center text-slate-400 dark:text-slate-500 italic">
                      No client entries found for this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 3: All Individual Entries */}
        {activeTab === 'entries' && (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/30 text-[11px] font-black uppercase tracking-wider text-slate-500">
                    <th className="px-6 py-4">Date</th>
                    <th className="px-6 py-4">Client</th>
                    <th className="px-6 py-4">Remarks / Calculation</th>
                    <th className="px-6 py-4 text-right">Work Billed</th>
                    <th className="px-6 py-4 text-right">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm font-semibold">
                  {paginatedEntries.map(t => {
                    const client = clientMap.get(t.party_id);
                    const debit = Number(t.debit || 0);
                    const credit = Number(t.credit || 0);
                    return (
                      <tr
                        key={t.id}
                        onClick={() => navigate(`/ledger?partyId=${t.party_id}`)}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-950/30 transition-colors cursor-pointer"
                      >
                        <td className="px-6 py-3.5 text-xs font-bold text-slate-500 whitespace-nowrap">
                          {new Date(t.transaction_date).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric'
                          })}
                        </td>
                        <td className="px-6 py-3.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {client?.party_name || 'Client'}
                        </td>
                        <td className="px-6 py-3.5 text-slate-600 dark:text-slate-300">
                          {t.remarks || '-'}
                        </td>
                        <td className="px-6 py-3.5 text-right font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                          {debit > 0 ? formatCurrency(debit) : '-'}
                        </td>
                        <td className="px-6 py-3.5 text-right font-bold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                          {credit > 0 ? formatCurrency(credit) : '-'}
                        </td>
                      </tr>
                    );
                  })}
                  {paginatedEntries.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-16 text-center text-slate-400 dark:text-slate-500 italic">
                        No entries found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/20 print:hidden">
                <p className="text-xs font-bold text-slate-400 uppercase">
                  Page {currentPage} of {totalPages}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    className="p-2 border border-slate-200 dark:border-slate-800 rounded-xl hover:bg-white dark:hover:bg-slate-900 disabled:opacity-30 text-slate-600 dark:text-slate-400"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    className="p-2 border border-slate-200 dark:border-slate-800 rounded-xl hover:bg-white dark:hover:bg-slate-900 disabled:opacity-30 text-slate-600 dark:text-slate-400"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default WorkCollectionReport;
