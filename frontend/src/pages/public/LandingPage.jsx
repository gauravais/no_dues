import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { FOOTER_DISCLAIMER } from '@/config/brand'
import { PublicBrand } from './PublicBrand'
import {
  ArrowDown, ArrowRight, ArrowUpRight, Banknote, BookOpen, Building2,
  Check, CheckCircle2, ChevronDown, Clock3, FileCheck2, GraduationCap,
  LayoutDashboard, LockKeyhole, Menu, Monitor, QrCode, ShieldCheck, UserCheck, Wallet, X,
  ClipboardList, Code2, FileText, Layers, ListChecks, MessageSquare, Users, Workflow,
} from 'lucide-react'

const departments = [
  { name: 'Central Library', icon: BookOpen, status: 'Cleared' },
  { name: 'Computer Lab', icon: Monitor, status: 'Cleared' },
  { name: 'Hostel Office', icon: Building2, status: 'Cleared' },
  { name: 'Sports Section', icon: CheckCircle2, status: 'In review' },
]

const steps = [
  { icon: UserCheck, title: 'Sign in & apply', text: 'Use your university account. Submit your clearance application and bank details for the deposit refund.' },
  { icon: LayoutDashboard, title: 'Track every office', text: 'Requests reach the applicable departments in parallel. View approvals, remarks and actions in one place.' },
  { icon: FileCheck2, title: 'Receive your certificate', text: 'After departmental clearance, the Chairperson reviews your application and issues the digital certificate.' },
  { icon: Wallet, title: 'Follow your refund', text: 'The Accounts and Registrar teams reconcile eligible deductions and record your refund payment reference.' },
]

const challenges = [
  { icon: FileText, before: 'Collecting signatures on paper', after: 'Submit a single digital clearance request to the applicable offices.' },
  { icon: Clock3, before: 'Visiting office after office', after: 'Departments review the request in parallel, with progress visible in one place.' },
  { icon: MessageSquare, before: 'Unclear pending dues and follow-ups', after: 'Read individual office remarks and resubmit only where action is required.' },
  { icon: Wallet, before: 'Uncertainty about deposit refunds', after: 'Follow deductions, reconciliation and the recorded bank payment reference.' },
]

const teamPhotos = import.meta.glob('../../assets/team/*.{jpg,jpeg,png,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
})

const developers = [
  {
    name: 'Gaurav',
    initials: 'G',
    filename: 'gaurav',
    role: 'Project Developer',
    bio: 'Co-developer of Student No Dues, working toward a more organized and transparent clearance experience for students and campus offices.',
  },
  {
    name: 'Hitesh Khutela',
    initials: 'HK',
    filename: 'hitesh-khutela',
    role: 'Full-stack Developer',
    bio: 'Computer Science student with an interest in full-stack development and AI. Co-developer of Student No Dues, building practical, user-focused digital solutions.',
  },
]

const faqs = [
  ['Who can use the portal?', 'Students whose records are available in the student roster, and authorized university staff.'],
  ['How do I sign in?', 'Use your institutional Google account when Google sign-in is available. Authorized staff may also use their assigned email and password. Registration options depend on the portal configuration.'],
  ['What if an office flags a pending due?', 'Check the office remarks in your dashboard, complete the requested action and resubmit to the relevant office. Other completed approvals remain visible.'],
  ['Do I have to apply separately to every department?', 'No. The portal dispatches your application to applicable service offices and your academic department in parallel. Clear any flagged dues and resubmit only to the office that needs action.'],
  ['How do staff review applications?', 'Authorized officers review their office queues. Chairpersons can monitor pending reviews, follow up with offices and complete final clearance when requirements are satisfied.'],
  ['Can someone verify my certificate?', 'Yes. The verification page accepts a certificate code. The QR code on an issued certificate links to the verification process.'],
  ['Is Student No Dues an official university website?', 'Student No Dues is a student-built pilot designed to simplify campus clearance. It is not an official university system.'],
  ['When will my security deposit be refunded?', 'Refund eligibility and payment depend on clearance and the Accounts and Registrar reconciliation process. Follow the recorded status in your dashboard.'],
]

function Reveal({ children, className = '' }) {
  const ref = useRef(null)
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return
    const node = ref.current
    if (!node) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        node.classList.add('nd-revealed')
        observer.disconnect()
      }
    }, { threshold: 0.12 })
    node.classList.add('nd-reveal-ready')
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return <div ref={ref} className={`nd-reveal ${className}`}>{children}</div>
}

function ClearancePreview() {
  return (
    <div className="nd-product-stage">
      <div className="nd-stage-grid" aria-hidden="true" />
      <div className="nd-stage-ring" aria-hidden="true" />
      <div className="nd-product-card">
        <div className="nd-preview-top"><span><span className="nd-preview-logo"><ShieldCheck size={18} /></span> Student workspace</span><span className="nd-preview-tag">Illustrative preview</span></div>
        <div className="nd-preview-main">
          <div className="nd-preview-heading"><div><small>YOUR CLEARANCE</small><h2>Almost there.</h2><p>Track every step of your request.</p></div><div className="nd-progress-ring"><strong>80<small>%</small></strong></div></div>
          <div className="nd-progress-caption"><span>Department approvals</span><strong>8 of 10 cleared</strong></div>
          <div className="nd-progress-track"><span /></div>
          <div className="nd-preview-departments">
            {departments.map(({ name, icon: Icon, status }) => <div className="nd-dept" key={name}><span className="nd-dept-icon"><Icon size={17} /></span><strong>{name}</strong><span className={`nd-status ${status === 'Cleared' ? 'nd-cleared' : 'nd-pending'}`}>{status === 'Cleared' ? <Check size={13} /> : <Clock3 size={13} />}{status}</span></div>)}
          </div>
          <div className="nd-preview-footer"><span><LockKeyhole size={14} /> Student-specific status</span><span>4 of 10 offices shown</span></div>
        </div>
      </div>
      <div className="nd-floating-card"><span className="nd-floating-icon"><FileCheck2 size={23} /></span><span><strong>Digital certificate</strong><small>Available after final approval</small></span><ArrowUpRight size={16} /></div>
    </div>
  )
}

function Header() {
  const [menuOpen, setMenuOpen] = useState(false)
  return <header className="nd-header">
    <div className="nd-wrap nd-nav"><PublicBrand />
      <nav aria-label="Main navigation" className={`nd-navlinks ${menuOpen ? 'nd-menu-open' : ''}`}>
        <a href="#home" onClick={() => setMenuOpen(false)}>Home</a>
        <a href="#about" onClick={() => setMenuOpen(false)}>About</a>
        <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
        <a href="#process" onClick={() => setMenuOpen(false)}>How it works</a>
        <a href="#team" onClick={() => setMenuOpen(false)}>Developers</a>
        <a href="#faq" onClick={() => setMenuOpen(false)}>FAQ</a>
        <Link to="/verify">Verify certificate</Link>
        <Link to="/login" className="nd-btn nd-btn-red nd-mobile-login">Sign in <ArrowRight size={16} /></Link>
      </nav>
      <Link to="/login" className="nd-btn nd-btn-red nd-desktop-login">Sign in <ArrowRight size={16} /></Link>
      <button type="button" className="nd-menu-toggle" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button>
    </div>
  </header>
}

export default function LandingPage() {
  useDocumentTitle('Clearance Portal')
  return (
    <div className="nd-public nd-landing">
      <Header />
      <main>
        <section className="nd-hero" id="home">
          <div className="nd-wrap nd-hero-grid">
            <div className="nd-hero-copy">
              <div className="nd-eyebrow"><GraduationCap size={17} /> A student-built digital clearance portal</div>
              <h1>Beyond campus.<br /> <span>Beyond paperwork.</span></h1>
              <p>From your first clearance request to your final deposit refund, manage your entire no-dues journey in one place.</p>
              <div className="nd-hero-actions"><Link to="/login" className="nd-btn nd-btn-red">Start your clearance <ArrowRight size={19} /></Link><a href="#process" className="nd-btn nd-btn-outline">See how it works <ArrowDown size={17} /></a></div>
              <div className="nd-hero-note"><ShieldCheck size={19} /> Built for students, designed around campus clearance</div>
            </div>
            <ClearancePreview />
          </div>
        </section>
        <div className="nd-trust"><div className="nd-wrap nd-trust-grid">
          <div><LayoutDashboard /><span><strong>One application</strong><small>All applicable departments</small></span></div>
          <div><Clock3 /><span><strong>Clear status tracking</strong><small>Approvals and remarks</small></span></div>
          <div><FileCheck2 /><span><strong>Digital certificate</strong><small>QR-based verification</small></span></div>
          <div><Banknote /><span><strong>Refund tracking</strong><small>Payment reference included</small></span></div>
        </div></div>
        <section className="nd-section nd-wrap nd-about" id="about">
          <Reveal className="nd-about-intro">
            <div className="nd-about-copy">
              <span className="nd-kicker">About the project</span>
              <h2>Campus clearance,<br /><span>reimagined.</span></h2>
              <p className="nd-about-lead">Every graduating student deserves a smooth transition to their next chapter — not a maze of paperwork.</p>
              <p>Student No Dues is a student-built web platform designed to digitize the no-dues and security deposit refund workflow. It connects students, service offices, academic departments and Accounts in one coordinated system.</p>
              <a href="#problem" className="nd-link">See the problem we solved <ArrowDown size={17} /></a>
            </div>
            <div className="nd-about-map">
              <div className="nd-about-map-header"><span className="nd-about-map-icon"><Workflow size={23} /></span><div><h3>A connected clearance system</h3><p>One workflow across campus.</p></div></div>
              <div className="nd-about-roles">
                {[[GraduationCap, 'Students', 'Apply and track clearance'], [Building2, 'Department officers', 'Review applicable dues'], [Users, 'Chairpersons', 'Monitor and finalize reviews'], [Banknote, 'Registrar & Accounts', 'Reconcile deposit refunds']].map(([Icon, title, detail]) => <div className="nd-about-role" key={title}><span><Icon size={19} /></span><div><strong>{title}</strong><small>{detail}</small></div></div>)}
              </div>
            </div>
          </Reveal>
        </section>
        <section className="nd-section nd-problem" id="problem">
          <div className="nd-wrap">
            <Reveal className="nd-section-heading nd-problem-heading"><span className="nd-kicker">What we solved</span><h2>From fragmented paperwork<br />to one digital journey.</h2><p>The traditional clearance process requires students to coordinate with multiple offices. We designed an alternative that brings each step together and makes the review process easier to follow.</p></Reveal>
            <Reveal className="nd-compare">
              <div className="nd-compare-head"><div><span className="nd-compare-label nd-compare-label-before"><ClipboardList size={17} /> Before</span><h3>Manual clearance</h3></div><span aria-hidden="true" /><div><span className="nd-compare-label nd-compare-label-after"><ShieldCheck size={17} /> With Student No Dues</span><h3>Digital clearance</h3></div></div>
              {challenges.map(({ icon: Icon, before, after }) => <div key={before} className="nd-compare-row"><div className="nd-compare-before"><span className="nd-compare-icon"><Icon size={21} /></span><strong>{before}</strong></div><div className="nd-compare-arrow" aria-hidden="true"><ArrowRight size={21} /></div><div className="nd-compare-after"><span className="nd-compare-check"><Check size={18} /></span><p>{after}</p></div></div>)}
            </Reveal>
            <Reveal className="nd-impact-note"><span className="nd-impact-mark"><CheckCircle2 size={23} /></span><div><strong>The goal: less administrative friction, more clarity.</strong><p>Students can see updates in one place, while offices maintain a shared record of the clearance process.</p></div><a href="#features" className="nd-link">Explore the solution <ArrowRight size={17} /></a></Reveal>
          </div>
        </section>
        <section className="nd-section nd-wrap" id="features">
          <Reveal className="nd-section-heading"><span className="nd-kicker">A smarter way to clear dues</span><h2>Everything you need.<br /><span>Nothing you don't.</span></h2><p>Designed around the real clearance process, helping students and university offices stay on the same page.</p></Reveal>
          <div className="nd-bento">
            <Reveal className="nd-feature nd-feature-wide">
              <div className="nd-feature-copy"><span className="nd-feature-icon"><LayoutDashboard size={24} /></span><h3>One request. Parallel reviews.</h3><p>Submit once and follow reviews from the library, hostel, sports, labs and other applicable offices in a single dashboard.</p></div>
              <div className="nd-parallel-visual" aria-hidden="true"><div className="nd-parallel-origin"><FileCheck2 size={21} /> Clearance request</div><div className="nd-connector" /><div className="nd-parallel-branches">{[['Library', BookOpen], ['Labs', Monitor], ['Hostel', Building2]].map(([name, Icon]) => <div key={name}><Icon size={19} /><span>{name}</span><CheckCircle2 size={15} /></div>)}</div></div>
            </Reveal>
            <Reveal className="nd-feature nd-feature-red"><div className="nd-feature-copy"><span className="nd-feature-icon"><Clock3 size={24} /></span><h3>Know where you stand.</h3><p>See department approvals, pending reviews and actions that need your attention.</p></div><div className="nd-status-example" aria-label="Example statuses"><span><Check size={15} /> Cleared</span><span><Clock3 size={15} /> In review</span><span><FileCheck2 size={15} /> Action required</span></div></Reveal>
            <Reveal className="nd-feature"><span className="nd-feature-icon"><ShieldCheck size={24} /></span><h3>Access for your role</h3><p>University account sign-in and dedicated dashboards for students, officers, chairpersons and administrators.</p></Reveal>
            <Reveal className="nd-feature"><span className="nd-feature-icon"><Wallet size={24} /></span><h3>Know your refund status</h3><p>Follow eligible deposit refunds, deductions and recorded payment references, without losing track of your clearance.</p></Reveal>
            <Reveal className="nd-feature"><span className="nd-feature-icon"><ListChecks size={24} /></span><h3>Review efficiently</h3><p>Authorized officers can filter applications by course and approve reviewed requests in batches, with a clear record of skipped items.</p></Reveal>
            <Reveal className="nd-feature"><span className="nd-feature-icon"><MessageSquare size={24} /></span><h3>Follow up on pending reviews</h3><p>Chairpersons can monitor office response times, raise follow-up queries and review the chronological activity history.</p></Reveal>
          </div>
        </section>
        <section className="nd-process nd-section" id="process">
          <div className="nd-wrap"><Reveal className="nd-section-heading"><span className="nd-kicker">How it works</span><h2>Four steps to your next chapter.</h2><p>From sign-in to your final clearance and refund.</p></Reveal>
          <div className="nd-steps">{steps.map(({ icon: Icon, title, text }, i) => <Reveal className="nd-step" key={title}><div className="nd-step-top"><span className="nd-step-icon"><Icon size={25} /></span><span>0{i + 1}</span></div><h3>{title}</h3><p>{text}</p></Reveal>)}</div></div>
        </section>
        <section className="nd-section nd-wrap" id="certificate">
          <Reveal className="nd-verify">
            <div className="nd-verify-copy"><div className="nd-kicker nd-kicker-light"><QrCode size={18} /> Certificate verification</div><h2>Proof of clearance.<br />Just a scan away.</h2><p>Issued certificates include a unique verification code and QR link, so employers and institutions can confirm the clearance record without signing in.</p><Link to="/verify" className="nd-btn nd-btn-white">Verify a certificate <ArrowUpRight size={19} /></Link></div>
            <div className="nd-certificate-stage"><div className="nd-certificate"><div className="nd-certificate-top"><img src="/favicon.svg" alt="" width="38" height="38" /><small>ILLUSTRATIVE CERTIFICATE</small></div><div className="nd-cert-title">Clearance Certificate</div><p>Student No Dues<br />Digital clearance record</p><div className="nd-cert-line" /><div className="nd-certificate-details"><div><small>STUDENT RECORD</small><strong>Sample student</strong><small>STATUS</small><span><CheckCircle2 size={16} /> Clearance issued</span></div><div className="nd-qr"><QrCode size={60} /><small>QR illustration</small></div></div><div className="nd-cert-bottom"><ShieldCheck size={16} /> Verify an actual issued certificate on the portal.</div></div></div>
          </Reveal>
        </section>
        <section className="nd-section nd-team-section" id="team">
          <div className="nd-wrap">
            <Reveal className="nd-team-heading"><div><span className="nd-kicker"><Code2 size={17} /> Behind the platform</span><h2>Meet the developers.</h2><p>A project created by students, for students — built around a problem we wanted to solve on our own campus.</p></div></Reveal>
            <div className="nd-developer-grid">
              {developers.map(({ name, initials, filename, role, bio }) => {
                const photo = Object.entries(teamPhotos).find(([path]) => path.split('/').pop()?.split('.').shift() === filename)?.[1]
                return <Reveal key={filename} className="nd-developer-card">
                  <div className={`nd-developer-photo nd-developer-photo-${filename}`}>
                    {photo ? <img src={photo} alt={name} loading="lazy" width="480" height="600" /> : <span className="nd-developer-initials" aria-hidden="true">{initials}</span>}
                  </div>
                  <div className="nd-developer-info">
                    <span className="nd-developer-role"><Code2 size={15} /> {role}</span>
                    <h3>{name}</h3>
                    <p className="nd-developer-university">Shri Vishwakarma Skill University</p>
                    <div className="nd-developer-line" />
                  </div>
                  <p className="nd-developer-bio">{bio}</p>
                </Reveal>
              })}
            </div>
            <Reveal className="nd-team-message"><span className="nd-team-message-mark"><Layers size={22} /></span><div><strong>Built with a shared purpose.</strong><p>To make a necessary campus process simpler, more accessible and more transparent.</p></div></Reveal>
          </div>
        </section>
        <section className="nd-section nd-wrap nd-faq" id="faq"><Reveal className="nd-section-heading"><span className="nd-kicker">Student help</span><h2>Frequently asked questions.</h2><p>Find answers before you get started.</p><Link to="/help" className="nd-link">View the clearance guide <ArrowUpRight size={17} /></Link></Reveal><div className="nd-faq-list">{faqs.map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={19} /></summary><p>{answer}</p></details>)}</div></section>
        <section className="nd-wrap nd-cta-wrap"><Reveal className="nd-cta"><div><span className="nd-kicker nd-kicker-light">Your clearance starts here</span><h2>Ready to move forward?</h2><p>Sign in, submit your request and keep track of every step.</p></div><Link to="/login" className="nd-btn nd-btn-white">Access the portal <ArrowRight size={19} /></Link></Reveal></section>
      </main>
      <footer className="nd-footer"><div className="nd-wrap"><div className="nd-footer-grid"><div><PublicBrand /><p>{FOOTER_DISCLAIMER}</p><p className="nd-disclaimer">Student-built pilot. Not an official university system.</p></div><div><h3>Explore</h3><a href="#home">Home</a><a href="#about">About the project</a><a href="#problem">What we solved</a><a href="#features">Features</a><a href="#process">How it works</a><a href="#team">Developers</a><a href="#faq">FAQ</a></div><div><h3>Portal</h3><Link to="/login">Sign in</Link><Link to="/verify">Verify certificate</Link><Link to="/help">Help &amp; clearance guide</Link></div></div><div className="nd-footer-bottom"><span>Student No Dues · Built by Gaurav &amp; Hitesh Khutela</span><span>Digital clearance &amp; refunds</span></div></div></footer>
    </div>
  )
}
