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
import { Menu, LogOut, KeyRound, HelpCircle, ChevronDown } from 'lucide-react'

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

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-40 w-full bg-white border-b border-[hsl(var(--border))]">
        <div className="container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Brand Wordmark */}
          <div className="flex items-center gap-6 min-w-0">
            <Link to="/" className="flex items-center gap-2 shrink-0">
              <span className="text-[hsl(var(--primary))] font-heading font-normal text-lg tracking-wide">
                {APP_NAME}
              </span>
            </Link>

            {/* Desktop Navigation Links */}
            <nav className="hidden md:flex items-center gap-2 flex-wrap">
              {navLinks.map((link) => {
                const isActive = location.pathname === link.path
                return (
                  <Link
                    key={link.path}
                    to={link.path}
                    className={`px-2 py-1 transition-colors text-sm whitespace-nowrap ${
                      isActive
                        ? 'text-[hsl(var(--primary))] underline underline-offset-4 decoration-[hsl(var(--primary))]'
                        : 'text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))]'
                    }`}
                  >
                    {link.label}
                  </Link>
                )
              })}
            </nav>
          </div>

          {/* Right Section: User & Sign Out */}
          <div className="hidden md:flex items-center gap-3 shrink-0">
            {user ? (
              <div className="flex items-center gap-3">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-[hsl(var(--muted))] transition-colors text-left focus:outline-hidden text-[hsl(var(--foreground))]"
                    >
                      <div className="text-right">
                        <div className="text-xs font-semibold text-zinc-900 leading-none">
                          {user.full_name || user.email}
                        </div>
                        <div className="flex items-center justify-end gap-1.5 mt-1">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-medium px-1.5 py-0 bg-zinc-50 border-zinc-200 text-zinc-600 uppercase tracking-wider"
                          >
                            {ROLE_LABELS[user.role] || user.role}
                          </Badge>
                          {userDepts.length > 1 ? (
                            <span className="text-[11px] text-muted-foreground truncate max-w-[130px]">
                              • {userDepts.length} offices
                            </span>
                          ) : userDepts.length === 1 ? (
                            <span className="text-[11px] text-muted-foreground truncate max-w-[130px]">
                              • {userDepts[0].name}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 bg-white shadow-lg border border-zinc-200">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground py-1.5">
                      Signed in as <span className="font-semibold text-zinc-900 block truncate">{user.email}</span>
                    </DropdownMenuLabel>
                    {userDepts.length > 0 && (
                      <div className="px-2 py-1.5 border-t border-b border-zinc-100 bg-zinc-50/50">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 block mb-1">
                          Assigned Offices ({userDepts.length})
                        </span>
                        <div className="flex flex-wrap gap-1 max-h-32 overflow-y-auto">
                          {userDepts.map((d) => (
                            <Badge
                              key={d.id}
                              variant="outline"
                              className="text-[10px] py-0 px-1.5 bg-white border-zinc-200 text-zinc-700"
                            >
                              {d.name}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link to="/change-password" className="cursor-pointer flex items-center gap-2 text-xs py-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-zinc-500" />
                        Change Password
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link to="/help" className="cursor-pointer flex items-center gap-2 text-xs py-1.5">
                        <HelpCircle className="w-3.5 h-3.5 text-zinc-500" />
                        Help & Guide
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={handleLogoutClick}
                      className="cursor-pointer text-xs text-red-600 focus:text-red-700 focus:bg-red-50 flex items-center gap-2 py-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleLogoutClick}
                  className="h-8 gap-1.5 text-xs text-zinc-700 hover:text-red-600 hover:bg-red-50 hover:border-red-200"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/help')}
                  className="text-xs text-zinc-600 hover:text-zinc-900"
                >
                  Help
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/login')}
                  className="text-xs"
                >
                  Sign In
                </Button>
                <Button
                  size="sm"
                  onClick={() => navigate('/signup')}
                  className="text-xs bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] hover:bg-[hsl(var(--primary))]/90"
                >
                  Student Sign Up
                </Button>
              </div>
            )}
          </div>

          {/* Mobile Hamburger Menu */}
          <div className="flex md:hidden items-center gap-2">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))]"
                >
                  <Menu className="h-5 w-5" />
                  <span className="sr-only">Toggle navigation menu</span>
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-72 bg-white p-6">
                <SheetHeader className="text-left border-b border-[hsl(var(--border))] pb-4 mb-4">
                  <SheetTitle className="font-heading font-normal text-lg tracking-wide text-[hsl(var(--primary))]">
                    {APP_NAME}
                  </SheetTitle>
                  {user && (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs font-semibold text-zinc-900 truncate">
                        {user.full_name || user.email}
                      </p>
                      <Badge
                        variant="outline"
                        className="text-[10px] font-medium bg-zinc-50 text-zinc-600"
                      >
                        {ROLE_LABELS[user.role] || user.role}
                      </Badge>
                      {userDepts.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {userDepts.map((d) => (
                            <Badge
                              key={d.id}
                              variant="outline"
                              className="text-[9px] py-0 px-1 bg-zinc-50 text-zinc-700 border-zinc-200"
                            >
                              {d.name}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </SheetHeader>

                <div className="flex flex-col gap-2">
                  {navLinks.map((link) => {
                    const isActive = location.pathname === link.path
                    return (
                      <Link
                        key={link.path}
                        to={link.path}
                        onClick={() => setMobileOpen(false)}
                        className={`px-3 py-2 text-sm transition-colors ${
                          isActive
                            ? 'text-[hsl(var(--primary))] underline underline-offset-4 decoration-[hsl(var(--primary))] bg-[hsl(var(--brand-subtle))]'
                            : 'text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))] hover:bg-[hsl(var(--muted))]'
                        }`}
                      >
                        {link.label}
                      </Link>
                    )
                  })}
                  {user && (
                    <Link
                      to="/change-password"
                      onClick={() => setMobileOpen(false)}
                      className="px-3 py-2 text-sm font-medium rounded-md transition-colors text-zinc-600 hover:bg-zinc-50 flex items-center gap-2"
                    >
                      <KeyRound className="w-4 h-4 text-zinc-400" />
                      Change Password
                    </Link>
                  )}
                  <Link
                    to="/help"
                    onClick={() => setMobileOpen(false)}
                    className="px-3 py-2 text-sm font-medium rounded-md transition-colors text-zinc-600 hover:bg-zinc-50 flex items-center gap-2"
                  >
                    <HelpCircle className="w-4 h-4 text-zinc-400" />
                    Help & Guide
                  </Link>
                </div>

                <div className="mt-8 pt-4 border-t border-zinc-100">
                  {user ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setMobileOpen(false)
                        handleLogoutClick()
                      }}
                      className="w-full gap-2 text-xs text-red-600 hover:bg-red-50"
                    >
                      <LogOut className="w-4 h-4" />
                      Sign Out
                    </Button>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setMobileOpen(false)
                          navigate('/login')
                        }}
                        className="w-full text-xs"
                      >
                        Sign In
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => {
                          setMobileOpen(false)
                          navigate('/signup')
                        }}
                        className="w-full text-xs bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] hover:bg-[hsl(var(--primary))]/90"
                      >
                        Student Sign Up
                      </Button>
                    </div>
                  )}
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-[hsl(var(--border))] bg-white py-6 text-[hsl(var(--muted-foreground))] text-sm">
        <div className="container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>{FOOTER_DISCLAIMER}</p>
          <div className="flex items-center gap-4">
            <Link to="/help" className="text-[hsl(var(--primary))] underline-offset-2 hover:underline">
              Help &amp; Guide
            </Link>
            <span>•</span>
            <Link to="/verify" className="text-[hsl(var(--primary))] underline-offset-2 hover:underline">
              Public Verification
            </Link>
          </div>
        </div>
      </footer>

      {/* Logout Confirmation Dialog */}
      <AlertDialog open={logoutDialogOpen} onOpenChange={setLogoutDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="font-heading text-lg font-normal">
              Sign out of your session?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              You will be signed out of your {APP_NAME} account on this device. Any unsubmitted changes will not be saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="text-xs">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmLogout}
              className="bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-semibold"
            >
              Sign Out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export default AppShell
