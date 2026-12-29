'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  ChevronRight,
  FolderGit2,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ScanSearch,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { getApiHealth } from '@/lib/api/securelens';
import { cn } from '@/lib/utils';
import { SecureLensLogo } from './SecureLensLogo';

const PUBLIC_PATHS = new Set(['/', '/login', '/signup']);

const NAV_GROUPS = [
  {
    label: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Overview', icon: LayoutDashboard, exact: true },
      { href: '/projects', label: 'Projects', icon: FolderGit2, exact: false },
    ],
  },
  {
    label: 'Security',
    items: [
      { href: '/scans', label: 'Scans', icon: ScanSearch, exact: false },
      { href: '/findings', label: 'Findings', icon: ShieldAlert, exact: false },
    ],
  },
];

function getBreadcrumb(pathname: string): {
  parent?: { label: string; href: string };
  current: string;
} {
  if (pathname === '/dashboard') return { current: 'Overview' };
  if (pathname === '/projects/new') {
    return { parent: { label: 'Projects', href: '/projects' }, current: 'New scan' };
  }
  if (pathname.startsWith('/projects/')) {
    return { parent: { label: 'Projects', href: '/projects' }, current: 'Project detail' };
  }
  if (pathname === '/projects') return { current: 'Projects' };
  if (pathname.startsWith('/scans/')) {
    return { parent: { label: 'Scans', href: '/scans' }, current: 'Scan detail' };
  }
  if (pathname === '/scans') return { current: 'Scans' };
  if (pathname.startsWith('/findings')) return { current: 'Findings' };
  return { current: 'SecureLens' };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return (parts[0]?.[0] ?? 'U').toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const isPublicPage = PUBLIC_PATHS.has(pathname);

  useEffect(() => {
    if (isPublicPage || authLoading) return;
    if (!user) {
      const next = encodeURIComponent(pathname);
      router.replace(`/login?next=${next}`);
    }
  }, [isPublicPage, authLoading, user, pathname, router]);

  useEffect(() => {
    if (isPublicPage || !user) return;
    let active = true;
    const check = () => {
      getApiHealth()
        .then(() => {
          if (active) setApiOnline(true);
        })
        .catch(() => {
          if (active) setApiOnline(false);
        });
    };
    check();
    const interval = setInterval(check, 30_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isPublicPage, user]);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
      router.replace('/login');
    } finally {
      setLoggingOut(false);
    }
  };

  // Public routes (landing, login, signup) render without the private workspace shell.
  if (isPublicPage) {
    return <>{children}</>;
  }

  // Never fetch or render private dashboard data before authentication is confirmed.
  if (authLoading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B1220] text-[#A8B6C9]">
        <div className="flex items-center gap-3 text-[14px]">
          <Loader2 className="h-5 w-5 animate-spin text-[#A3E635]" aria-hidden="true" />
          <span>{authLoading ? 'Checking session...' : 'Redirecting to sign in...'}</span>
        </div>
      </div>
    );
  }

  const breadcrumb = getBreadcrumb(pathname);

  const renderSidebar = (isMobile: boolean) => {
    const isMini = !isMobile && collapsed;

    return (
      <div className="flex h-full flex-col border-r border-slate-400/14 bg-[#0D1625]">
        <div
          className={cn(
            'flex h-16 items-center border-b border-slate-400/14',
            isMini ? 'justify-center px-2' : 'justify-between px-5',
          )}
        >
          <Link href="/dashboard" className="focus:outline-none" title="SecureLens Overview">
            <SecureLensLogo compact={isMini} />
          </Link>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="rounded-md p-1.5 text-[#A8B6C9] hover:bg-[#172438] hover:text-[#F8FAFC] cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!isMini ? (
                <p className="mb-2 px-2.5 text-[12px] font-medium text-[#74849A]">{group.label}</p>
              ) : null}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const isActive = item.exact
                    ? pathname === item.href
                    : pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={isMini ? item.label : undefined}
                      className={cn(
                        'group relative flex items-center rounded-md text-[14px] transition-colors duration-150',
                        isMini ? 'h-10 justify-center px-0' : 'gap-3 px-2.5 py-2',
                        isActive
                          ? 'bg-[#172438] font-medium text-[#F8FAFC]'
                          : 'text-[#A8B6C9] hover:bg-[#111D2E] hover:text-[#F8FAFC]',
                      )}
                    >
                      {isActive ? (
                        <span
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-[#A3E635]"
                          aria-hidden="true"
                        />
                      ) : null}
                      <Icon
                        className={cn(
                          'h-[18px] w-[18px] shrink-0',
                          isActive ? 'text-[#A3E635]' : 'text-[#74849A] group-hover:text-[#A8B6C9]',
                        )}
                        aria-hidden="true"
                      />
                      {!isMini ? <span>{item.label}</span> : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-slate-400/14 p-3 space-y-2">
          {/* Authenticated user profile & logout */}
          <div
            className={cn(
              'rounded-md border border-slate-400/14 bg-[#111D2E]',
              isMini ? 'flex flex-col items-center gap-2 p-2' : 'p-2.5',
            )}
          >
            <div className={cn('flex items-center', isMini ? 'justify-center' : 'gap-2.5')}>
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#A3E635]/30 bg-[#A3E635]/12 text-[12px] font-semibold text-[#A3E635]"
                title={`${user.name} (${user.email})`}
              >
                {getInitials(user.name)}
              </span>
              {!isMini ? (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-[#F8FAFC]">{user.name}</p>
                  <p className="truncate text-[12px] text-[#74849A]">{user.email}</p>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              title="Log out"
              aria-label="Log out"
              className={cn(
                'flex items-center rounded-md text-[13px] text-[#A8B6C9] hover:bg-[#172438] hover:text-[#FCA5A5] transition-colors cursor-pointer disabled:opacity-60',
                isMini
                  ? 'h-8 w-8 justify-center'
                  : 'mt-2.5 h-8 w-full justify-center gap-2 border border-slate-400/14 bg-[#0D1625]',
              )}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              {!isMini ? <span>{loggingOut ? 'Signing out...' : 'Log out'}</span> : null}
            </button>
          </div>

          <div
            className={cn(
              'rounded-md border border-slate-400/14 bg-[#111D2E]',
              isMini ? 'flex justify-center p-2.5' : 'px-3 py-2.5',
            )}
            title={
              isMini
                ? `Backend API: ${apiOnline === true ? 'Online' : apiOnline === false ? 'Offline' : 'Checking'}`
                : undefined
            }
          >
            {isMini ? (
              <span
                className={cn(
                  'h-2.5 w-2.5 rounded-full',
                  apiOnline === true
                    ? 'bg-[#4ADE80]'
                    : apiOnline === false
                      ? 'bg-[#F87171]'
                      : 'bg-[#74849A]',
                )}
                aria-label="API status indicator"
              />
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[13px] font-medium text-[#A8B6C9]">
                    <Activity className="h-3.5 w-3.5 text-[#74849A]" aria-hidden="true" />
                    System status
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 text-[12px] font-medium',
                      apiOnline === true
                        ? 'text-[#4ADE80]'
                        : apiOnline === false
                          ? 'text-[#F87171]'
                          : 'text-[#74849A]',
                    )}
                  >
                    <span
                      className={cn(
                        'h-2 w-2 rounded-full',
                        apiOnline === true
                          ? 'bg-[#4ADE80]'
                          : apiOnline === false
                            ? 'bg-[#F87171]'
                            : 'bg-[#74849A]',
                      )}
                      aria-hidden="true"
                    />
                    {apiOnline === true ? 'Online' : apiOnline === false ? 'Offline' : 'Checking'}
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-[#74849A]">Semgrep · Gemini API</p>
              </>
            )}
          </div>

          {!isMobile ? (
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={cn(
                'flex h-9 w-full items-center rounded-md text-[13px] text-[#74849A] hover:bg-[#172438] hover:text-[#F8FAFC] transition-colors cursor-pointer',
                isMini ? 'justify-center' : 'gap-2 px-2.5',
              )}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <>
                  <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                  <span>Collapse</span>
                </>
              )}
            </button>
          ) : null}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen w-full bg-[#0B1220] text-[#F8FAFC]">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block transition-[width] duration-150',
          collapsed ? 'lg:w-[68px]' : 'lg:w-60',
        )}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="fixed inset-0 bg-[#05080d]/75"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[82vw]">{renderSidebar(true)}</div>
        </div>
      ) : null}

      {/* Main content shell */}
      <div
        className={cn(
          'flex min-h-screen min-w-0 flex-1 flex-col transition-[padding] duration-150',
          collapsed ? 'lg:pl-[68px]' : 'lg:pl-60',
        )}
      >
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-400/14 bg-[#0B1220]/95 px-5 backdrop-blur-sm sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-md border border-slate-400/20 bg-[#111D2E] p-2 text-[#A8B6C9] hover:bg-[#172438] hover:text-[#F8FAFC] lg:hidden cursor-pointer"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[14px]">
              {breadcrumb.parent ? (
                <>
                  <Link
                    href={breadcrumb.parent.href}
                    className="truncate text-[#A8B6C9] hover:text-[#F8FAFC] transition-colors"
                  >
                    {breadcrumb.parent.label}
                  </Link>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#74849A]" aria-hidden="true" />
                </>
              ) : null}
              <span className="truncate font-medium text-[#F8FAFC]">{breadcrumb.current}</span>
            </nav>
          </div>

          <Link
            href="/projects/new"
            className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md bg-[#A3E635] px-4 text-[13px] font-semibold text-[#0B1220] transition-colors hover:bg-[#B5EF52]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>New scan</span>
          </Link>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-5 py-7 sm:px-7 lg:px-10">
          {children}
        </main>
      </div>
    </div>
  );
}
