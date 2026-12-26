import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Search, 
  Database, 
  ArrowLeft, 
  RefreshCcw, 
  Printer, 
  Plus, 
  ChevronDown, 
  ArrowRightLeft, 
  FileText,
  Calendar,
  History,
  Edit2,
  Trash2,
  CheckSquare,
  XCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Check,
  Menu,
  X,
  Building2,
  Send
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { GlobalLoader } from '../components/ui/GlobalLoader';

// Component Imports
import { EditTransactionModal } from '../components/ledger/EditTransactionModal';
import { ConfirmDialog } from '../components/ledger/ConfirmDialog';
import { DcReportModal } from '../components/ledger/DcReportModal';
import { LedgerPrintLayout } from '../components/ledger/LedgerPrintLayout';
import { PrintConfigModal } from '../components/ledger/PrintConfigModal';
import { WhatsAppReportModal } from '../components/ledger/WhatsAppReportModal';

// Hook and Type Imports
import { useLedgerTransactions, type Party } from '../hooks/useLedgerTransactions';

const ITEMS_PER_PAGE = 20;
const HIDDEN_REALTIME_DISCONNECT_MS = 15000;
const IDLE_REALTIME_DISCONNECT_MS = 5 * 60 * 1000;

/**
 * Manages a Realtime subscription so it pauses after hidden/idle periods and
 * resyncs + reconnects when the user returns or interacts.
 */
const attachIdleAwareRealtime = ({
  subscribe,
  disconnect,
  onReconnect
}: {
  subscribe: () => void;
  disconnect: () => void;
  onReconnect: () => void;
}) => {
  let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let isPaused = false;

  const pauseRealtime = () => {
    if (!isPaused) {
      disconnect();
      isPaused = true;
    }
  };

  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (isPaused) {
      isPaused = false;
      onReconnect();
      subscribe();
    }
    idleTimer = setTimeout(pauseRealtime, IDLE_REALTIME_DISCONNECT_MS);
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      if (hiddenTimer) clearTimeout(hiddenTimer);
      hiddenTimer = setTimeout(pauseRealtime, HIDDEN_REALTIME_DISCONNECT_MS);
    } else {
      if (hiddenTimer) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
      resetIdleTimer();
    }
  };

  subscribe();
  idleTimer = setTimeout(pauseRealtime, IDLE_REALTIME_DISCONNECT_MS);

  const interactionEvents = ['pointerdown', 'keydown', 'touchstart'] as const;
  document.addEventListener('visibilitychange', handleVisibilityChange);
  interactionEvents.forEach(evt => window.addEventListener(evt, resetIdleTimer, { passive: true }));

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    interactionEvents.forEach(evt => window.removeEventListener(evt, resetIdleTimer));
    if (hiddenTimer) clearTimeout(hiddenTimer);
    if (idleTimer) clearTimeout(idleTimer);
    disconnect();
  };
};

const formatTime = (dateStr?: string) => {
  if (!dateStr) return '-';
  try {
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return '-';
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  } catch {
    return '-';
  }
};

const getTodayDateStr = () => {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const LedgerView = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user: authUser, profile, isRegularUser } = useAuth();
  
  // Check if current user is Regular account (single-transfer, quantity * rate, final settlement)
  const isLofferUser = isRegularUser;
  
  // Parties state and caching logic
  const [parties, setParties] = useState<Party[]>(() => {
    try {
      const cached = localStorage.getItem('cached_parties');
      return cached ? JSON.parse(cached) : [];
    } catch {
      return [];
    }
  });

  const [loading, setLoading] = useState(() => {
    try {
      const cached = localStorage.getItem('cached_parties');
      return !cached || JSON.parse(cached).length === 0;
    } catch {
      return true;
    }
  });
  
  // Local active ledger navigation states
  const [selectedParty, setSelectedParty] = useState<Party | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isOldRecordsView, setIsOldRecordsView] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  
  // Print Filter & Modal States
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [printFilterType, setPrintFilterType] = useState<'all' | 'date'>('all');
  const [printStartDate, setPrintStartDate] = useState('');
  const [printEndDate, setPrintEndDate] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);

  
  // Entry Form inputs
  const [entryDate, setEntryDate] = useState<string>(getTodayDateStr);
  const [amount, setAmount] = useState('');
  const [remarks, setRemarks] = useState('');
  const [quantity, setQuantity] = useState('');
  const [rate, setRate] = useState('');
  const [linkedParty, setLinkedParty] = useState<Party | null>(null);
  const [linkedSearch, setLinkedSearch] = useState('');
  
  // Autocomplete search states
  const [isLinkedSearchOpen, setIsLinkedSearchOpen] = useState(false);
  const [isHeaderSearchOpen, setIsHeaderSearchOpen] = useState(false);
  const [headerSearch, setHeaderSearch] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Focus and layout refs
  const searchInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const quantityInputRef = useRef<HTMLInputElement>(null);
  const rateInputRef = useRef<HTMLInputElement>(null);
  const linkedSearchRef = useRef<HTMLInputElement>(null);
  const remarksInputRef = useRef<HTMLInputElement>(null);
  const headerSearchRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const headerDropdownRef = useRef<HTMLDivElement>(null);
  const transactionListRef = useRef<HTMLDivElement>(null);
  const prevLengthRef = useRef(0);
  const prevPartyIdRef = useRef<string | null>(null);
  const localToggledIdsRef = useRef<Map<string, number>>(new Map());
  const suppressPartyRealtimeUntilRef = useRef<number>(0);

  const markLocalPartyMutation = useCallback((ms = 2500) => {
    suppressPartyRealtimeUntilRef.current = Math.max(suppressPartyRealtimeUntilRef.current, Date.now() + ms);
  }, []);

  const isLocallyToggled = (id: string) => {
    const expiry = localToggledIdsRef.current.get(id);
    if (!expiry) return false;
    if (Date.now() > expiry) {
      localToggledIdsRef.current.delete(id);
      return false;
    }
    return true;
  };

  // confirmation dialog state passing
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'danger' | 'warning' | 'success';
    onConfirm: () => void;
  }>({ isOpen: false, title: '', message: '', type: 'warning', onConfirm: () => {} });

  // DB Sync logic
  const fetchParties = async () => {
    try {
      let query = supabase.from('parties').select('*').order('party_name', { ascending: true });
      if (authUser?.id) {
        query = query.eq('user_id', authUser.id);
      }
      const { data, error } = await query;
      if (error) throw error;
      const cleanData = (data || []) as Party[];
      setParties(cleanData);
      try {
        localStorage.setItem('cached_parties', JSON.stringify(cleanData));
      } catch (e) {
        console.error('Error caching parties in Ledger:', e);
      }
    } catch (err) {
      console.error(err);
      alert("Error fetching parties (Ledger): " + JSON.stringify(err));
    } finally {
      setLoading(false);
    }
  };

  // Custom ledger transaction operation hook
  const {
    transactions,
    setTransactions,
    loadingTransactions,
    printTransactions,
    closingBalance,
    selectedTnsIds,
    setSelectedTnsIds,
    selectedPartyIds,
    setSelectedPartyIds,
    submitting,
    isDcModalOpen,
    setIsDcModalOpen,
    dcFromDate,
    setDcFromDate,
    dcToDate,
    setDcToDate,
    isDcLoading,
    dcReportData,
    setDcReportData,
    fetchDcReport,
    isEditModalOpen,
    setIsEditModalOpen,
    isEditLinkedSearchOpen,
    setIsEditLinkedSearchOpen,
    editHighlightedIndex,
    setEditHighlightedIndex,
    editFormData,
    setEditFormData,
    fetchTransactions,
    ensurePrintTransactions,
    shouldIgnoreTxRealtimeEvent,
    handleMondayFinal,
    handleBulkMondayFinal,
    handleDeleteTns,
    saveModification,
    handleModifyTns,
    selectEditLinkedParty,
    calculateCommission,
    createTransactionEntry
  } = useLedgerTransactions({
    selectedParty,
    authUser,
    parties,
    fetchParties,
    isOldRecordsView,
    setConfirmDialog,
    markLocalPartyMutation
  });

  const toggleCheckedTns = (tnsId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    localToggledIdsRef.current.set(tnsId, Date.now() + 5000);

    let nextCheckedState = false;

    setTransactions(prev => {
      const updated = prev.map(t => {
        if (t.id === tnsId) {
          nextCheckedState = !t.is_checked;
          return { ...t, is_checked: nextCheckedState };
        }
        return t;
      });

      if (isOldRecordsView && selectedParty) {
        const checkedIds = updated.filter(t => t.is_checked).map(t => t.id);
        localStorage.setItem(`ledger_checked_old_${selectedParty.id}`, JSON.stringify(checkedIds));
      }

      return updated;
    });

    // Finalized transactions in Old Record view cannot be modified in DB (protected by DB trigger)
    if (isOldRecordsView) return;

    supabase
      .from('transactions')
      .update({ is_checked: nextCheckedState })
      .eq('id', tnsId)
      .then(({ error }) => {
        if (error) console.error('Error updating check state in DB:', error);
      });
  };

  const toggleSelectAllChecked = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    const allChecked = transactions.length > 0 && transactions.every(t => t.is_checked);
    const nextCheckedState = !allChecked;
    const tnsIdsToUpdate = transactions
      .filter(t => Boolean(t.is_checked) !== nextCheckedState)
      .map(t => t.id);

    const expiry = Date.now() + 5000;
    tnsIdsToUpdate.forEach(id => localToggledIdsRef.current.set(id, expiry));

    setTransactions(prev => {
      const updated = prev.map(t => ({ ...t, is_checked: nextCheckedState }));

      if (isOldRecordsView && selectedParty) {
        const checkedIds = updated.filter(t => t.is_checked).map(t => t.id);
        localStorage.setItem(`ledger_checked_old_${selectedParty.id}`, JSON.stringify(checkedIds));
      }

      return updated;
    });

    if (isOldRecordsView || tnsIdsToUpdate.length === 0) return;

    const chunkSize = 200;
    for (let i = 0; i < tnsIdsToUpdate.length; i += chunkSize) {
      const chunk = tnsIdsToUpdate.slice(i, i + chunkSize);
      supabase
        .from('transactions')
        .update({ is_checked: nextCheckedState })
        .in('id', chunk)
        .then(({ error }) => {
          if (error) console.error('Error batch updating checked state in DB:', error);
        });
    }
  };

  // Load parties list and click outside listeners on mount
  useEffect(() => {
    fetchParties();

    let partiesChannel: ReturnType<typeof supabase.channel> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const subscribeParties = () => {
      if (!authUser?.id || partiesChannel) return;
      partiesChannel = supabase.channel(`ledger-parties-changes-${authUser.id}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'parties', filter: `user_id=eq.${authUser.id}` }, () => {
          if (Date.now() < suppressPartyRealtimeUntilRef.current) return;
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            fetchParties();
          }, 400);
        })
        .subscribe();
    };

    const disconnectParties = () => {
      if (partiesChannel) {
        supabase.removeChannel(partiesChannel);
        partiesChannel = null;
      }
    };

    const detachRealtime = authUser?.id
      ? attachIdleAwareRealtime({
          subscribe: subscribeParties,
          disconnect: disconnectParties,
          onReconnect: fetchParties
        })
      : () => {};

    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsLinkedSearchOpen(false);
      }
      if (headerDropdownRef.current && !headerDropdownRef.current.contains(event.target as Node)) {
        setIsHeaderSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      if (debounceTimer) clearTimeout(debounceTimer);
      detachRealtime();
    };
  }, [authUser?.id]);

  // Sync selectedParty with URL and fetch transactions
  useEffect(() => {
    if (selectedParty && parties.length > 0) {
      const updatedParty = parties.find(p => p.id === selectedParty.id);
      if (updatedParty && JSON.stringify(updatedParty) !== JSON.stringify(selectedParty)) {
        setSelectedParty(updatedParty);
      }
    }
  }, [parties, selectedParty, setSelectedParty]);

  useEffect(() => {
    const urlPartyId = searchParams.get('partyId');
    if (urlPartyId) {
      if (parties.length > 0) {
        const foundParty = parties.find(p => p.id === urlPartyId);
        if (foundParty) {
          if (!selectedParty || selectedParty.id !== foundParty.id) {
            setTimeout(() => {
              handlePartySelect(foundParty);
            }, 0);
          }
        } else {
          setSearchParams({});
        }
      }
    } else {
      if (selectedParty) {
        setSelectedParty(null);
        setSelectedTnsIds(new Set());
        setSearchQuery('');
        setLinkedParty(null);
        setLinkedSearch('');
        setAmount('');
        setRemarks('');
        setIsHeaderSearchOpen(false);
        setHeaderSearch('');
        setIsOldRecordsView(false);
      }
    }
  }, [searchParams, parties]);

  const isOldRecordsViewRef = useRef(isOldRecordsView);
  useEffect(() => {
    isOldRecordsViewRef.current = isOldRecordsView;
  }, [isOldRecordsView]);

  const prevOldRecordsViewRef = useRef(isOldRecordsView);

  useEffect(() => {
    const partyId = selectedParty?.id;
    if (!partyId) return;

    fetchTransactions(partyId, isOldRecordsView);
    
    setTimeout(() => {
      linkedSearchRef.current?.focus();
    }, 50);

    // Archived (finalized) transactions are immutable in DB, so skip opening a live Realtime channel
    if (isOldRecordsView) return;

    let channel: ReturnType<typeof supabase.channel> | null = null;
    let refetchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

    const subscribeTransactions = () => {
      if (channel) return;
      channel = supabase.channel(`ledger-${partyId}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `party_id=eq.${partyId}` }, (payload: any) => {
          if (payload?.eventType === 'UPDATE' && payload?.new) {
            const newObj = payload.new;
            // 1. If we triggered this check locally, ignore the echo completely
            if (isLocallyToggled(newObj.id)) {
              return;
            }

            // 2. If it's an is_checked toggle from another client, update in-place without refetching
            let isOnlyCheckedToggle = false;
            setTransactions(prev => {
              const existing = prev.find(t => t.id === newObj.id);
              if (existing) {
                if (
                  Number(existing.credit) === Number(newObj.credit) &&
                  Number(existing.debit) === Number(newObj.debit) &&
                  Number(existing.balance) === Number(newObj.balance) &&
                  existing.remarks === newObj.remarks &&
                  existing.is_settlement === newObj.is_settlement &&
                  existing.is_finalized === newObj.is_finalized
                ) {
                  isOnlyCheckedToggle = true;
                  return prev.map(t => t.id === newObj.id ? { ...t, is_checked: newObj.is_checked } : t);
                }
              }
              return prev;
            });

            if (isOnlyCheckedToggle) {
              return;
            }
          }

          if (shouldIgnoreTxRealtimeEvent()) {
            return;
          }

          if (refetchDebounceTimer) clearTimeout(refetchDebounceTimer);
          refetchDebounceTimer = setTimeout(() => {
            fetchTransactions(partyId, isOldRecordsViewRef.current, true);
          }, 350);
        })
        .subscribe();
    };

    const disconnectTransactions = () => {
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
    };

    const detachRealtime = attachIdleAwareRealtime({
      subscribe: subscribeTransactions,
      disconnect: disconnectTransactions,
      onReconnect: () => fetchTransactions(partyId, isOldRecordsViewRef.current, true)
    });
    
    return () => {
      if (refetchDebounceTimer) clearTimeout(refetchDebounceTimer);
      detachRealtime();
    };
  }, [selectedParty?.id, isOldRecordsView]);

  // Auto scroll to bottom ONLY when a new party is selected, view mode changes, or a new transaction is added.
  // Preserves scroll position when ticking checkboxes, selecting rows, or updating existing records!
  const scrollToBottom = () => {
    const doScroll = () => {
      if (transactionListRef.current) {
        transactionListRef.current.scrollTop = transactionListRef.current.scrollHeight;
      }
    };
    doScroll();
    requestAnimationFrame(doScroll);
    setTimeout(doScroll, 60);
    setTimeout(doScroll, 150);
  };

  useEffect(() => {
    if (!selectedParty || transactions.length === 0) {
      prevLengthRef.current = transactions.length;
      prevPartyIdRef.current = selectedParty?.id || null;
      prevOldRecordsViewRef.current = isOldRecordsView;
      return;
    }

    const partyChanged = prevPartyIdRef.current !== selectedParty.id;
    const viewChanged = prevOldRecordsViewRef.current !== isOldRecordsView;
    const newTxAdded = transactions.length > prevLengthRef.current && prevLengthRef.current > 0;

    if (partyChanged || viewChanged || newTxAdded || prevLengthRef.current === 0) {
      scrollToBottom();
    }

    prevLengthRef.current = transactions.length;
    prevPartyIdRef.current = selectedParty.id;
    prevOldRecordsViewRef.current = isOldRecordsView;
  }, [transactions, selectedParty?.id, isOldRecordsView]);

  const lofferCompanyParty = parties.find(p => 
    p.system_type === 'company' || 
    p.party_name?.toLowerCase() === 'loffers dtf'
  );

  const calculateLofferAmount = (qVal: number, rVal: number, currentAmountStr: string) => {
    const rawTotal = Math.round(Math.abs(qVal * rVal) * 100) / 100;
    if (rawTotal === 0) return '0';
    // If user explicitly removed '-' and typed a positive value, respect positive sign
    const isExplicitlyPositive = currentAmountStr && !currentAmountStr.trim().startsWith('-') && parseFloat(currentAmountStr) > 0;
    return isExplicitlyPositive ? String(rawTotal) : `-${rawTotal}`;
  };

  const handleQuantityChange = (val: string) => {
    setQuantity(val);
    const q = parseFloat(val);
    const r = parseFloat(rate);
    if (!isNaN(q) && !isNaN(r)) {
      setAmount(isLofferUser ? calculateLofferAmount(q, r, amount) : String(Math.round(q * r * 100) / 100));
    } else if (!val) {
      setAmount('');
    }
  };

  const handleRateChange = (val: string) => {
    setRate(val);
    const q = parseFloat(quantity);
    const r = parseFloat(val);
    if (!isNaN(q) && !isNaN(r)) {
      setAmount(isLofferUser ? calculateLofferAmount(q, r, amount) : String(Math.round(q * r * 100) / 100));
    } else if (!val) {
      setAmount('');
    }
  };

  // Keep Transfer To locked to LOFFERS DTF company party for LOFFERS DTF user
  useEffect(() => {
    if (isLofferUser && lofferCompanyParty && selectedParty) {
      if (selectedParty.id !== lofferCompanyParty.id && (!linkedParty || linkedParty.id !== lofferCompanyParty.id)) {
        setLinkedParty(lofferCompanyParty);
        setLinkedSearch(lofferCompanyParty.party_name);
      }
    }
  }, [isLofferUser, lofferCompanyParty, selectedParty?.id, linkedParty?.id]);

  const handlePartySelect = (party: Party) => {
    setSearchParams({ partyId: party.id });
    setSelectedParty(party);
    setSelectedTnsIds(new Set());
    setSearchQuery('');
    if (isLofferUser && lofferCompanyParty && party.id !== lofferCompanyParty.id) {
      setLinkedParty(lofferCompanyParty);
      setLinkedSearch(lofferCompanyParty.party_name);
    } else {
      setLinkedParty(null);
      setLinkedSearch('');
    }
    setAmount('');
    setRemarks('');
    setQuantity('');
    setRate('');
    setEntryDate(getTodayDateStr());
    setIsHeaderSearchOpen(false);
    setHeaderSearch('');
    setIsOldRecordsView(false);
  };

  const handlePrintConfirm = async (filterType: 'all' | 'date', startDate: string, endDate: string) => {
    setPrintFilterType(filterType);
    setPrintStartDate(startDate);
    setPrintEndDate(endDate);
    setIsPrintModalOpen(false);

    if (selectedParty) {
      await ensurePrintTransactions(selectedParty.id);
    }
    
    setTimeout(() => {
      window.print();
    }, 200);
  };

  const handleExitParty = () => {
    setSearchParams({});
    setSelectedParty(null);
    setSelectedTnsIds(new Set());
    setSearchQuery('');
    setLinkedParty(null);
    setLinkedSearch('');
    setAmount('');
    setRemarks('');
    setIsHeaderSearchOpen(false);
    setHeaderSearch('');
    setIsOldRecordsView(false);
  };

  const togglePartySelection = (partyId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const newSelected = new Set(selectedPartyIds);
    if (newSelected.has(partyId)) {
      newSelected.delete(partyId);
    } else {
      newSelected.add(partyId);
    }
    setSelectedPartyIds(newSelected);
  };

  const toggleTnsSelection = (tnsId: string) => {
    const newSelected = new Set(selectedTnsIds);
    if (newSelected.has(tnsId)) {
      newSelected.delete(tnsId);
    } else {
      newSelected.add(tnsId);
    }
    setSelectedTnsIds(newSelected);
  };

  const toggleSelectAllTns = () => {
    if (selectedTnsIds.size === transactions.length) {
      setSelectedTnsIds(new Set());
    } else {
      const newSelected = new Set<string>();
      transactions.forEach(t => newSelected.add(t.id));
      setSelectedTnsIds(newSelected);
    }
  };



  const handleSelectLinkedParty = async (party: Party) => {
    const prevLinkedParty = linkedParty;
    setLinkedParty(party);
    setLinkedSearch(party.party_name);
    setIsLinkedSearchOpen(false);
    
    if (party.system_type === 'commission' && selectedParty) {
      const result = await calculateCommission();
      setAmount(result.amount);
      setRemarks(result.remarks);
    } else {
      if (prevLinkedParty?.system_type === 'commission') {
        setAmount('');
        setRemarks('');
      }
    }
    amountInputRef.current?.focus();
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    const effectiveLinkedParty = isLofferUser ? (linkedParty || lofferCompanyParty) : linkedParty;
    if (!selectedParty || !amount || parseFloat(amount) === 0 || !effectiveLinkedParty) return;
    
    // Format remarks for LOFFERS DTF: append calculation if quantity & rate are provided
    let finalRemarks = remarks.trim();
    if (isLofferUser && quantity && rate) {
      const calcText = `${quantity} * ${rate}`;
      if (finalRemarks) {
        finalRemarks = `${finalRemarks} (${calcText})`;
      } else {
        finalRemarks = calcText;
      }
    }

    const success = await createTransactionEntry(
      amount,
      finalRemarks,
      effectiveLinkedParty,
      isLofferUser ? entryDate : undefined
    );
    if (success) {
      setAmount('');
      setRemarks('');
      setQuantity('');
      setRate('');
      if (!isLofferUser) {
        setLinkedParty(null);
        setLinkedSearch('');
        linkedSearchRef.current?.focus();
      } else {
        quantityInputRef.current?.focus();
      }
    }
  };

  // For LOFFERS DTF, hide system-generated parties (Commission, company) from client list
  const activePartyList = isLofferUser 
    ? parties.filter(p => p.system_type === 'normal') 
    : parties;

  // Searching and Pagination Computations
  const filteredParties = activePartyList.filter(p => 
    p.party_name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    p.sr_no.toLowerCase().includes(searchQuery.toLowerCase())
  );
  
  const totalPages = Math.ceil(filteredParties.length / ITEMS_PER_PAGE);
  const paginatedParties = filteredParties.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  const isAllFilteredSelected = filteredParties.length > 0 && filteredParties.every(p => selectedPartyIds.has(p.id));
  const isSomeFilteredSelected = filteredParties.length > 0 && !isAllFilteredSelected && filteredParties.some(p => selectedPartyIds.has(p.id));

  const toggleSelectAllParties = () => {
    if (isAllFilteredSelected) {
      const newSelected = new Set(selectedPartyIds);
      filteredParties.forEach(p => newSelected.delete(p.id));
      setSelectedPartyIds(newSelected);
    } else {
      const newSelected = new Set(selectedPartyIds);
      filteredParties.forEach(p => newSelected.add(p.id));
      setSelectedPartyIds(newSelected);
    }
  };

  const isSearchActive = linkedSearch.trim() !== '' && (!linkedParty || linkedSearch !== linkedParty.party_name);

  const filteredLinkedParties = parties.filter(p => 
    p.id !== selectedParty?.id && 
    (!isSearchActive || p.party_name.toLowerCase().includes(linkedSearch.toLowerCase()) || p.sr_no.toLowerCase().includes(linkedSearch.toLowerCase()))
  );
  
  const filteredHeaderParties = activePartyList.filter(p => 
    p.id !== selectedParty?.id && 
    (p.party_name.toLowerCase().includes(headerSearch.toLowerCase()) || p.sr_no.toLowerCase().includes(headerSearch.toLowerCase()))
  );

  const firstSearchMatch = searchQuery
    ? activePartyList.find(p => p.party_name.toLowerCase().startsWith(searchQuery.toLowerCase()) || p.sr_no.toLowerCase().startsWith(searchQuery.toLowerCase()))
    : null;

  const firstHeaderMatch = headerSearch
    ? filteredHeaderParties.find(p => p.party_name.toLowerCase().startsWith(headerSearch.toLowerCase()) || p.sr_no.toLowerCase().startsWith(headerSearch.toLowerCase()))
    : null;

  const firstLinkedMatch = isSearchActive
    ? filteredLinkedParties.find(p => p.party_name.toLowerCase().startsWith(linkedSearch.toLowerCase()) || p.sr_no.toLowerCase().startsWith(linkedSearch.toLowerCase()))
    : null;

  const isEditSearchActive = editFormData.linkedSearch.trim() !== '' && (!editFormData.linkedParty || editFormData.linkedSearch !== editFormData.linkedParty.party_name);

  const filteredEditLinkedParties = parties.filter(p => 
    p.id !== selectedParty?.id && 
    (!isEditSearchActive || p.party_name.toLowerCase().includes(editFormData.linkedSearch.toLowerCase()) || p.sr_no.toLowerCase().includes(editFormData.linkedSearch.toLowerCase()))
  );

  const firstEditLinkedMatch = isEditSearchActive
     ? filteredEditLinkedParties.find(p => p.party_name.toLowerCase().startsWith(editFormData.linkedSearch.toLowerCase()) || p.sr_no.toLowerCase().startsWith(editFormData.linkedSearch.toLowerCase()))
     : null;

  const getAmountColorClass = () => {
    if (!amount) return 'text-blue-600';
    const val = parseFloat(amount);
    if (isNaN(val) || val === 0) return 'text-blue-600';
    return val > 0 ? 'text-emerald-600' : 'text-rose-600';
  };


  const hasSettlementSelected = Array.from(selectedTnsIds).some(id => {
    const t = transactions.find(item => item.id === id);
    return t?.is_settlement === true;
  });

  const sidebarButtons = [
    { 
      name: 'Refresh All', 
      icon: <RefreshCcw className="w-4 h-4" />, 
      color: 'bg-slate-100 text-slate-600', 
      action: () => { 
        if (selectedParty) { 
          fetchTransactions(selectedParty.id, isOldRecordsView); 
        } 
      } 
    },
    { 
      name: 'DC Report', 
      icon: <FileText className="w-4 h-4" />, 
      color: 'bg-slate-100 text-slate-600', 
      action: () => setIsDcModalOpen(true) 
    },
    { 
      name: isLofferUser ? 'Final Settlement' : 'Monday Final', 
      icon: <Calendar className="w-4 h-4" />, 
      color: 'bg-indigo-600 text-white shadow-md shadow-indigo-200 dark:shadow-none hover:bg-indigo-700', 
      action: handleMondayFinal, 
      disabled: isOldRecordsView 
    },
    { 
      name: isOldRecordsView ? 'Active Ledger' : 'Old Record', 
      icon: <History className="w-4 h-4" />, 
      color: isOldRecordsView ? 'bg-orange-600 text-white shadow-md shadow-orange-200' : 'bg-slate-100 text-slate-600', 
      action: () => {
        setTransactions([]);
        setIsOldRecordsView(prev => !prev);
        setSelectedTnsIds(new Set());
      } 
    },
    { 
      name: 'Modify', 
      icon: <Edit2 className="w-4 h-4" />, 
      color: (isOldRecordsView || hasSettlementSelected) ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-blue-600 text-white shadow-md shadow-blue-200', 
      action: handleModifyTns, 
      disabled: selectedTnsIds.size !== 1 || isOldRecordsView || hasSettlementSelected
    },
    { 
      name: 'Delete', 
      icon: <Trash2 className="w-4 h-4" />, 
      color: (isOldRecordsView || hasSettlementSelected) ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-rose-600 text-white shadow-md shadow-rose-200', 
      action: handleDeleteTns, 
      disabled: selectedTnsIds.size === 0 || isOldRecordsView || hasSettlementSelected
    },
    { 
      name: 'Print', 
      icon: <Printer className="w-4 h-4" />, 
      color: 'bg-slate-100 text-slate-600', 
      action: () => {
        setIsPrintModalOpen(true);
        if (selectedParty) {
          ensurePrintTransactions(selectedParty.id);
        }
      }
    },
    { 
      name: 'WhatsApp Report', 
      icon: <Send className="w-4 h-4 text-emerald-400" />, 
      color: 'bg-emerald-600 text-white shadow-md shadow-emerald-500/20 hover:bg-emerald-700', 
      action: () => setIsWhatsAppModalOpen(true) 
    },
    { 
      name: 'Check All', 
      icon: <CheckSquare className="w-4 h-4" />, 
      color: 'bg-slate-100 text-slate-600', 
      action: () => toggleSelectAllTns() 
    },
    { 
      name: 'Exit', 
      icon: <XCircle className="w-4 h-4" />, 
      color: 'bg-orange-500 text-white shadow-md shadow-orange-200', 
      action: handleExitParty 
    },
  ];

  if (loading) return <GlobalLoader fullScreen={true} />;

  // Computations for filtered print records
  const filteredPrintTransactions = printTransactions.filter(t => {
    if (printFilterType === 'all') return true;
    
    const tDate = new Date(t.transaction_date);
    tDate.setHours(0, 0, 0, 0);
    
    if (printStartDate) {
      const sDate = new Date(printStartDate);
      sDate.setHours(0, 0, 0, 0);
      if (tDate < sDate) return false;
    }
    
    if (printEndDate) {
      const eDate = new Date(printEndDate);
      eDate.setHours(0, 0, 0, 0);
      if (tDate > eDate) return false;
    }
    
    return true;
  });

  const printTotalCredit = filteredPrintTransactions
    .filter(t => !t.is_settlement)
    .reduce((sum, t) => sum + Number(t.credit || 0), 0);

  const printTotalDebit = filteredPrintTransactions
    .filter(t => !t.is_settlement)
    .reduce((sum, t) => sum + Number(t.debit || 0), 0);

  const printFinalBalance = filteredPrintTransactions.length > 0 
    ? filteredPrintTransactions[filteredPrintTransactions.length - 1].balance 
    : 0;

  const printOpeningBalance = (() => {
    if (printFilterType === 'all' || filteredPrintTransactions.length === 0) return 0;
    
    const firstT = filteredPrintTransactions[0];
    const idx = printTransactions.findIndex(t => t.id === firstT.id);
    
    if (idx > 0) {
      return printTransactions[idx - 1].balance;
    }
    return 0;
  })();

  return (
    <>
      <div className={`flex flex-col bg-slate-50 dark:bg-slate-950 transition-colors duration-200 print:hidden ${selectedParty ? 'h-[calc(100dvh-128px)] md:h-[calc(100dvh-64px)] overflow-hidden' : 'h-auto lg:h-[calc(100vh-64px)]'}`}>
      {!selectedParty ? (
        <div className="max-w-6xl mx-auto w-full px-4 py-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-blue-600 rounded-[1.5rem] flex items-center justify-center text-white shadow-lg shadow-blue-200 dark:shadow-none">
                <Database className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">Party A/C Ledger</h1>
                <p className="text-slate-500 dark:text-slate-400 font-medium text-sm">Select a party to begin.</p>
              </div>
            </div>
            <div className="flex gap-2 w-full md:w-auto items-center">
              <div className="relative flex-grow md:w-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-sm focus-within:ring-4 focus-within:ring-blue-600/10 focus-within:border-blue-600 transition-all">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-400 z-10" />
                {firstSearchMatch && (
                  <div className="absolute inset-0 pl-10 pr-4 py-3 pointer-events-none flex items-center font-bold text-base select-none z-0">
                    <span className="text-transparent">{searchQuery}</span>
                    <span className="inline-flex items-center gap-1.5 bg-blue-50/95 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 border border-blue-100 dark:border-blue-900/30 rounded-lg px-2 py-0.5 text-xs font-black ml-1 shadow-sm shrink-0 animate-in fade-in-50 zoom-in-95 duration-150">
                      {firstSearchMatch.party_name.slice(searchQuery.length)}
                      <kbd className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded px-1 text-[9px] text-blue-500 font-black shadow-xs">TAB</kbd>
                    </span>
                  </div>
                )}
                <input 
                  ref={searchInputRef} 
                  autoFocus 
                  placeholder="Search Party..." 
                  className="w-full pl-10 pr-4 py-3 bg-transparent outline-none font-bold text-base text-slate-800 dark:text-white relative z-10" 
                  value={searchQuery} 
                  onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === 'Tab') && firstSearchMatch) {
                      e.preventDefault();
                      handlePartySelect(firstSearchMatch);
                    }
                  }}
                />
              </div>
              <button 
                onClick={handleBulkMondayFinal}
                disabled={submitting || selectedPartyIds.size === 0}
                className={`px-5 py-3 font-black rounded-xl transition-all flex items-center gap-2 shadow-sm shrink-0 uppercase text-[10px] tracking-widest border transition-all ${
                  selectedPartyIds.size > 0 
                    ? 'bg-emerald-600 text-white border-emerald-700 hover:bg-emerald-700 dark:border-emerald-600' 
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 cursor-not-allowed'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                {submitting ? 'Settling...' : `Monday Final ${selectedPartyIds.size > 0 ? `(${selectedPartyIds.size})` : ''}`}
              </button>
              <button 
                type="button"
                onClick={() => navigate('/dashboard')}
                className="flex items-center gap-1.5 px-5 py-3 bg-rose-600 hover:bg-rose-700 text-white shadow-md shadow-rose-100 dark:shadow-none rounded-xl font-bold text-[10px] tracking-widest uppercase transition-all whitespace-nowrap shrink-0 border border-rose-700"
              >
                <XCircle className="w-3.5 h-3.5" />
                Exit
              </button>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-[1.5rem] shadow-xl shadow-slate-200/50 dark:shadow-none border border-slate-200 dark:border-slate-800 overflow-hidden transition-colors duration-200">
            <div className="overflow-x-auto overflow-y-auto max-h-[550px]">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 dark:bg-slate-950/30 sticky top-0 z-10 border-b border-slate-100 dark:border-slate-800">
                  <tr className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    <th className="px-8 py-4">Party Name</th>
                    <th className="px-8 py-4 text-center">Monday Final</th>
                    <th className="px-8 py-4 text-center">
                       <div onClick={toggleSelectAllParties} className={`w-5 h-5 rounded border-2 mx-auto cursor-pointer transition-all flex items-center justify-center ${isAllFilteredSelected ? 'bg-blue-600 border-blue-600' : isSomeFilteredSelected ? 'border-blue-600' : 'border-slate-300 dark:border-slate-700'}`}>
                         {isAllFilteredSelected && <div className="w-2 h-2 bg-white rounded-sm"></div>}
                         {isSomeFilteredSelected && <div className="w-2 h-2 bg-blue-600 dark:bg-blue-400 rounded-sm"></div>}
                       </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50 dark:divide-slate-800/40 text-sm font-medium">
                  {paginatedParties.map((party) => (
                    <tr key={party.id} className="hover:bg-blue-50/40 dark:hover:bg-blue-950/20 cursor-pointer transition-all group" onClick={() => handlePartySelect(party)}>
                      <td className="px-8 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 w-8">{party.sr_no}</span>
                          <span className="font-bold text-base text-slate-900 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">{party.party_name}</span>
                          {party.system_type !== 'normal' && <span className="text-[8px] bg-slate-100 dark:bg-slate-950 text-slate-500 dark:text-slate-400 px-1.5 py-0.5 rounded-full uppercase font-black">System</span>}
                        </div>
                      </td>
                      <td className="px-8 py-3.5"><div className={`mx-auto w-24 py-1 rounded-lg text-[9px] font-black uppercase text-center flex items-center justify-center gap-1.5 ${((party.monday_final as any) === true || (party.monday_final as any) === 'true') ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-455' : 'bg-orange-50 dark:bg-orange-950/30 text-orange-700 dark:text-orange-455'}`}>{ ((party.monday_final as any) === true || (party.monday_final as any) === 'true') ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}{((party.monday_final as any) === true || (party.monday_final as any) === 'true') ? 'Yes' : 'No'}</div></td>
                      <td className="px-8 py-3.5 text-center"><div onClick={(e) => togglePartySelection(party.id, e)} className={`w-6 h-6 rounded-lg border-2 mx-auto transition-all flex items-center justify-center ${selectedPartyIds.has(party.id) ? 'bg-blue-600 border-blue-600 shadow-md shadow-blue-100 dark:shadow-none' : 'border-slate-200 dark:border-slate-700 group-hover:border-blue-400'}`}><div className={`w-2 h-2 bg-white rounded-sm transition-opacity ${selectedPartyIds.has(party.id) ? 'opacity-100' : 'opacity-0'}`}></div></div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-8 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/20">
                <p className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">Page {currentPage} of {totalPages}</p>
                <div className="flex gap-1.5 text-slate-600 dark:text-slate-400">
                  <button 
                    disabled={currentPage === 1} 
                    onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} 
                    className="p-2 border border-slate-200 dark:border-slate-800 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-900 disabled:opacity-30 transition-all"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button 
                    disabled={currentPage === totalPages} 
                    onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} 
                    className="p-2 border border-slate-200 dark:border-slate-800 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-900 disabled:opacity-30 transition-all"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col h-full overflow-hidden">
          <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row shrink-0 shadow-sm z-20 transition-colors duration-200">
            {/* Left section aligned over the main transaction table */}
            <div className="flex-grow flex flex-col lg:flex-row lg:items-center justify-between gap-4 px-4 md:px-6 py-3">
              <div className="flex items-center gap-2 w-full lg:w-auto" ref={headerDropdownRef}>
                <button onClick={handleExitParty} className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 dark:text-slate-500 transition-all shrink-0">
                  <ArrowLeft className="w-5 h-5 md:w-6 md:h-6" />
                </button>
                <div className="relative flex-grow sm:flex-none sm:w-72 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl focus-within:ring-4 focus-within:ring-blue-600/10 focus-within:border-blue-600 transition-all flex items-center">
                  <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-400 z-10" />
                  {firstHeaderMatch && (
                    <div className="absolute inset-0 pl-10 pr-8 py-2 pointer-events-none flex items-center font-bold text-slate-800 dark:text-slate-300 text-sm select-none z-0">
                      <span className="text-transparent">{firstHeaderMatch.party_name.slice(0, headerSearch.length)}</span>
                      <span className="inline-flex items-center gap-1.5 bg-blue-50/95 dark:bg-blue-950/30 text-blue-700 dark:text-blue-455 border border-blue-100 dark:border-blue-900/30 rounded px-1.5 py-0.5 text-[9px] font-black ml-1 shadow-sm shrink-0 animate-in fade-in-50 zoom-in-95 duration-150">
                        {firstHeaderMatch.party_name.slice(headerSearch.length)}
                        <kbd className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded px-1 text-[8px] text-blue-500 font-black shadow-xs">TAB</kbd>
                      </span>
                    </div>
                  )}
                  <input 
                    ref={headerSearchRef} 
                    placeholder={selectedParty.party_name} 
                    className="w-full pl-10 pr-8 py-2.5 bg-transparent outline-none font-bold text-sm text-slate-800 dark:text-white relative z-10" 
                    value={headerSearch} 
                    onChange={(e) => { setHeaderSearch(e.target.value); setIsHeaderSearchOpen(true); setHighlightedIndex(0); }} 
                    onClick={() => setIsHeaderSearchOpen(true)} 
                    onKeyDown={(e) => { 
                      const isHeaderSearchActive = headerSearch.trim() !== '';
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setIsHeaderSearchOpen(false);
                      } else if ((e.key === 'Enter' || e.key === 'Tab') && isHeaderSearchActive && firstHeaderMatch) {
                        e.preventDefault();
                        handlePartySelect(firstHeaderMatch);
                      } else if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setIsHeaderSearchOpen(true);
                        setHighlightedIndex(p => Math.min(p+1, filteredHeaderParties.length-1)); 
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setHighlightedIndex(p => Math.max(p-1, 0)); 
                      } else if (e.key === 'Enter' && isHeaderSearchActive && filteredHeaderParties.length > 0) {
                        e.preventDefault();
                        handlePartySelect(filteredHeaderParties[highlightedIndex]);
                      }
                    }} 
                  />
                  <ChevronDown className={`absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-300 dark:text-slate-600 z-10 transition-all pointer-events-none ${isHeaderSearchOpen ? 'rotate-180' : ''}`} />
                  {isHeaderSearchOpen && filteredHeaderParties.length > 0 && (
                    <div className="absolute top-full left-0 w-full mt-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl max-h-60 overflow-y-auto z-50">
                      {filteredHeaderParties.map((p, i) => (
                        <div 
                          key={p.id} 
                          onClick={() => handlePartySelect(p)} 
                          className={`px-4 py-2.5 cursor-pointer flex justify-between items-center ${i === highlightedIndex ? 'bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
                        >
                          <span className="font-bold text-sm">{p.party_name}</span>
                          <span className="text-[10px] font-black opacity-45 dark:opacity-60 uppercase">{p.sr_no}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center gap-1.5 font-bold text-sm text-slate-800 dark:text-slate-200 shadow-sm transition-colors shrink-0">
                  <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">SR NO:</span>
                  <span className="leading-none">{selectedParty.sr_no}</span>
                </div>
              </div>

              {/* Closing Balance aligned right on desktop, spaced on mobile */}
              <div className="flex items-center justify-between lg:justify-end gap-4 w-full lg:w-auto shrink-0">
                <div className="flex items-center gap-2 text-left lg:text-right whitespace-nowrap">
                  <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-none">
                    {isOldRecordsView ? 'Old Record Balance:' : 'Closing Balance:'}
                  </span>
                  <span className={`text-xl lg:text-2xl font-black leading-none ${closingBalance >= 0 ? 'text-emerald-600 dark:text-emerald-455' : 'text-rose-600 dark:text-rose-455'}`}>
                    {closingBalance < 0 ? '- ' : ''}₹ {Math.round(Math.abs(closingBalance)).toLocaleString()}<span className="text-xs ml-1 uppercase font-bold">{closingBalance >= 0 ? 'Cr' : 'Dr'}</span>
                  </span>
                </div>
                
                {/* Mobile Menu Action button */}
                <button 
                  onClick={() => setIsSidebarOpen(true)}
                  className="lg:hidden px-3.5 py-2 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-900/30 rounded-xl flex items-center gap-1.5 text-xs font-black uppercase tracking-wider shadow-sm transition-all hover:bg-blue-100 dark:hover:bg-blue-900/20 active:scale-95"
                >
                  <Menu className="w-4 h-4" /> Actions
                </button>
              </div>
            </div>

            {/* Spacer matching the width of the sidebar (lg:w-64) with a matching left border */}
            <div className="hidden lg:block lg:w-64 shrink-0 lg:border-l border-slate-200 dark:border-slate-800 py-3" />
          </div>
          <div className="flex flex-col lg:flex-row flex-grow overflow-hidden min-h-0">
            <div className="flex-grow flex flex-col min-h-0 overflow-hidden relative">
              <div ref={transactionListRef} className="flex-grow overflow-y-auto px-4 md:px-6 py-4 bg-slate-50/30 dark:bg-slate-950/10">
                {isOldRecordsView && (
                  <div className="mb-3 px-4 py-2.5 bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 rounded-xl flex items-center justify-between gap-2 text-orange-800 dark:text-orange-200 shadow-sm animate-in fade-in duration-200">
                    <div className="flex items-center gap-2">
                      <History className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
                      <span className="text-xs font-black uppercase tracking-wider">
                        Old Record History (Finalized Settlements)
                      </span>
                    </div>
                    <button
                      onClick={() => setIsOldRecordsView(false)}
                      className="px-3 py-1 bg-white dark:bg-slate-900 border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-orange-300 rounded-lg text-xs font-bold hover:bg-orange-100 dark:hover:bg-orange-900/40 transition-all shadow-xs"
                    >
                      Back to Active Ledger
                    </button>
                  </div>
                )}

                <div className="bg-white dark:bg-slate-900 rounded-[1.2rem] border border-slate-200 dark:border-slate-800 shadow-sm overflow-x-auto transition-colors duration-200">
                  {loadingTransactions && transactions.length === 0 ? (
                    <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-400">
                      <RefreshCcw className="w-8 h-8 animate-spin text-blue-600" />
                      <p className="font-bold text-sm">
                        {isOldRecordsView ? 'Loading Old Records...' : 'Loading Transactions...'}
                      </p>
                    </div>
                  ) : transactions.length === 0 ? (
                    <div className="py-20 flex flex-col items-center justify-center gap-2 text-slate-400">
                      <History className="w-10 h-10 stroke-1 text-slate-300 dark:text-slate-600 mb-1" />
                      <p className="font-black text-base text-slate-600 dark:text-slate-300">
                        {isOldRecordsView ? 'No Old Records Found' : 'No Active Transactions'}
                      </p>
                      <p className="text-xs font-medium text-slate-400 dark:text-slate-500 max-w-sm text-center">
                        {isOldRecordsView 
                          ? `No finalized settlement records found for ${selectedParty.party_name}. Records are archived here after ${isLofferUser ? 'Final' : 'Monday Final'} settlement.`
                          : 'Add a new transaction using the form below.'}
                      </p>
                      {isOldRecordsView && (
                        <button
                          onClick={() => setIsOldRecordsView(false)}
                          className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm"
                        >
                          View Active Ledger
                        </button>
                      )}
                    </div>
                  ) : (
                    <table className="w-full text-left min-w-[600px]">
                    <thead className="bg-slate-50/50 dark:bg-slate-950/30 border-b border-slate-100 dark:border-slate-800 font-bold text-[10px] uppercase text-slate-400 dark:text-slate-500 tracking-widest">
                      <tr>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 text-center w-12">
                          <div onClick={toggleSelectAllTns} className={`w-4 h-4 rounded border-2 mx-auto cursor-pointer transition-all flex items-center justify-center ${selectedTnsIds.size === transactions.length && transactions.length > 0 ? 'bg-blue-600 border-blue-600' : 'border-slate-300 dark:border-slate-700'}`}>
                            {selectedTnsIds.size === transactions.length && transactions.length > 0 && <div className="w-1.5 h-1.5 bg-white rounded-sm"></div>}
                          </div>
                        </th>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 whitespace-nowrap">Date</th>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 whitespace-nowrap">Particulars / Remarks</th>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 text-right whitespace-nowrap">Credit</th>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 text-right whitespace-nowrap">Debit</th>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 text-center w-12">
                          <div onClick={(e) => { e.stopPropagation(); toggleSelectAllChecked(); }} className={`w-4 h-4 rounded-full border-2 mx-auto cursor-pointer transition-all flex items-center justify-center ${transactions.length > 0 && transactions.every(t => t.is_checked) ? 'bg-emerald-600 border-emerald-600' : 'border-slate-300 dark:border-slate-700'}`}>
                            {transactions.length > 0 && transactions.every(t => t.is_checked) && <Check className="w-2.5 h-2.5 text-white stroke-[3]" />}
                          </div>
                        </th>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 text-right whitespace-nowrap">Balance</th>
                        <th className="px-1.5 md:px-3 py-1.5 md:py-2 text-right whitespace-nowrap">Time</th>
                      </tr>
                    </thead>
                    <tbody className={`font-medium text-sm ${isLofferUser ? '' : 'divide-y divide-slate-50 dark:divide-slate-800/40'}`}>
                      {transactions.map((t) => (
                        <tr 
                          key={t.id} 
                          onClick={() => toggleTnsSelection(t.id)} 
                          className={`cursor-pointer transition-all ${
                            selectedTnsIds.has(t.id) 
                              ? 'bg-blue-600 dark:bg-blue-900 text-white shadow-lg' 
                              : t.is_settlement 
                                ? 'bg-blue-50/50 dark:bg-blue-950/20' 
                                : t.is_modified
                                  ? 'bg-sky-50/70 dark:bg-sky-950/30 border-l-4 border-sky-500 hover:bg-sky-100/70 dark:hover:bg-sky-950/50'
                                  : 'hover:bg-slate-50/50 dark:hover:bg-slate-950/20'
                          }`}
                        >
                          <td className="px-1.5 md:px-3 py-1.5 md:py-2 text-center">
                            <div className={`w-5 h-5 rounded-lg border-2 mx-auto transition-all flex items-center justify-center ${selectedTnsIds.has(t.id) ? 'bg-white border-white shadow-md shadow-blue-800 dark:shadow-none' : 'border-slate-200 dark:border-slate-700'}`}>
                              <div className={`w-2 h-2 bg-blue-600 rounded-sm transition-opacity ${selectedTnsIds.has(t.id) ? 'opacity-100' : 'opacity-0'}`}></div>
                            </div>
                          </td>
                          <td className={`px-1.5 md:px-3 py-1.5 md:py-2 text-[10px] whitespace-nowrap ${
                            selectedTnsIds.has(t.id) 
                              ? 'text-blue-100' 
                              : t.is_modified 
                                ? 'text-sky-600 dark:text-sky-400 font-bold' 
                                : 'text-slate-400 dark:text-slate-500'
                          }`}>
                            {new Date(t.transaction_date).toLocaleDateString()}
                          </td>
                          <td className="px-1.5 md:px-3 py-1.5 md:py-2 font-bold whitespace-nowrap">
                            {!t.is_settlement && (
                              <span className={`uppercase text-[11px] font-black ${
                                selectedTnsIds.has(t.id) 
                                  ? 'text-white' 
                                  : t.is_modified 
                                    ? 'text-sky-700 dark:text-sky-300 font-extrabold' 
                                    : 'text-slate-900 dark:text-slate-100'
                              }`}>
                                {t.partner_party_name || '-'}
                              </span>
                            )}
                            {t.remarks && (
                              <span className={`ml-2 text-xs font-medium italic ${
                                selectedTnsIds.has(t.id) 
                                  ? 'text-blue-100' 
                                  : t.is_settlement 
                                    ? 'text-blue-700 dark:text-blue-455 font-bold' 
                                    : t.is_modified
                                      ? 'text-sky-500 dark:text-sky-400 font-semibold'
                                      : 'text-slate-400 dark:text-slate-500'
                              }`}>
                                {(() => {
                                  let rem = t.remarks || '';
                                  if (isLofferUser && t.is_settlement) {
                                    rem = rem.replace(/MONDAY FINAL/gi, 'FINAL');
                                  }
                                  return rem.startsWith('(') && rem.endsWith(')') ? rem : `(${rem})`;
                                })()}
                              </span>
                            )}
                          </td>
                          <td className={`px-1.5 md:px-3 py-1.5 md:py-2 text-right whitespace-nowrap ${
                            selectedTnsIds.has(t.id) 
                              ? 'text-white' 
                              : t.is_modified
                                ? 'text-sky-600 dark:text-sky-400 font-bold'
                                : 'text-emerald-600 dark:text-emerald-455 font-bold'
                          }`}>{t.credit > 0 ? `₹ ${Math.round(t.credit).toLocaleString()}` : '-'}</td>
                          <td className={`px-1.5 md:px-3 py-1.5 md:py-2 text-right whitespace-nowrap ${
                            selectedTnsIds.has(t.id) 
                              ? 'text-white' 
                              : t.is_modified
                                ? 'text-sky-600 dark:text-sky-400 font-bold'
                                : 'text-rose-600 dark:text-rose-455 font-bold'
                          }`}>{t.debit > 0 ? `₹ ${Math.round(t.debit).toLocaleString()}` : '-'}</td>
                          <td className="px-1.5 md:px-3 py-1.5 md:py-2 text-center w-12" onClick={(e) => toggleCheckedTns(t.id, e)}>
                            <div className={`w-5 h-5 rounded-full border-2 mx-auto cursor-pointer transition-all flex items-center justify-center ${t.is_checked ? (selectedTnsIds.has(t.id) ? 'bg-white border-white text-blue-600' : 'bg-emerald-500 border-emerald-500 text-white') : (selectedTnsIds.has(t.id) ? 'border-blue-200 text-blue-200' : 'border-slate-200 dark:border-slate-700 hover:border-emerald-500 dark:hover:border-emerald-500 bg-white dark:bg-slate-900')}`}>
                              {t.is_checked && <Check className="w-3 h-3 stroke-[3]" />}
                            </div>
                          </td>
                          <td className={`px-1.5 md:px-3 py-1.5 md:py-2 text-right font-black whitespace-nowrap ${
                            selectedTnsIds.has(t.id) 
                              ? 'text-white' 
                              : t.is_modified
                                ? 'text-sky-700 dark:text-sky-300'
                                : (t.balance >= 0 ? 'text-emerald-600 dark:text-emerald-455' : 'text-rose-600 dark:text-rose-455')
                          }`}>₹ {Math.round(Math.abs(t.balance)).toLocaleString()} {t.balance >= 0 ? 'Cr' : 'Dr'}</td>
                          <td className={`px-1.5 md:px-3 py-1.5 md:py-2 text-right whitespace-nowrap ${
                            selectedTnsIds.has(t.id) ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                          }`}>
                            <div className="flex flex-col text-[11px] font-bold text-right leading-tight">
                              <span>{formatTime(t.created_at)}</span>
                              {t.is_modified && (
                                <span className={`text-[9px] font-bold ${selectedTnsIds.has(t.id) ? 'text-blue-100' : 'text-sky-600 dark:text-sky-400'}`}>
                                  Mod: {formatTime(t.updated_at || t.created_at)}
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  )}
                </div>
              </div>
              <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 md:p-6 shadow-xl dark:shadow-none shrink-0 transition-colors duration-200">
                <form onSubmit={handleSubmitEntry} className={`max-w-6xl mx-auto flex flex-col lg:flex-row gap-3 lg:gap-4 items-stretch lg:items-end ${isOldRecordsView ? 'opacity-50 pointer-events-none' : ''}`}>
                  {isLofferUser ? (
                    /* LOFFERS DTF Custom Layout: [Calendar Logo + Transfer To (Fixed)] | Qty | Rate | Total Amount | Remarks */
                    <div className="flex-grow grid grid-cols-2 md:grid-cols-12 gap-2.5 sm:gap-3 lg:gap-4">
                      {/* 1. Date (Logo Button) + Transfer To (Fixed) */}
                      <div className="space-y-1.5 col-span-2 md:col-span-3">
                        <div className="flex items-center justify-between h-4">
                          <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
                            Transfer To
                          </label>
                          {entryDate !== getTodayDateStr() && (
                            <button
                              type="button"
                              onClick={() => setEntryDate(getTodayDateStr())}
                              className="inline-flex items-center gap-1 text-[10px] font-black text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/40 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800 transition-colors animate-in fade-in"
                              title="Click to reset date to today"
                            >
                              <Calendar className="w-2.5 h-2.5" />
                              {new Date(entryDate + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                              <span className="text-[11px] font-black ml-0.5 opacity-60 hover:opacity-100">×</span>
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {/* Calendar Logo Button */}
                          <div 
                            className="relative shrink-0" 
                            title={entryDate === getTodayDateStr() ? "Select Date (Today)" : `Date: ${entryDate} (Click to change)`}
                          >
                            <button
                              type="button"
                              className={`h-[46px] md:h-[52px] w-[46px] md:w-[52px] rounded-xl border flex items-center justify-center transition-all cursor-pointer ${
                                entryDate !== getTodayDateStr()
                                  ? 'bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-200 dark:shadow-none'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400'
                              }`}
                            >
                              <Calendar className="w-5 h-5" />
                              <input 
                                type="date"
                                value={entryDate}
                                onChange={(e) => setEntryDate(e.target.value)}
                                onClick={(e) => (e.target as any).showPicker?.()}
                                className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                              />
                            </button>
                          </div>

                          {/* Transfer To (Fixed) */}
                          <div className="relative flex-grow bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl h-[46px] md:h-[52px] px-3.5 flex items-center cursor-not-allowed overflow-hidden">
                            <div className="flex items-center gap-2 overflow-hidden w-full">
                              <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                              <span className="font-bold text-slate-800 dark:text-white text-sm md:text-base truncate">
                                {lofferCompanyParty?.party_name || 'LOFFERS DTF'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* 2. Quantity */}
                      <div className="space-y-1.5 col-span-1 md:col-span-2">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1 h-4 flex items-center">Quantity (Qty)</label>
                        <input 
                          ref={quantityInputRef}
                          type="number" 
                          step="any"
                          placeholder="Qty" 
                          className="w-full h-[46px] md:h-[52px] px-4 py-2.5 md:py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 outline-none font-bold text-base md:text-lg text-slate-900 dark:text-white transition-colors" 
                          value={quantity} 
                          onChange={(e) => handleQuantityChange(e.target.value)} 
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              rateInputRef.current?.focus();
                            }
                          }}
                        />
                      </div>

                      {/* 3. Rate */}
                      <div className="space-y-1.5 col-span-1 md:col-span-2">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1 h-4 flex items-center">Rate (₹)</label>
                        <input 
                          ref={rateInputRef}
                          type="number" 
                          step="any"
                          placeholder="Rate" 
                          className="w-full h-[46px] md:h-[52px] px-4 py-2.5 md:py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 outline-none font-bold text-base md:text-lg text-slate-900 dark:text-white transition-colors" 
                          value={rate} 
                          onChange={(e) => handleRateChange(e.target.value)} 
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              remarksInputRef.current?.focus();
                            }
                          }}
                        />
                      </div>

                      {/* 4. Total Amount */}
                      <div className="space-y-1.5 col-span-2 md:col-span-2">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1 h-4 flex items-center">Total Amount (₹)</label>
                        <input 
                          ref={amountInputRef} 
                          required 
                          type="number" 
                          step="1" 
                          placeholder="Total" 
                          className={`w-full h-[46px] md:h-[52px] px-4 md:px-5 py-2.5 md:py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 outline-none font-black text-lg md:text-xl transition-colors ${getAmountColorClass()}`} 
                          value={amount} 
                          onChange={(e) => setAmount(e.target.value)} 
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              remarksInputRef.current?.focus();
                            }
                          }}
                        />
                      </div>

                      {/* 5. Remarks */}
                      <div className="space-y-1.5 col-span-2 md:col-span-3">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1 h-4 flex items-center">Narration / Remarks</label>
                        <div className="relative">
                          <Plus className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                          <input 
                            ref={remarksInputRef}
                            placeholder="Details (Optional)..." 
                            className="w-full h-[46px] md:h-[52px] pl-11 pr-4 py-2.5 md:py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none font-medium text-slate-800 dark:text-white rounded-xl focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 text-sm md:text-base" 
                            value={remarks} 
                            onChange={(e) => setRemarks(e.target.value)} 
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Default Layout for all other users */
                    <div className="flex-grow grid grid-cols-1 md:grid-cols-4 gap-3 lg:gap-4">
                      <div className="space-y-1.5 md:col-span-1 relative" ref={dropdownRef}>
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">Transfer To</label>
                        <div className="relative bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus-within:ring-4 focus-within:ring-blue-600/10 focus-within:border-blue-600 transition-all flex items-center">
                          <ArrowRightLeft className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-400 z-10" />
                          {firstLinkedMatch && (
                            <div className="absolute inset-0 pl-11 pr-8 py-2.5 md:py-3 pointer-events-none flex items-center font-bold text-slate-800 dark:text-slate-300 select-none z-0">
                              <span className="text-transparent">{firstLinkedMatch.party_name.slice(0, linkedSearch.length)}</span>
                              <span className="inline-flex items-center gap-1.5 bg-blue-50/95 dark:bg-blue-950/30 text-blue-700 dark:text-blue-400 border border-blue-100 dark:border-blue-900/30 rounded-lg px-2 py-0.5 text-xs font-black ml-1 shadow-sm shrink-0 animate-in fade-in-50 zoom-in-95 duration-150">
                                {firstLinkedMatch.party_name.slice(linkedSearch.length)}
                                <kbd className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded px-1 text-[9px] text-blue-500 font-black shadow-xs">TAB</kbd>
                              </span>
                            </div>
                          )}
                          <input 
                            ref={linkedSearchRef} 
                            placeholder="Search Party..." 
                            className="w-full pl-11 pr-8 py-2.5 md:py-3 bg-transparent outline-none font-bold text-slate-800 dark:text-white relative z-10 text-sm md:text-base" 
                            value={linkedSearch} 
                            onChange={(e) => { 
                              const val = e.target.value;
                              setLinkedSearch(val); 
                              setIsLinkedSearchOpen(true); 
                              setHighlightedIndex(0); 
                              if (linkedParty && val !== linkedParty.party_name) {
                                setLinkedParty(null);
                              }
                            }} 
                            onClick={() => setIsLinkedSearchOpen(true)} 
                            onKeyDown={(e) => { 
                              if (e.key === 'Escape') {
                                e.preventDefault();
                                setIsLinkedSearchOpen(false);
                              } else if (e.key === 'ArrowDown') { 
                                e.preventDefault();
                                setIsLinkedSearchOpen(true); 
                                setHighlightedIndex(p => Math.min(p+1, filteredLinkedParties.length-1)); 
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                setHighlightedIndex(p => Math.max(p-1, 0)); 
                              } else if (e.key === 'Enter' || e.key === 'Tab') {
                                if (isSearchActive && firstLinkedMatch) {
                                  e.preventDefault();
                                  handleSelectLinkedParty(firstLinkedMatch);
                                } else if (isSearchActive && filteredLinkedParties.length > 0) {
                                  e.preventDefault();
                                  handleSelectLinkedParty(filteredLinkedParties[highlightedIndex]);
                                } else if (linkedParty) {
                                  e.preventDefault();
                                  amountInputRef.current?.focus();
                                }
                              }
                            }} 
                          />
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-300 dark:text-slate-600 z-10 pointer-events-none" />
                          {isLinkedSearchOpen && filteredLinkedParties.length > 0 && (
                            <div className="absolute bottom-full left-0 w-full mb-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl dark:shadow-none max-h-60 overflow-y-auto z-50">
                              {filteredLinkedParties.map((p, i) => (
                                <div 
                                  key={p.id} 
                                  onClick={() => handleSelectLinkedParty(p)} 
                                  className={`px-5 py-3 cursor-pointer flex justify-between items-center ${i === highlightedIndex ? 'bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-455' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'}`}
                                >
                                  <span className="font-bold">{p.party_name}</span>
                                  <span className="text-[10px] font-black opacity-40 dark:opacity-60 uppercase">{p.sr_no}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="space-y-1.5 md:col-span-1">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">Amount (₹)</label>
                        <input 
                          ref={amountInputRef} 
                          required 
                          type="number" 
                          step="1" 
                          placeholder="3000 (CR) or -3000 (DR)" 
                          className={`w-full px-4 md:px-5 py-2.5 md:py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 outline-none font-black text-lg md:text-xl transition-colors ${getAmountColorClass()}`} 
                          value={amount} 
                          onChange={(e) => setAmount(e.target.value)} 
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              remarksInputRef.current?.focus();
                            }
                          }}
                        />
                      </div>
                      <div className="space-y-1.5 md:col-span-2">
                        <label className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">Narration / Remarks</label>
                        <div className="relative">
                          <Plus className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                          <input 
                            ref={remarksInputRef}
                            placeholder="Enter details..." 
                            className="w-full pl-11 pr-4 py-2.5 md:py-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none font-medium text-slate-800 dark:text-white rounded-xl focus:ring-4 focus:ring-blue-600/10 focus:border-blue-600 text-sm md:text-base" 
                            value={remarks} 
                            onChange={(e) => setRemarks(e.target.value)} 
                          />
                        </div>
                      </div>
                    </div>
                  )}
                  <button 
                    type="submit" 
                    disabled={submitting || !amount || parseFloat(amount) === 0 || (!isLofferUser && !linkedParty) || isOldRecordsView} 
                    className="bg-blue-600 hover:bg-blue-700 text-white px-8 py-2.5 md:py-3 rounded-xl font-black text-base flex items-center justify-center gap-3 transition-all shadow-lg shadow-blue-200 dark:shadow-none disabled:opacity-50 h-[46px] md:h-[52px] w-full lg:w-auto shrink-0"
                  >
                    {submitting ? <RefreshCcw className="w-5 h-5 animate-spin" /> : 'Save Entry'}
                  </button>
                </form>
              </div>
            </div>
            <div className="hidden lg:flex lg:w-64 bg-white dark:bg-slate-900 lg:border-l border-slate-200 dark:border-slate-800 p-4 flex-col gap-2 shrink-0 shadow-sm transition-colors duration-200">
              {sidebarButtons.map((btn) => (
                <button 
                  key={btn.name} 
                  onClick={btn.action} 
                  disabled={btn.disabled} 
                  className={`w-full flex items-center gap-4 px-5 py-3 rounded-xl font-bold text-sm transition-all hover:scale-[1.02] active:scale-95 ${
                    btn.color.includes('bg-slate-100') ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700' : btn.color
                  } ${btn.disabled ? 'opacity-30 cursor-not-allowed scale-100' : ''}`}
                >
                  {btn.icon}
                  {btn.name}
                </button>
              ))}
              <div className="flex-grow"></div>
            </div>
          </div>

          {/* Mobile Actions Drawer overlay */}
          {isSidebarOpen && (
            <div className="fixed inset-0 z-50 lg:hidden">
              {/* Backdrop */}
              <div 
                className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs transition-opacity animate-in fade-in duration-200" 
                onClick={() => setIsSidebarOpen(false)}
              />
              {/* Drawer Content */}
              <div className="fixed inset-x-0 bottom-0 max-h-[85vh] bg-white dark:bg-slate-900 rounded-t-[2rem] border-t border-slate-200 dark:border-slate-800 p-6 shadow-2xl overflow-y-auto transition-transform duration-300 ease-out animate-in slide-in-from-bottom">
                <div className="flex items-center justify-between mb-5">
                  <h3 className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Actions</h3>
                  <button 
                    onClick={() => setIsSidebarOpen(false)}
                    className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 dark:text-slate-500 transition-all"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3 pb-4">
                  {sidebarButtons.map((btn) => (
                    <button 
                      key={btn.name} 
                      onClick={() => {
                        setIsSidebarOpen(false);
                        btn.action();
                      }} 
                      disabled={btn.disabled} 
                      className={`flex items-center gap-3 px-4 py-3 rounded-xl font-bold text-xs transition-all active:scale-95 ${
                        btn.color.includes('bg-slate-100') ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700' : btn.color
                      } ${btn.disabled ? 'opacity-30 cursor-not-allowed scale-100' : ''}`}
                    >
                      {btn.icon}
                      <span>{btn.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
      
      {/* Refactored Modular Modals */}
      <EditTransactionModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        editFormData={editFormData}
        setEditFormData={setEditFormData}
        isEditLinkedSearchOpen={isEditLinkedSearchOpen}
        setIsEditLinkedSearchOpen={setIsEditLinkedSearchOpen}
        editHighlightedIndex={editHighlightedIndex}
        setEditHighlightedIndex={setEditHighlightedIndex}
        filteredEditLinkedParties={filteredEditLinkedParties}
        firstEditLinkedMatch={firstEditLinkedMatch}
        selectEditLinkedParty={selectEditLinkedParty}
        onSave={saveModification}
        submitting={submitting}
      />

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        type={confirmDialog.type}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
      />

      <DcReportModal
        isOpen={isDcModalOpen}
        onClose={() => setIsDcModalOpen(false)}
        dcFromDate={dcFromDate}
        setDcFromDate={setDcFromDate}
        dcToDate={dcToDate}
        setDcToDate={setDcToDate}
        fetchDcReport={fetchDcReport}
        isDcLoading={isDcLoading}
        dcReportData={dcReportData}
        setDcReportData={setDcReportData}
      />

      <PrintConfigModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        onConfirm={handlePrintConfirm}
      />

      <WhatsAppReportModal
        isOpen={isWhatsAppModalOpen}
        onClose={() => setIsWhatsAppModalOpen(false)}
        party={selectedParty}
        transactions={transactions}
        companyName={profile?.company_name || 'LOFFERS DTF'}
        companyPhone={profile?.company_phone || ''}
        onPartyPhoneUpdated={(partyId, newPhone) => {
          markLocalPartyMutation();
          setParties(prev => prev.map(p => p.id === partyId ? { ...p, phone: newPhone } : p));
          if (selectedParty && selectedParty.id === partyId) {
            setSelectedParty(prev => prev ? { ...prev, phone: newPhone } : null);
          }
        }}
      />
      </div>

      {/* Premium Printable PDF Layout */}
      {selectedParty && (
        <LedgerPrintLayout
          selectedParty={selectedParty}
          printTransactions={filteredPrintTransactions}
          printTotalCredit={printTotalCredit}
          printTotalDebit={printTotalDebit}
          printFinalBalance={printFinalBalance}
          printFilterType={printFilterType}
          printStartDate={printStartDate}
          printEndDate={printEndDate}
          printOpeningBalance={printOpeningBalance}
          isLofferUser={isLofferUser}
        />
      )}
    </>
  );
};

export default LedgerView;
