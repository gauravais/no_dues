import { useState, useMemo } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthContext'
import { departmentApi } from '@/api/department'
import { APP_NAME, FOOTER_DISCLAIMER } from '@/config/brand'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Menu, LogOut, KeyRound, HelpCircle, ChevronDown, ChevronRight, LayoutDashboard,
  ClipboardList, UsersRound, FlaskConical, GraduationCap, Clock3, WalletCards,
  Building2, Layers3, ContactRound, ShieldCheck, ArrowUpRight,
} from 'lucide-react'
import '@fontsource-variable/geist'
import './workspace-design.css'

const NAV_ICONS = {
  '/student': LayoutDashboard,
  '/officer': ClipboardList,
  '/officer/roster': UsersRound,
  '/officer/lab-catalog': FlaskConical,
  '/hod': GraduationCap,
  '/hod/monitor': Clock3,
  '/registrar': WalletCards,
  '/admin/offices': Building2,
  '/admin/structure': Layers3,
  '/admin/users': ContactRound,
  '/admin/roster': UsersRound,
  '/admin/lab-courses': FlaskConical,
  '/verify': ShieldCheck,
  '/change-password': KeyRound,
  '/help': HelpCircle,
}

const ROLE_LABELS = {
  student: 'Student',
  dept_officer: 'Department Officer',
  hod: 'Chairperson (HoD)',
  registrar_accounts: 'Registrar / Accounts',
  admin: 'Administrator',
}

export function AppShell({ children }) {
  const { user, logout, isStudent, isOfficer, isHod, isRegistrar, isAdmin } = useAuth()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()

  // Fetch departments to determine if the officer is assigned to an ACADEMIC department
  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: () => departmentApi.getDepartments(),
    staleTime: 300000,
    enabled: Boolean(user && isOfficer),
  })

  // Multi-department membership extraction
  const userDepts = useMemo(() => {
    if (user?.departments && user.departments.length > 0) {
      return user.departments
    }
    if (user?.department_id) {
      const found = departments.find((d) => d.id === user.department_id)
      return [
        {
          id: user.department_id,
          name: user.department_name,
          kind: found?.kind || 'service',
        },
      ]
    }
    return []
  }, [user, departments])

  const academicMemberships = useMemo(
    () => userDepts.filter((d) => d.kind === 'academic'),
    [userDepts]
  )
  const isAcademicOfficer = isOfficer && academicMemberships.length > 0

  const navLinks = user?.must_change_password
    ? [{ label: 'Change Password', path: '/change-password' }]
    : [
        ...(isStudent ? [{ label: 'My Clearance', path: '/student' }] : []),
        ...(isOfficer
          ? [
              { label: 'Department Queue', path: '/officer' },
              ...(isAcademicOfficer
                ? [
                    { label: 'Student Roster', path: '/officer/roster' },
                    { label: 'Lab Catalog', path: '/officer/lab-catalog' },
                  ]
                : []),
            ]
          : []),
        ...(isHod
          ? [
              { label: 'HoD Approvals', path: '/hod' },
              { label: 'SLA Monitor', path: '/hod/monitor' },
            ]
          : []),
        ...(isRegistrar ? [{ label: 'Refunds & Accounts', path: '/registrar' }] : []),
        ...(isAdmin
          ? [
              { label: 'Offices & Staffing', path: '/admin/offices' },
              { label: 'Academic Structure', path: '/admin/structure' },
              { label: 'Staff Directory', path: '/admin/users' },
              { label: 'Master Roster', path: '/admin/roster' },
              { label: 'Lab Catalog', path: '/admin/lab-courses' },
            ]
          : []),
        { label: 'Verify Certificate', path: '/verify' },
      ]

  const handleLogoutClick = () => {
    setLogoutDialogOpen(true)
  }

  const handleConfirmLogout = () => {
    setLogoutDialogOpen(false)
    logout()
  }

  const activeLink = [...navLinks].sort((a, b) => b.path.length - a.path.length).find(
    (link) => location.pathname === link.path || location.pathname.startsWith(link.path + '/')
  )
  const sectionTitle = location.pathname === '/help' ? 'Help & Guide'
    : location.pathname === '/change-password' ? 'Change Password'
    : activeLink?.label || 'Workspace'
  const roleLabel = ROLE_LABELS[user?.role] || user?.role || 'Guest'
  const displayName = user?.full_name || user?.email || ''
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map((name) => name[0]?.toUpperCase()).join('') || 'U'

  const brand = (
    <Link to="/" className="nd-work-brand" aria-label={APP_NAME + ' home'}>
      <img src="/favicon.svg" alt="" width="41" height="41" />
      <span><strong>{APP_NAME}</strong><small>Clearance & refunds</small></span>
    </Link>
  )

  function renderNav(close) {
    return (
      <nav aria-label="Workspace navigation" className="nd-work-nav">
        {navLinks.map((link) => {
          const Icon = NAV_ICONS[link.path] || LayoutDashboard
          const active = activeLink?.path === link.path
          return (
            <Link key={link.path} to={link.path} onClick={close}
              aria-current={active ? 'page' : undefined}
              className={'nd-work-navlink' + (active ? ' is-active' : '')}>
              <Icon size={18} strokeWidth={1.8} />
              <span>{link.label}</span>
              {link.path === '/verify' ? <ArrowUpRight className="nd-work-nav-end" size={13} /> : active ? <ChevronRight className="nd-work-nav-end" size={14} /> : null}
            </Link>
          )
        })}
      </nav>
    )
  }

  function renderSupport(close) {
    return (
      <div className="nd-work-support">
        <Link to="/help" onClick={close} className={'nd-work-navlink' + (location.pathname === '/help' ? ' is-active' : '')}>
          <HelpCircle size={18} strokeWidth={1.8} /><span>Help & Guide</span>
        </Link>
        {user && location.pathname !== '/change-password' && (
          <Link to="/change-password" onClick={close} className="nd-work-navlink">
            <KeyRound size={18} strokeWidth={1.8} /><span>Change Password</span>
          </Link>
        )}
        {user && (
          <button type="button" onClick={() => { close?.(); handleLogoutClick() }} className="nd-work-navlink nd-work-signout">
            <LogOut size={18} strokeWidth={1.8} /><span>Sign Out</span>
          </button>
        )}
      </div>
    )
  }

  return (
    <div className={'nd-workspace' + (user ? ' nd-workspace-auth' : ' nd-workspace-public')}>
      {user && (
        <aside className="nd-work-sidebar">
          <div className="nd-work-sidebar-top">{brand}</div>
          <div className="nd-work-role">
            <ShieldCheck size={16} strokeWidth={1.8} /><span>{roleLabel} workspace</span>
          </div>
          {renderNav()}
          <div className="nd-work-sidebar-bottom">
            {renderSupport()}
            <div className="nd-work-sidebar-profile">
              <span className="nd-work-avatar">{initials}</span>
              <span className="nd-work-profile-copy"><strong>{displayName}</strong><small>{roleLabel}</small></span>
            </div>
          </div>
        </aside>
      )}
      <div className="nd-work-body">
        <header className="nd-work-topbar">
          <div className="nd-work-topbar-left">
            {user ? (
              <>
                <div className="nd-work-mobile-brand">{brand}</div>
                <div className="nd-work-crumb"><span>Workspace</span><ChevronRight size={15} /><strong>{sectionTitle}</strong></div>
              </>
            ) : brand}
          </div>
          <div className="nd-work-topbar-right">
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="nd-work-account" aria-label="Account menu">
                    <span className="nd-work-avatar">{initials}</span>
                    <span className="nd-work-account-copy">
                      <strong>{displayName}</strong>
                      <small>{userDepts.length > 1 ? `${userDepts.length} assigned offices` : userDepts.length === 1 ? userDepts[0].name : roleLabel}</small>
                    </span>
                    <ChevronDown size={16} className="nd-work-account-arrow" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="nd-work-overlay w-64">
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                    Signed in as <span className="font-semibold text-zinc-900 block truncate">{user.email}</span>
                  </DropdownMenuLabel>
                  {userDepts.length > 0 && (
                    <div className="px-2 py-2 border-y border-zinc-100">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 block mb-1">Assigned Offices ({userDepts.length})</span>
                      <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto">
                        {userDepts.map((d) => (
                          <Badge key={d.id} variant="outline" className="text-[10px] bg-white">{d.name}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild><Link to="/change-password" className="cursor-pointer"><KeyRound size={15} /> Change Password</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link to="/help" className="cursor-pointer"><HelpCircle size={15} /> Help & Guide</Link></DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleLogoutClick} className="cursor-pointer text-red-600 focus:text-red-700"><LogOut size={15} /> Sign Out</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <div className="nd-work-guest-actions">
                <Button variant="ghost" onClick={() => navigate('/verify')}>Verify certificate</Button>
                <Button variant="outline" onClick={() => navigate('/login')}>Sign In</Button>
                <Button onClick={() => navigate('/signup')}>Student Sign Up</Button>
              </div>
            )}
            <div className="nd-work-mobile-menu">
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="Open navigation menu"><Menu size={20} /></Button>
                </SheetTrigger>
                <SheetContent side="left" className="nd-work-overlay nd-work-sheet w-[min(320px,90vw)] bg-white">
                  <SheetHeader className="nd-work-sheet-header">
                    <SheetTitle className="sr-only">Navigation menu</SheetTitle>
                    <SheetDescription className="sr-only">Navigate to your workspace pages and account options.</SheetDescription>
                    <div onClick={() => setMobileOpen(false)}>{brand}</div>
                  </SheetHeader>
                  {user && (
                    <div className="nd-work-sidebar-profile">
                      <span className="nd-work-avatar">{initials}</span>
                      <span className="nd-work-profile-copy"><strong>{displayName}</strong><small>{roleLabel}</small></span>
                    </div>
                  )}
                  {userDepts.length > 0 && (
                    <div className="flex flex-wrap gap-1 px-4">
                      {userDepts.map((d) => <Badge key={d.id} variant="outline" className="text-[10px]">{d.name}</Badge>)}
                    </div>
                  )}
                  {renderNav(() => setMobileOpen(false))}
                  {renderSupport(() => setMobileOpen(false))}
                  {!user && (
                    <div className="grid gap-2 p-4">
                      <Button variant="outline" onClick={() => { setMobileOpen(false); navigate('/login') }}>Sign In</Button>
                      <Button onClick={() => { setMobileOpen(false); navigate('/signup') }}>Student Sign Up</Button>
                    </div>
                  )}
                </SheetContent>
              </Sheet>
            </div>
          </div>
        </header>
        <main className="nd-work-main" id="workspace-main">{children}</main>
        <footer className="nd-work-footer">
          <p>{FOOTER_DISCLAIMER}</p>
          <div><Link to="/help">Help & Guide</Link><Link to="/verify">Public Verification</Link></div>
        </footer>
      </div>
      <AlertDialog open={logoutDialogOpen} onOpenChange={setLogoutDialogOpen}>
        <AlertDialogContent className="nd-work-overlay">
          <AlertDialogHeader>
            <AlertDialogTitle>Sign out of your session?</AlertDialogTitle>
            <AlertDialogDescription>
              You will be signed out of your {APP_NAME} account on this device. Any unsubmitted changes will not be saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmLogout} className="bg-primary text-primary-foreground hover:bg-primary/90 font-semibold">Sign Out</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export default AppShell
