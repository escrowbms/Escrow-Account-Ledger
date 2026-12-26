import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Settings, PlusCircle, Database, BarChart3, TrendingUp, Users, Activity, AlertCircle, Cloud } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { GlobalLoader } from '../components/ui/GlobalLoader';
import { autoBackupService, type AutoBackupConfig } from '../services/autoBackupService';

interface PartyLatestTxn {
  balance: number;
}

interface DashboardPartyRow {
  id: string;
  monday_final: boolean | string | null;
  system_type: string | null;
  transactions: PartyLatestTxn[] | null;
}

const Dashboard = () => {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const lastFetchedAtRef = useRef<number>(0);
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const [autoConfig, setAutoConfig] = useState<AutoBackupConfig | null>(() => 
    user ? autoBackupService.getConfig(user.id) : null
  );
  useEffect(() => {
    if (user) {
      setAutoConfig(autoBackupService.getConfig(user.id));
    }
    const handleChange = () => {
      if (user) setAutoConfig(autoBackupService.getConfig(user.id));
    };
    window.addEventListener('escrow_auto_backup_change', handleChange);
    return () => window.removeEventListener('escrow_auto_backup_change', handleChange);
  }, [user]);
  const [companyName, setCompanyName] = useState<string>(() => {
    return localStorage.getItem('cached_dashboard_company') || '';
  });
  const defaultStats = {
    totalParties: 0,
    todayEntries: 0,
    overallBalance: 0,
    todayVolume: 0,
    totalCommission: 0,
    pendingFinals: 0
  };
  const [statsData, setStatsData] = useState(() => {
    try {
      const cached = localStorage.getItem('cached_dashboard_stats');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === 'object') {
          return { ...defaultStats, ...parsed };
        }
      }
      return defaultStats;
    } catch {
      return defaultStats;
    }
  });
  const [loading, setLoading] = useState(() => {
    try {
      const cached = localStorage.getItem('cached_dashboard_stats');
      return !cached;
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (profile) {
      const name = profile.company_name || profile.full_name || user?.user_metadata?.full_name || 'Valued User';
      setCompanyName(name);
      try {
        localStorage.setItem('cached_dashboard_company', name);
      } catch {
        // ignore localStorage quota errors
      }
    }
  }, [profile, user?.user_metadata?.full_name]);

  useEffect(() => {
    if (!user?.id) return;
    let mounted = true;
    const fetchDashboardData = async () => {
      try {
        lastFetchedAtRef.current = Date.now();
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const activeProfile = profileRef.current;
        const profilePromise = activeProfile
          ? Promise.resolve({ data: activeProfile, error: null })
          : supabase
              .from('profiles')
              .select('full_name, company_name')
              .eq('id', user.id)
              .maybeSingle();

        // Fetch profile (only if not yet loaded), each party's single latest balance, and today's transactions
        const [profileRes, partiesRes, todayTnsRes] = await Promise.all([
          profilePromise,
          supabase
            .from('parties')
            .select(`
              id,
              monday_final,
              system_type,
              transactions (
                balance,
                transaction_date,
                created_at
              )
            `)
            .eq('user_id', user.id)
            .order('transaction_date', { foreignTable: 'transactions', ascending: false })
            .order('created_at', { foreignTable: 'transactions', ascending: false })
            .limit(1, { foreignTable: 'transactions' }),
          supabase
            .from('transactions')
            .select('credit, debit')
            .eq('user_id', user.id)
            .gte('transaction_date', today.toISOString())
        ]);

        if (profileRes.error) throw profileRes.error;
        if (partiesRes.error) throw partiesRes.error;
        if (todayTnsRes.error) throw todayTnsRes.error;

        const profileData = profileRes.data;
        const partiesData = (partiesRes.data || []) as DashboardPartyRow[];
        const todayTns = todayTnsRes.data;

        if (mounted && profileData) {
          const name = profileData.company_name || profileData.full_name || user.user_metadata?.full_name || 'Valued User';
          setCompanyName(name);
          try {
            localStorage.setItem('cached_dashboard_company', name);
          } catch {
            // ignore localStorage quota errors
          }
        }

        const totalParties = partiesData.length;
        const pendingFinals = partiesData.filter(
          p => p.monday_final !== true && String(p.monday_final) !== 'true' && p.system_type === 'normal'
        ).length;
        const todayEntries = todayTns?.length || 0;
        const todayVolume = Math.round(todayTns?.reduce((sum, t) => sum + Math.max(t.credit, t.debit), 0) || 0);

        // Calculate Commission from the commission system party's latest transaction
        const commissionParty = partiesData.find(p => p.system_type === 'commission');
        const commissionTns = commissionParty?.transactions;
        const totalCommission = commissionTns && commissionTns.length > 0
          ? Math.round(Number(commissionTns[0].balance) || 0)
          : 0;

        // Calculate Overall Balance from each party's latest transaction balance
        let totalBalance = 0;
        partiesData.forEach(p => {
          const tns = p.transactions;
          if (tns && tns.length > 0) {
            totalBalance += Number(tns[0].balance) || 0;
          }
        });

        if (mounted) {
          const newStats = {
            totalParties,
            todayEntries,
            overallBalance: Math.round(totalBalance),
            todayVolume,
            totalCommission,
            pendingFinals
          };
          setStatsData(newStats);
          try {
            localStorage.setItem('cached_dashboard_stats', JSON.stringify(newStats));
          } catch {
            // ignore localStorage quota errors
          }
        }
      } catch (err) {
        console.error('Error fetching dashboard data:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    fetchDashboardData();

    // Refresh quietly only when returning to this tab after > 20s (avoids persistent idle WebSocket heartbeats)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchedAtRef.current > 20000) {
        fetchDashboardData();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => { 
      mounted = false; 
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user?.id]);
  const stats = [
    { name: 'Total Parties', value: (statsData?.totalParties ?? 0).toString(), icon: <Users className="w-5 h-5" />, color: 'blue' },
    { name: 'Today Entries', value: (statsData?.todayEntries ?? 0).toString(), icon: <Activity className="w-5 h-5" />, color: 'green' },
    { 
      name: 'Overall Balance', 
      value: `₹ ${Math.abs(Math.round(statsData?.overallBalance ?? 0)).toLocaleString()} ${(statsData?.overallBalance ?? 0) >= 0 ? 'Cr' : 'Dr'}`, 
      icon: <TrendingUp className="w-5 h-5" />, 
      color: (statsData?.overallBalance ?? 0) >= 0 ? 'emerald' : 'rose' 
    },
    { name: "Today's Volume", value: `₹ ${Math.round(statsData?.todayVolume ?? 0).toLocaleString()}`, icon: <Database className="w-5 h-5" />, color: 'orange' },
    { name: 'Total Commission', value: `₹ ${Math.abs(Math.round(statsData?.totalCommission ?? 0)).toLocaleString()}`, icon: <BarChart3 className="w-5 h-5" />, color: 'indigo' },
    { name: 'Pending Finals', value: (statsData?.pendingFinals ?? 0).toString(), icon: <AlertCircle className="w-5 h-5" />, color: 'amber' },
  ];
  const quickActions = [
    { name: 'Configure Settings', desc: 'Setup your business profile & preferences', icon: <Settings />, link: '/configure/company' },
    { name: 'Create New Party', desc: 'Add new clients or business partners', icon: <PlusCircle />, link: '/create/party' },
    { name: 'Data Entry', desc: 'Record daily credit/debit transactions', icon: <Database />, link: '/ledger' },
    { name: 'View Reports', desc: 'Check balances and transaction history', icon: <BarChart3 />, link: '/reports/parties' },
  ];
  if (loading) {
    return <GlobalLoader fullScreen={false} />;
  }
  return (
    <div className="w-full pb-20 bg-slate-50 dark:bg-slate-950 min-h-screen transition-colors duration-200">
      {/* Welcome Header */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 py-12 transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="space-y-2">
            <h1 className="text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Welcome, <span className="text-blue-600 dark:text-blue-400">{companyName}</span>
            </h1>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-slate-500 dark:text-slate-400 text-lg">Here's an overview of your escrow accounts today.</p>
              <button
                type="button"
                onClick={() => navigate('/configure/online-backup')}
                className="self-start sm:self-auto inline-flex items-center gap-2 px-3.5 py-1.5 bg-blue-50/80 hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-900/60 border border-blue-200/60 dark:border-blue-800/60 rounded-xl text-xs font-semibold text-blue-700 dark:text-blue-300 transition shadow-sm group"
                title="View Backup Status & Settings"
              >
                <Cloud className="w-3.5 h-3.5 text-blue-500 group-hover:scale-110 transition-transform" />
                <span>
                  Last Backup: <strong className="font-bold text-slate-900 dark:text-white">{autoBackupService.formatDate(autoConfig?.lastDriveBackupAt || autoConfig?.lastLocalBackupAt)}</strong>
                </span>
                {(autoConfig?.lastDriveBackupAt || autoConfig?.lastLocalBackupAt) && (
                  <span className="text-[10px] bg-blue-200/60 dark:bg-blue-900/80 px-1.5 py-0.5 rounded-md font-bold text-blue-800 dark:text-blue-300">
                    {autoBackupService.formatRelativeTime(autoConfig?.lastDriveBackupAt || autoConfig?.lastLocalBackupAt)}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-12">
        {/* Stats Section */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
          {stats.map((stat) => (
            <div key={stat.name} className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center gap-5 transition-all hover:shadow-lg dark:hover:shadow-blue-500/5">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center ${
                stat.color === 'emerald' ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400' : 
                stat.color === 'rose' ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/30 dark:text-rose-400' : 
                stat.color === 'orange' ? 'bg-orange-50 text-orange-600 dark:bg-orange-950/30 dark:text-orange-400' :
                stat.color === 'indigo' ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/30 dark:text-indigo-400' :
                stat.color === 'amber' ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400' :
                'bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400'
              }`}>
                {stat.icon}
              </div>
              <div>
                <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{stat.name}</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{stat.value}</p>
              </div>
            </div>
          ))}
        </div>
        {/* Quick Actions Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {quickActions.map((action) => (
            <div 
              key={action.name} 
              onClick={() => navigate(action.link)}
              className="bg-white dark:bg-slate-900 p-8 rounded-3xl border border-slate-200 dark:border-slate-800 hover:border-blue-500/50 dark:hover:border-blue-500/40 hover:shadow-2xl dark:hover:shadow-blue-500/5 transition-all cursor-pointer group relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 p-3 opacity-10 dark:opacity-5 scale-150 rotate-12 group-hover:rotate-0 transition-transform text-slate-400 dark:text-slate-500">
                {action.icon}
              </div>
              <div className="w-14 h-14 bg-slate-50 dark:bg-slate-950 rounded-2xl flex items-center justify-center text-slate-400 dark:text-slate-500 mb-6 group-hover:bg-blue-600 group-hover:text-white transition-all">
                {action.icon}
              </div>
              <h3 className="text-xl font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">{action.name}</h3>
              <p className="text-slate-500 dark:text-slate-400 text-sm mt-2 leading-relaxed">{action.desc}</p>
            </div>
          ))}
        </div>
        {/* Recent Activity Placeholder (Could be expanded later) */}
        <div className="mt-12 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm transition-colors duration-200">
          <div className="px-8 py-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center text-slate-900 dark:text-white">
            <h3 className="text-lg font-bold">Recent Activity</h3>
            <button 
              onClick={() => navigate('/ledger')}
              className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              View Ledger
            </button>
          </div>
          <div className="p-8 text-center py-20 text-slate-400 dark:text-slate-500 italic">
            Check your ledger for the most up-to-date transaction history.
          </div>
        </div>
      </div>
    </div>
  );
};
export default Dashboard;
