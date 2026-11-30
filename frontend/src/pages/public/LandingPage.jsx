import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { APP_NAME, TAGLINE, FOOTER_DISCLAIMER } from '@/config/brand'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { StatusBadge } from '@/components/StatusBadge'
import {
  ArrowRight,
  ShieldCheck,
  Zap,
  CreditCard,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  FileCheck2,
  ChevronRight,
} from 'lucide-react'

const DEPARTMENTS_MARQUEE = [
  'Skill Faculties & Academic Departments',
  'Central University Library',
  'Sports & Gymnasium Section',
  'Hostel Office (Boys & Girls)',
  'Robotics & Automation Lab',
  'Electronics & IoT Workshop',
  'Dean Student Welfare Section',
  'Registrar & Accounts Office',
]

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'University Google Sign-In',
    desc: 'Sign in with your university Google account (@svsu.ac.in) and register bank details. Security deposits are returned directly to this account.',
    icon: CreditCard,
  },
  {
    step: '02',
    title: 'Parallel Reviews',
    desc: 'Clearance requests dispatch to Library, Sports, Hostel, Assigned Labs, and Academic offices at the exact same moment.',
    icon: Zap,
  },
  {
    step: '03',
    title: 'Chairperson Review',
    desc: 'Once every department approves, the Academic Chairperson (HoD) verifies the dossier and generates an official UUID certificate.',
    icon: ShieldCheck,
  },
  {
    step: '04',
    title: 'Refund Disbursed',
    desc: 'Accounts & Registrar verify eligible security deposit deductions and record the bank UTR/NEFT payment reference.',
    icon: FileCheck2,
  },
]

const PREVIEW_DEPARTMENTS = [
  { name: 'Library', status: 'APPROVED', remarks: 'All books returned' },
  { name: 'Sports Section', status: 'APPROVED', remarks: 'Kit returned' },
  { name: 'Computer Lab / Centre', status: 'APPROVED', remarks: 'Equipments verified' },
  { name: 'General Branch', status: 'APPROVED', remarks: 'No transport dues' },
  { name: 'Hostel Office', status: 'APPROVED', remarks: 'Room vacated' },
  { name: 'Dean Student Welfare', status: 'APPROVED', remarks: 'Cleared' },
  { name: 'N.S.S. Section', status: 'APPROVED', remarks: 'Cleared' },
  { name: 'R&S Branch', status: 'APPROVED', remarks: 'Documents verified' },
  { name: 'Academic Department', status: 'PENDING', remarks: 'Under department review' },
  { name: 'Account Section', status: 'REJECTED', remarks: 'Lab breakage fine: Rs. 150' },
]

export function LandingPage() {
  useDocumentTitle('Clearance Portal')
  const heroRef = useRef(null)

  // Lazy load GSAP & Lenis strictly on this route when reduced motion is NOT requested
  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (!prefersReducedMotion) {
      let lenisInstance = null
      let rafId = null

      Promise.all([import('lenis'), import('gsap')]).then(([LenisModule, gsapModule]) => {
        const Lenis = LenisModule.default || LenisModule
        const gsap = gsapModule.gsap || gsapModule.default

        lenisInstance = new Lenis({
          duration: 1.0,
          smoothWheel: true,
        })

        function raf(time) {
          lenisInstance?.raf(time)
          rafId = requestAnimationFrame(raf)
        }
        rafId = requestAnimationFrame(raf)

        if (heroRef.current) {
          gsap.fromTo(
            heroRef.current.querySelectorAll('.reveal-text'),
            { opacity: 0, y: 20 },
            { opacity: 1, y: 0, duration: 0.7, stagger: 0.12, ease: 'power2.out', clearProps: 'transform' }
          )
        }
      }).catch(() => {
        // Fallback gracefully without animations
      })

      return () => {
        if (rafId) {
          cancelAnimationFrame(rafId)
        }
        if (lenisInstance) {
          lenisInstance.destroy()
        }
      }
    }
  }, [])

  return (
    <div className="min-h-screen bg-white text-[hsl(var(--foreground))] font-sans selection:bg-[hsl(var(--primary))] selection:text-white">
      {/* Sticky Navigation Bar with Frosted Glass Blur */}
      <header className="sticky top-0 z-40 w-full border-b border-[hsl(var(--border))] bg-white/90 backdrop-blur-md transition-all">
        <div className="container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2 group">
            <span className="font-heading font-normal text-lg sm:text-xl tracking-wide text-[hsl(var(--primary))] transition-opacity group-hover:opacity-85">
              {APP_NAME}
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            <Link
              to="/verify"
              className="text-xs sm:text-sm font-medium text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))] px-2.5 py-1.5 transition-colors"
            >
              Verify Certificate
            </Link>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="text-xs border-[hsl(var(--border-mid))] text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))]"
            >
              <Link to="/login">Sign In</Link>
            </Button>
            <Button
              asChild
              size="sm"
              className="text-xs bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <Link to="/login">Student Sign In</Link>
            </Button>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <section
        ref={heroRef}
        className="relative overflow-hidden pt-16 pb-20 md:pt-24 md:pb-28 border-b border-[hsl(var(--border))] bg-gradient-to-b from-zinc-50/50 to-white"
      >
        <div className="container mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 text-center relative z-10">
          {/* Eyebrow Pill */}
          <div className="reveal-text inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[hsl(var(--border))] bg-white shadow-2xs text-xs font-medium text-zinc-800 mb-6">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Digital Security Deposit Refund &amp; Clearance System</span>
          </div>

          {/* Main Headline */}
          <h1 className="reveal-text font-heading text-4xl sm:text-6xl lg:text-7xl font-normal tracking-tight text-zinc-900 leading-[1.08] mb-6">
            Autonomous university clearance.
            <br />
            <span className="text-zinc-400 font-normal">Zero paper forms.</span>
          </h1>

          {/* Subheading */}
          <p className="reveal-text text-base sm:text-lg text-[hsl(var(--foreground))] max-w-2xl mx-auto mb-8 leading-relaxed font-normal">
            {TAGLINE} Designed as a parallel departmental clearance workflow for students of Shri Vishwakarma Skill University — apply once, track reviews, and receive your deposit refund.
          </p>

          {/* Dual CTAs with Strict Hierarchy */}
          <div className="reveal-text flex flex-col sm:flex-row items-center justify-center gap-3 mb-16">
            <Button
              asChild
              size="lg"
              className="bg-primary text-primary-foreground hover:bg-primary/90 font-medium h-11 px-6 gap-2 w-full sm:w-auto text-sm"
            >
              <Link to="/login">
                Apply for Clearance <ArrowRight className="w-4 h-4" />
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              className="text-sm font-medium h-11 px-6 border-[hsl(var(--border-mid))] text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))] w-full sm:w-auto"
            >
              <Link to="/login">Portal Login</Link>
            </Button>
          </div>

          {/* In-Code Product Visual (Stylized Clearance Dossier Card with 10 Parallel Departments) */}
          <div className="reveal-text mx-auto max-w-4xl text-left">
            <div className="rounded-xl border border-[hsl(var(--border))] bg-white p-4 sm:p-6 shadow-card ring-1 ring-zinc-900/5 transition-all">
              {/* Card Topbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-[hsl(var(--border))] gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-[hsl(var(--primary))] text-white flex items-center justify-center font-heading text-sm shrink-0">
                    G
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-heading text-base font-normal text-zinc-900">
                        Garvit
                      </span>
                      <span className="text-xs font-mono text-[hsl(var(--muted-foreground))]">
                        (Reg: 2024CS042)
                      </span>
                    </div>
                    <span className="text-xs text-[hsl(var(--muted-foreground))] block">
                      University Degree Programme • Academic Department
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-l-4 border-[hsl(var(--primary))] pl-2.5">
                  <Badge variant="outline" className="bg-[hsl(var(--brand-subtle))] text-[hsl(var(--primary))] border-[hsl(var(--border))] text-xs py-0.5">
                    Status Preview
                  </Badge>
                  <StatusBadge status="ACTION_NEEDED" size="sm" />
                </div>
              </div>

              {/* Progress Bar & Counter */}
              <div className="py-4 space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium text-zinc-800">Departmental Clearances Dispatched</span>
                  <span className="font-mono font-semibold text-zinc-900">8 of 10 Approved (80%)</span>
                </div>
                <div className="h-2 w-full bg-[hsl(var(--secondary))] overflow-hidden">
                  <div className="h-full bg-[hsl(var(--primary))] transition-all" style={{ width: '80%' }} />
                </div>
              </div>

              {/* Parallel Department Reviews Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2">
                {PREVIEW_DEPARTMENTS.map((dept, i) => (
                  <div
                    key={i}
                    className={`p-2.5 border text-xs flex flex-col justify-between transition-colors ${
                      dept.status === 'APPROVED'
                        ? 'bg-[hsl(var(--secondary))]/70 border-[hsl(var(--border))]'
                        : dept.status === 'REJECTED'
                        ? 'bg-rose-50/80 border-rose-200'
                        : 'bg-white border-[hsl(var(--border))]'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-zinc-900 text-[11px] leading-tight mb-1 truncate">
                        {dept.name}
                      </div>
                      <div className="text-[10px] text-[hsl(var(--muted-foreground))] line-clamp-1">
                        {dept.remarks}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between">
                      <StatusBadge status={dept.status} size="sm" />
                    </div>
                  </div>
                ))}
              </div>

              {/* Visual Action Callout */}
              <div className="mt-4 pt-3 border-t border-[hsl(var(--border))] flex flex-col sm:flex-row items-center justify-between text-xs text-[hsl(var(--muted-foreground))] gap-2">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[hsl(var(--primary))] shrink-0" />
                  <span>1 office flagged dues. Student resubmits only to Account Section.</span>
                </span>
                <span className="font-mono text-[11px] shrink-0">
                  Real-time status updates every 30s
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Infinite Department Marquee Ticker */}
      <section className="border-b border-[hsl(var(--border))] bg-[hsl(var(--secondary))] py-4 overflow-hidden">
        <div className="flex w-max animate-marquee space-x-8">
          {[...DEPARTMENTS_MARQUEE, ...DEPARTMENTS_MARQUEE].map((dept, index) => (
            <div
              key={index}
              className="flex items-center gap-3 text-xs font-medium text-[hsl(var(--foreground))] uppercase tracking-widest shrink-0"
            >
              <span>{dept}</span>
              <span className="text-[hsl(var(--primary))]">•</span>
            </div>
          ))}
        </div>
      </section>

      {/* "How It Works" Section with Flat #f5f5f5 Cards & Crimson Partial Underline */}
      <section className="py-20 md:py-24 bg-white border-b border-[hsl(var(--border))]">
        <div className="container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-14 space-y-3">
            <h2 className="font-heading text-3xl sm:text-4xl font-normal tracking-tight text-zinc-900 pb-3 relative after:absolute after:bottom-0 after:left-0 after:h-px after:w-16 after:bg-[hsl(var(--primary))]">
              How the clearance lifecycle functions
            </h2>
            <p className="text-base text-[hsl(var(--foreground))]">
              Replacing the legacy multi-week paper run with parallel departmental processing.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {WORKFLOW_STEPS.map((item, index) => {
              const Icon = item.icon
              return (
                <div
                  key={item.step}
                  className="group relative bg-[hsl(var(--secondary))] border border-[hsl(var(--border))] shadow-none rounded-none p-6 flex flex-col justify-between transition-colors hover:border-[hsl(var(--primary))]"
                >
                  <div>
                    <div className="flex items-center justify-between mb-5">
                      <span className="bg-[hsl(var(--brand-subtle))] text-[hsl(var(--primary))] font-heading text-lg px-2.5 py-0.5">
                        {item.step}
                      </span>
                      <div className="w-9 h-9 bg-white border border-[hsl(var(--border))] flex items-center justify-center text-[hsl(var(--primary))]">
                        <Icon className="w-4.5 h-4.5" />
                      </div>
                    </div>
                    <h3 className="font-heading text-xl font-normal text-zinc-900 mb-2">
                      {item.title}
                    </h3>
                    <p className="text-sm text-[hsl(var(--foreground))] leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                  {index < 3 && (
                    <div className="hidden lg:flex absolute -right-3 top-1/2 -translate-y-1/2 z-10 w-6 h-6 rounded-full bg-white border border-[hsl(var(--border))] text-[hsl(var(--primary))] items-center justify-center">
                      <ChevronRight className="w-3.5 h-3.5" />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Public QR Verification Callout with Mock Certificate */}
      <section className="py-20 md:py-24 bg-[hsl(var(--secondary))] border-b border-[hsl(var(--border))]">
        <div className="container mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
            {/* Left Column */}
            <div className="space-y-5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-[hsl(var(--border))] text-xs font-medium text-[hsl(var(--foreground))]">
                <QrCode className="w-3.5 h-3.5 text-[hsl(var(--primary))]" />
                <span>Instant Tamper-Proof Verification</span>
              </div>
              <h2 className="font-heading text-3xl sm:text-4xl font-normal tracking-tight text-zinc-900 pb-3 relative after:absolute after:bottom-0 after:left-0 after:h-px after:w-16 after:bg-[hsl(var(--primary))]">
                Digital Clearance Certificate with Unguessable QR Code
              </h2>
              <p className="text-sm sm:text-base text-[hsl(var(--foreground))] leading-relaxed">
                When the Chairperson (HoD) approves final clearance, a cryptographically unique UUID certificate code is issued. Prospective employers, partner institutions, and academic bodies can verify clearance status instantly without authentication or personal privacy leaks.
              </p>

              <div className="pt-2">
                <Link
                  to="/verify"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[hsl(var(--primary))] underline-offset-2 hover:underline"
                >
                  Try Certificate Verification <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </div>

            {/* Right Column: Flat Stylized Certificate Visual */}
            <div className="border border-[hsl(var(--border))] bg-white p-6 space-y-4 font-sans">
              <div className="flex items-center justify-between pb-3 border-b border-[hsl(var(--border))]">
                <div>
                  <span className="font-heading text-xs tracking-wider uppercase text-[hsl(var(--primary))] block">
                    {APP_NAME} Clearance Certificate
                  </span>
                  <span className="font-heading text-base font-normal text-zinc-900">
                    For students of Shri Vishwakarma Skill University
                  </span>
                </div>
                <div className="w-8 h-8 bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-200">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="col-span-2 space-y-2">
                  <div>
                    <span className="text-[10px] text-[hsl(var(--muted-foreground))] uppercase tracking-wide block">Recipient</span>
                    <span className="font-semibold text-zinc-900">Aarav Sharma (Reg: 2024CS001)</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[hsl(var(--muted-foreground))] uppercase tracking-wide block">Programme &amp; Dept</span>
                    <span className="text-[hsl(var(--foreground))]">University Degree Programme • Academic Department</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-[hsl(var(--muted-foreground))] uppercase tracking-wide block">Verification Code</span>
                    <span className="font-mono text-[11px] text-zinc-900 font-semibold bg-[hsl(var(--secondary))] px-1.5 py-0.5 border border-[hsl(var(--border))]">
                      a9d4c721-8f4b-4a7a-b9c1-4821a0f912e8
                    </span>
                  </div>
                </div>

                <div className="col-span-1 border border-dashed border-[hsl(var(--border-mid))] p-2 flex flex-col items-center justify-center text-center bg-[hsl(var(--secondary))]">
                  <QrCode className="w-10 h-10 text-zinc-800 mb-1" />
                  <span className="text-[9px] text-[hsl(var(--muted-foreground))] font-mono">Scan to Verify</span>
                </div>
              </div>

              <div className="pt-2 border-t border-[hsl(var(--border))] flex items-center justify-between text-[11px] text-[hsl(var(--muted-foreground))] font-mono">
                <span>Status: ISSUED &amp; CLEARED</span>
                <span>Security Deposit: ELIGIBLE</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Final Call to Action Band */}
      <section className="py-16 md:py-20 bg-white border-b border-[hsl(var(--border))]">
        <div className="container mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <h2 className="font-heading text-3xl sm:text-4xl font-normal tracking-tight text-zinc-900">
            Ready to initiate university clearance?
          </h2>
          <p className="text-base text-[hsl(var(--foreground))] max-w-xl mx-auto leading-relaxed">
            Students can sign in directly with their university Google account and submit in under three minutes.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button asChild size="lg" className="bg-primary text-primary-foreground hover:bg-primary/90 text-sm h-11 px-6 w-full sm:w-auto">
              <Link to="/login">
                Sign In to Apply <ArrowRight className="w-4 h-4 ml-2" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="text-sm h-11 px-6 border-[hsl(var(--border-mid))] text-[hsl(var(--foreground))] hover:text-[hsl(var(--primary))] w-full sm:w-auto">
              <Link to="/login">Staff Sign In</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Editorial Multi-Column Footer */}
      <footer className="bg-white py-12 border-t border-[hsl(var(--border))]">
        <div className="container mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-[hsl(var(--border))]">
            <div className="md:col-span-2 space-y-3">
              <span className="text-[hsl(var(--primary))] font-heading font-normal text-lg tracking-wide block">
                {APP_NAME}
              </span>
              <p className="text-sm text-[hsl(var(--muted-foreground))] max-w-sm leading-relaxed">
                {FOOTER_DISCLAIMER} Digital workflow for students of Shri Vishwakarma Skill University replacing manual paper-based clearance forms.
              </p>
            </div>

            <div className="space-y-2.5">
              <h4 className="font-heading text-sm font-normal uppercase tracking-wider text-zinc-900">
                Portal Access
              </h4>
              <ul className="space-y-1.5 text-sm">
                <li>
                  <Link to="/login" className="text-[hsl(var(--primary))] underline-offset-2 hover:underline">
                    Portal Login
                  </Link>
                </li>
                <li>
                  <Link to="/login" className="text-[hsl(var(--primary))] underline-offset-2 hover:underline">
                    Student Sign In
                  </Link>
                </li>
                <li>
                  <Link to="/verify" className="text-[hsl(var(--primary))] underline-offset-2 hover:underline">
                    Verify Certificate
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <h4 className="font-heading text-sm font-normal uppercase tracking-wider text-zinc-900">
                University Scope
              </h4>
              <ul className="space-y-1.5 text-sm text-[hsl(var(--muted-foreground))]">
                <li>Skill faculties and departments, added department by department</li>
                <li>University-wide clearance offices (library, hostel, labs, accounts and more)</li>
                <li>Security deposit refund and no-dues clearance</li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between text-sm text-[hsl(var(--muted-foreground))] gap-2">
            <span>{FOOTER_DISCLAIMER}</span>
            <Link to="/help" className="text-[hsl(var(--primary))] underline-offset-2 hover:underline">
              Help &amp; Clearance Guide
            </Link>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default LandingPage
