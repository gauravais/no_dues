import { Link } from 'react-router-dom'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { AppShell } from '@/components/AppShell'
import { APP_NAME, TAGLINE } from '@/config/brand'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  HelpCircle,
  ShieldAlert,
  GraduationCap,
  FileCheck2,
  CreditCard,
  Mail,
  ShieldCheck,
  CheckCircle2,
  Building2,
  Landmark,
} from 'lucide-react'

export function HelpPage() {
  useDocumentTitle('Help & Clearance Guide')
  const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL

  const clearanceSteps = [
    {
      step: '01',
      title: 'University Google Sign-In',
      description:
        'You sign in with your university Google account (@svsu.ac.in). Your student eligibility is automatically verified against the official university roster.',
    },
    {
      step: '02',
      title: 'Submit Application & Declarations',
      description:
        'Declare hostel status, select your attended laboratory and workshop subjects (or choose from unlisted labs), optionally declare additional facilities utilized with notes, provide bank refund details, and submit your application.',
    },
    {
      step: '03',
      title: 'Parallel Departmental Review',
      description:
        'Your request is concurrently routed to all designated offices (Academic Department, Central Library, Hostel Office, Sports Section, and Assigned Laboratories). Each officer reviews records independently.',
    },
    {
      step: '04',
      title: 'Chairperson (HoD) Clearance',
      description:
        'Once every department has cleared your account, your application advances to your academic department Chairperson (HoD) for final administrative review and endorsement.',
    },
    {
      step: '05',
      title: 'Certificate Issuance & Deposit Refund',
      description:
        'Instantly download your official digital No-Dues Certificate with a cryptographically verifiable QR code. The Accounts & Finance branch verifies your deposit records for refund credit.',
    },
  ]

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto py-6 space-y-8">
        {/* Header */}
        <div className="space-y-2 border-b border-zinc-200 pb-6">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-800 text-xs font-semibold mb-1">
            <HelpCircle className="w-3.5 h-3.5" />
            Clearance Guide & Support
          </div>
          <h1 className="font-heading text-2xl sm:text-3xl font-normal tracking-tight text-foreground">
            {APP_NAME} Guide
          </h1>
          <div className="mt-2 h-px w-16 bg-[hsl(var(--primary))]" />
          <p className="text-sm text-zinc-600 leading-relaxed max-w-2xl">
            Everything you need to know about the digital clearance procedure for students of Shri Vishwakarma Skill University.
          </p>
        </div>

        {/* Security Warning Notice */}
        <Alert className="bg-amber-50 border-amber-200 text-amber-900 shadow-2xs">
          <ShieldAlert className="h-4 w-4 text-amber-800" />
          <AlertTitle className="text-xs font-semibold uppercase tracking-wider">
            Important Security Notice
          </AlertTitle>
          <AlertDescription className="text-xs text-amber-950 mt-1 leading-relaxed font-medium">
            You sign in with your university Google account. University officers and administrators will never ask for your account credentials or verification codes.
          </AlertDescription>
        </Alert>

        {/* What System Does */}
        <Card className="border-border bg-white shadow-card">
          <CardHeader className="p-6 pb-4 border-b border-zinc-100">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-zinc-100 flex items-center justify-center text-zinc-900 shrink-0">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-zinc-900">
                  What is {APP_NAME}?
                </CardTitle>
                <CardDescription className="text-xs mt-0.5 text-zinc-500">
                  {TAGLINE}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-6 space-y-3 text-xs sm:text-sm text-zinc-700 leading-relaxed">
            <p>
              <strong>{APP_NAME}</strong> eliminates physical clearance forms and multi-office walking queues by digitizing the student exit and graduation clearance workflow for students of Shri Vishwakarma Skill University.
            </p>
            <p>
              Through this portal, all clearance requirements are routed in parallel to departmental officers across academic faculties, specialized laboratories, workshops, the central library, hostel management, sports facilities, and the accounts department.
            </p>
          </CardContent>
        </Card>

        {/* 5-Step Clearance Workflow */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-heading text-lg font-normal text-foreground">
                Clearance Steps for Students
              </h2>
              <div className="mt-2 h-px w-16 bg-[hsl(var(--primary))]" />
            </div>
            <span className="text-xs text-zinc-500 font-medium">5-Stage Sequential Process</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {clearanceSteps.map((item) => (
              <Card
                key={item.step}
                className="border-border bg-white shadow-card transition-shadow hover:shadow-md"
              >
                <CardContent className="p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 border border-zinc-200">
                      STEP {item.step}
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-zinc-400" />
                  </div>
                  <h3 className="font-semibold text-sm text-zinc-900 pt-1">
                    {item.title}
                  </h3>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    {item.description}
                  </p>
                </CardContent>
              </Card>
            ))}

            {/* Quick action card */}
            <Card className="border-dashed border-zinc-300 bg-zinc-50/50 flex flex-col justify-center items-center p-6 text-center">
              <FileCheck2 className="w-8 h-8 text-zinc-400 mb-2" />
              <h3 className="font-semibold text-sm text-zinc-900">
                Ready to begin clearance?
              </h3>
              <p className="text-xs text-zinc-500 mt-1 mb-4 max-w-xs">
                Sign in with your university Google account to initiate clearance.
              </p>
              <div className="flex items-center justify-center gap-3">
                <Link
                  to="/login"
                  className="inline-flex items-center justify-center text-xs font-semibold h-8 px-4 rounded-sm bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] hover:bg-[hsl(var(--primary))]/90 transition-colors"
                >
                  Student Sign In
                </Link>
              </div>
            </Card>
          </div>
        </div>

        {/* Security Deposit & Public Verification Info */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
          <Card className="border-border bg-white shadow-card">
            <CardHeader className="p-6 pb-3">
              <div className="flex items-center gap-2.5">
                <CreditCard className="w-4 h-4 text-zinc-700" />
                <CardTitle className="text-sm font-bold text-zinc-900">
                  Security Deposit Refund Policy
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="p-6 pt-0 text-xs text-zinc-600 leading-relaxed space-y-2">
              <p>
                Refundable institutional security deposits are processed directly to the bank account registered during your clearance application.
              </p>
              <p>
                Once all offices approve clearance, the Registrar / Accounts Branch verifies the final deposit ledger, applies any university approved deductions, and records the electronic transfer reference.
              </p>
            </CardContent>
          </Card>

          <Card className="border-border bg-white shadow-card">
            <CardHeader className="p-6 pb-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-4 h-4 text-zinc-700" />
                <CardTitle className="text-sm font-bold text-zinc-900">
                  Certificate Authenticity Verification
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="p-6 pt-0 text-xs text-zinc-600 leading-relaxed space-y-2">
              <p>
                Every clearance certificate generated in {APP_NAME} features a secure 32-character cryptographic verification code and QR code.
              </p>
              <p>
                External employers, academic institutions, and administrative branches can verify genuine certificates at any time via the{' '}
                <Link to="/verify" className="font-semibold text-[hsl(var(--primary))] underline-offset-2 hover:underline">
                  Public Certificate Verification Portal
                </Link>.
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Department Staff & Multi-Office Guidance */}
        <Card className="border-border bg-white shadow-card">
          <CardHeader className="p-6 pb-3">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 text-zinc-700" />
              <CardTitle className="text-sm font-bold text-zinc-900">
                Staff & Multi-Office Clearance Guidance
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-6 pt-0 text-xs text-zinc-600 leading-relaxed space-y-2">
            <p>
              University officers and Chairpersons (HoDs) may be designated to represent multiple offices simultaneously (for example, managing several laboratories, service branches, or academic departments).
            </p>
            <ul className="list-disc list-inside space-y-1 text-zinc-600 pl-1">
              <li>
                <strong>Office Selector:</strong> Officers with multiple office assignments can switch between individual office queues or review all offices concurrently using the office selector in the department queue.
              </li>
              <li>
                <strong>Dossier Reviews:</strong> When multiple assigned offices are attached to a student clearance application, the dossier provides dedicated decision sections for each office, allowing independent approvals or rejections with specific remarks.
              </li>
              <li>
                <strong>Academic Scope:</strong> Access to the student roster and laboratory catalog is granted whenever an officer belongs to at least one academic department, with scope selectors available to narrow records by academic department. Security deposits are entered by Accounts.
              </li>
              <li>
                <strong>SLA Monitor &amp; Follow-up Questions:</strong> Heads of Department can inspect pending durations across every office in the <em>SLA Monitor</em>, expand any student row for a full chronological timeline, and ask an office why an approval is overdue. Officers see open HoD questions in a banner on their queue and can reply directly (or decide the request to close the question automatically).
              </li>
              <li>
                <strong>Bulk Approval:</strong> Both Officers (on Pending Dues) and Heads of Department can filter by course, select multiple reviewed applications (up to 200 per batch), and approve them together with an optional common remark. Rejections must still be handled one student at a time so each student receives specific remarks.
              </li>
            </ul>
          </CardContent>
        </Card>

        {/* Security Deposit Refund Guidance */}
        <Card className="border-border bg-white shadow-card">
          <CardHeader className="p-6 pb-3">
            <div className="flex items-center gap-2.5">
              <Landmark className="w-4 h-4 text-zinc-700" />
              <CardTitle className="text-sm font-bold text-zinc-900">
                Security Deposit Refund & Payout Guide
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent className="p-6 pt-0 text-xs text-zinc-600 leading-relaxed space-y-4">
            <div>
              <h3 className="font-semibold text-zinc-900 mb-1.5 text-xs">For Graduating & Exiting Students</h3>
              <ul className="list-disc list-inside space-y-1 text-zinc-600 pl-1">
                <li>
                  <strong>Bank Account:</strong> Ensure your registered bank account details (account number, IFSC code, and account holder name) match your bank passbook before clearance finishes. Bank details cannot be modified after refund has been processed.
                </li>
                <li>
                  <strong>Accounts Verification:</strong> After all departments grant clearance, the Accounts Branch audits your security deposit against university ledgers. Verified amounts and any deductions will appear on your dashboard.
                </li>
                <li>
                  <strong>Disbursement & Receipt:</strong> When payment is processed, the bank transaction reference and payment date appear on your refund card. Confirm receipt once received, or report any discrepancy directly to the Accounts Branch.
                </li>
              </ul>
            </div>

            <div className="pt-3 border-t border-zinc-100">
              <h3 className="font-semibold text-zinc-900 mb-1.5 text-xs">For Accounts & Finance Officers</h3>
              <ul className="list-disc list-inside space-y-1 text-zinc-600 pl-1">
                <li>
                  <strong>Verification Queue:</strong> Review requests awaiting deposit reconciliation under "To verify". Enter the deposit from the ledger or receipt, then deductions, and record audit remarks.
                </li>
                <li>
                  <strong>Bank Disbursement:</strong> View student beneficiary details using the audited reveal tool prior to payment, initiate bank disbursement, and record the payment reference and payment mode under "To pay".
                </li>
                <li>
                  <strong>Discrepancy Handling & Export:</strong> Export masked CSV records for auditing, retry disbursements if a transfer fails, and investigate student-reported disbursement problems.
                </li>
              </ul>
            </div>
          </CardContent>
        </Card>

        {/* Technical Support / Contact Info */}
        {supportEmail && (
          <div className="p-5 rounded-xl border border-zinc-200 bg-zinc-50 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-white border border-zinc-200 flex items-center justify-center text-zinc-700 shrink-0">
                <Mail className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-semibold text-zinc-900 block">
                  Need Help or Assistance?
                </span>
                <span className="text-xs text-zinc-600">
                  For clearance inquiries or technical support, contact the administrative helpdesk at{' '}
                  <a
                    href={`mailto:${supportEmail}`}
                    className="font-medium text-[hsl(var(--primary))] underline-offset-2 hover:underline"
                  >
                    {supportEmail}
                  </a>
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  )
}

export default HelpPage
