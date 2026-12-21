import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { 
  ChevronDown, 
  User, 
  LogOut, 
  Settings, 
  PlusCircle, 
  Database, 
  BarChart3,
  LogIn,
  Menu,
  X,
  FileText,
  Building2,
  Sun,
  Moon,
  Download,
  Cloud,
  RefreshCw,
  TrendingUp
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { autoBackupService, type AutoBackupConfig } from '../../services/autoBackupService';

const Navbar = () => {
  const { user, profile, signOut, isRegularUser } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);

  const isLofferUser = isRegularUser;

  const dropdownRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setActiveDropdown(null);
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Displaying profile company name or fallback
  const displayCompanyName = profile?.company_name || 'Escrow Ledger';

  const navItems = [
    { 
      name: 'Configure', 
      icon: <Settings className="w-4 h-4" />,
      subItems: [
        { name: 'Company Settings', icon: <Building2 className="w-4 h-4" />, path: '/configure/company' },
        { name: 'Backup', icon: <Download className="w-4 h-4" />, path: '/configure/backup' },
        { name: 'Online Backup', icon: <Cloud className="w-4 h-4" />, path: '/configure/online-backup' }
      ]
    },
    { 
      name: 'Create', 
      icon: <PlusCircle className="w-4 h-4" />,
      subItems: [
        { name: 'Create New Party', icon: <PlusCircle className="w-4 h-4" />, path: '/create/party' },
        { name: 'Party Report', icon: <FileText className="w-4 h-4" />, path: '/reports/parties' }
      ]
    },
    { 
      name: 'Data Entry', 
      icon: <Database className="w-4 h-4" />,
      subItems: [
        { name: 'Party A/C Ledger', icon: <Database className="w-4 h-4" />, path: '/ledger' }
      ]
    },
    { 
      name: 'Reports', 
      icon: <BarChart3 className="w-4 h-4" />,
      subItems: [
        { name: 'Final Balance', icon: <FileText className="w-4 h-4" />, path: '/reports/balance' },
        { name: 'Profit/Loss Report', icon: <BarChart3 className="w-4 h-4" />, path: '/reports/profit-loss' },
        { name: 'Transaction Report', icon: <FileText className="w-4 h-4" />, path: '/reports/transactions' },
        ...(isLofferUser
          ? [{ name: 'Work & Receive', icon: <TrendingUp className="w-4 h-4" />, path: '/reports/work-receive' }]
          : [])
      ]
    },
  ];

  return (
    <nav className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80 sticky top-0 z-50 w-full transition-all duration-200" ref={dropdownRef}>
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 xl:px-12">
        <div className="flex justify-between h-16 items-center">
          {/* Logo - Uses Dynamic Company Name */}
          <Link to={user ? "/dashboard" : "/"} className="flex items-center gap-2 group shrink-0">
            <img src="/logo.png" alt="Logo" className="w-7 h-7 object-contain transition-transform duration-200 group-hover:scale-105" />
            <span className="text-lg font-black tracking-tight text-slate-900 dark:text-white hidden sm:block">
              {displayCompanyName}
            </span>
          </Link>

          {/* Desktop Menu */}
          <div className="hidden md:flex items-center gap-1 lg:gap-2.5 xl:gap-3.5">
            {user && navItems.map((item) => (
              <div key={item.name} className="relative">
                <button
                  onClick={() => setActiveDropdown(activeDropdown === item.name ? null : item.name)}
                  className={`px-3 py-1.5 lg:px-4 lg:py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-1.5 ${
                    activeDropdown === item.name 
                      ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 font-bold' 
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-blue-600 dark:hover:text-blue-400'
                  }`}
                >
                  {item.icon}
                  {item.name}
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${activeDropdown === item.name ? 'rotate-180' : ''}`} />
                </button>

                {activeDropdown === item.name && (
                  <div className="absolute left-0 mt-2 w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl py-2 z-50 animate-in fade-in slide-in-from-top-1 duration-200">
                    {item.subItems.map((sub: any) => (
                      <Link
                        key={sub.name}
                        to={sub.path}
                        onClick={() => setActiveDropdown(null)}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                      >
                        <div className="flex items-center gap-3">
                          {sub.icon}
                          <span>{sub.name}</span>
                        </div>
                        {sub.path === '/configure/online-backup' && autoConfig?.lastDriveBackupAt && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded">
                            {autoBackupService.formatRelativeTime(autoConfig.lastDriveBackupAt) || 'Backed up'}
                          </span>
                        )}
                        {sub.path === '/configure/backup' && autoConfig?.lastLocalBackupAt && (
                          <span className="text-[10px] text-slate-500 font-medium">
                            {autoBackupService.formatRelativeTime(autoConfig.lastLocalBackupAt)}
                          </span>
                        )}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {user && !isLofferUser && (
              <Link
                to="/transfer-entry"
                onClick={() => setActiveDropdown(null)}
                className={`px-3 py-1.5 lg:px-4 lg:py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-1.5 ${
                  location.pathname === '/transfer-entry'
                    ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 font-bold'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-blue-600 dark:hover:text-blue-400'
                }`}
              >
                <RefreshCw className="w-4 h-4" />
                Transfer Entry
              </Link>
            )}
          </div>

          {/* Right Side Actions */}
          <div className="flex items-center gap-2.5 lg:gap-3.5">
            {/* Quick Drive Backup Link */}
            {user && (
              <Link
                to="/configure/online-backup"
                className="px-2.5 py-1.5 sm:px-3 sm:py-2 bg-blue-50/80 hover:bg-blue-100/90 dark:bg-blue-950/40 dark:hover:bg-blue-900/60 text-blue-600 dark:text-blue-400 rounded-xl transition-all border border-blue-200/50 dark:border-blue-800/60 shadow-sm active:scale-95 flex items-center gap-1.5 text-xs font-bold"
                title={autoConfig?.lastDriveBackupAt ? `Last Backup: ${autoBackupService.formatDate(autoConfig.lastDriveBackupAt)}` : 'Google Drive Cloud Backup'}
              >
                <Cloud className="w-4 h-4" />
                <span className="hidden lg:inline">Cloud Backup</span>
                {autoConfig?.lastDriveBackupAt && (
                  <span className="hidden xl:inline text-[10px] opacity-75 font-normal">
                    ({autoBackupService.formatRelativeTime(autoConfig.lastDriveBackupAt)})
                  </span>
                )}
              </Link>
            )}

            {/* Theme Toggle Button */}
            <button
              onClick={toggleTheme}
              className="p-2.5 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-xl transition-all border border-slate-200/50 dark:border-slate-800 shadow-sm active:scale-95"
              title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {user ? (
              <div className="relative">
                <button
                  onClick={() => setIsProfileOpen(!isProfileOpen)}
                  className="flex items-center gap-2 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-750 p-1.5 pr-3 rounded-2xl transition-all border border-slate-200/50 dark:border-slate-800 shadow-sm active:scale-95"
                >
                  <div className="w-8 h-8 bg-blue-600 rounded-full flex items-center justify-center text-white font-bold overflow-hidden">
                    {user.user_metadata?.avatar_url ? (
                      <img src={user.user_metadata.avatar_url} alt="Profile" />
                    ) : (
                      user.email?.[0].toUpperCase()
                    )}
                  </div>
                  <span className="text-sm font-medium hidden sm:block text-slate-700 dark:text-slate-300">
                    {profile?.full_name || 'User'}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isProfileOpen ? 'rotate-180' : ''}`} />
                </button>

                {isProfileOpen && (
                  <div className="absolute right-0 mt-2 w-48 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl py-1 z-50 overflow-hidden">
                    <Link 
                      to="/profile"
                      onClick={() => setIsProfileOpen(false)}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors text-left"
                    >
                      <User className="w-4 h-4" /> Profile
                    </Link>
                    <hr className="border-slate-100 dark:border-slate-800" />
                    <button
                      onClick={() => {
                        signOut();
                        navigate('/');
                      }}
                      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors text-left"
                    >
                      <LogOut className="w-4 h-4" /> Logout
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link
                to="/auth"
                className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-lg font-semibold flex items-center gap-2 transition-all shadow-md shadow-blue-200 dark:shadow-none"
              >
                <LogIn className="w-4 h-4" />
                Sign In
              </Link>
            )}

            {/* Hamburger removed as bottom navigation bar is active on mobile viewports */}
          </div>
        </div>
      </div>

      {/* Mobile Menu Bottom Drawer */}
      {isMobileMenuOpen && createPortal(
        <>
          <div className="md:hidden fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] z-[42]" onClick={() => setIsMobileMenuOpen(false)} />
          <div className="md:hidden fixed bottom-16 left-0 right-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-6 space-y-6 shadow-2xl rounded-t-[2.5rem] overflow-y-auto max-h-[70vh] z-[45] transition-colors duration-200 animate-in slide-in-from-bottom-5">
            <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800">
              <span className="text-sm font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">Navigation Menu</span>
              <button onClick={() => setIsMobileMenuOpen(false)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 transition-all"><X className="w-5 h-5" /></button>
            </div>
            <div className="space-y-5">
              {user && navItems.map((item) => (
                <div key={item.name} className="space-y-2">
                  <div className="flex items-center gap-2 px-2 text-slate-400 dark:text-slate-500 font-black text-[10px] uppercase tracking-widest">
                    {item.icon}
                    {item.name}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {item.subItems.map((sub: any) => (
                      <Link
                        key={sub.name}
                        to={sub.path}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="flex flex-col justify-between p-3 bg-slate-50 dark:bg-slate-950 hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:text-blue-600 dark:hover:text-blue-400 rounded-xl transition-all border border-slate-100 dark:border-slate-900/30"
                      >
                        <div className="text-slate-400 dark:text-slate-500 mb-1">{sub.icon}</div>
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-355 tracking-tight leading-tight">{sub.name}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
              {/* Mobile Transfer Entry Link */}
              {user && !isLofferUser && (
                <Link
                  to="/transfer-entry"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className={`flex items-center justify-between p-4 rounded-2xl font-bold transition-colors ${
                    location.pathname === '/transfer-entry'
                      ? 'bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400'
                      : 'text-slate-700 dark:text-slate-350 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <RefreshCw className="w-5 h-5" />
                    <span className="text-sm">Transfer Entry</span>
                  </div>
                  <ChevronDown className="w-4 h-4 -rotate-90" />
                </Link>
              )}
              {/* Mobile Profile Link */}
              {user && (
                <Link
                  to="/profile"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex items-center justify-between p-4 text-blue-600 dark:text-blue-400 bg-blue-50/50 dark:bg-blue-900/20 rounded-2xl font-bold transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <User className="w-5 h-5" />
                    <span className="text-sm">Manage Profile</span>
                  </div>
                  <ChevronDown className="w-4 h-4 -rotate-90" />
                </Link>
              )}
            </div>
          </div>
        </>,
        document.body
      )}

      {/* Mobile Bottom Tab Bar */}
      {user && createPortal(
        <div className="print:hidden md:hidden fixed bottom-0 left-0 right-0 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 flex justify-around items-center z-40 shadow-[0_-4px_24px_rgba(0,0,0,0.06)]">
          <Link to="/dashboard" className="flex flex-col items-center gap-1 py-1 px-3 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-all">
            <BarChart3 className="w-5 h-5" />
            <span className="text-[9px] font-black uppercase tracking-wider">Home</span>
          </Link>
          <Link to="/ledger" className="flex flex-col items-center gap-1 py-1 px-3 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-all">
            <Database className="w-5 h-5" />
            <span className="text-[9px] font-black uppercase tracking-wider">Ledger</span>
          </Link>
          <Link to="/create/party" className="flex flex-col items-center gap-1 py-1 px-3 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-all">
            <PlusCircle className="w-5 h-5" />
            <span className="text-[9px] font-black uppercase tracking-wider">Create</span>
          </Link>
          <Link to="/reports/balance" className="flex flex-col items-center gap-1 py-1 px-3 text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-all">
            <FileText className="w-5 h-5" />
            <span className="text-[9px] font-black uppercase tracking-wider">Balance</span>
          </Link>
          <button onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)} className={`flex flex-col items-center gap-1 py-1 px-3 transition-all ${isMobileMenuOpen ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500 hover:text-blue-600 dark:hover:text-blue-400'}`}>
            <Menu className="w-5 h-5" />
            <span className="text-[9px] font-black uppercase tracking-wider">Menu</span>
          </button>
        </div>,
        document.body
      )}
    </nav>
  );
};

export default Navbar;
