import '@fontsource-variable/geist'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, CircleHelp, FileCheck2, GraduationCap, LayoutDashboard, ShieldCheck } from 'lucide-react'
import { APP_NAME } from '@/config/brand'
import './public-design.css'

export function PublicBrand({ light = false }) {
  return (
    <Link to="/" className={`nd-brand ${light ? 'nd-brand-light' : ''}`} aria-label={APP_NAME + ' home'}>
      <img src="/favicon.svg" width="44" height="44" alt="" />
      <span>{APP_NAME}<small>Clearance &amp; refunds</small></span>
    </Link>
  )
}

export function AuthLayout({ mode = 'login', children }) {
  const isSignup = mode === 'signup'
  return (
    <div className="nd-public nd-auth">
      <aside className="nd-auth-aside">
        <div className="nd-auth-orbit nd-auth-orbit-one" aria-hidden="true" />
        <div className="nd-auth-orbit nd-auth-orbit-two" aria-hidden="true" />
        <PublicBrand light />
        <div className="nd-auth-intro">
          <p className="nd-auth-university"><GraduationCap size={20} /> Your digital clearance workspace</p>
          <h1>{isSignup ? 'Your next chapter starts here.' : 'Less paperwork. More possibilities.'}</h1>
          <p>{isSignup ? 'Verify your student record and begin your digital clearance journey.' : 'One place to manage clearance, departmental reviews and your security deposit.'}</p>
          <div className="nd-auth-preview" aria-hidden="true">
            <div className="nd-auth-preview-title"><LayoutDashboard size={18} /><span>Clearance journey</span><span className="nd-auth-example">Illustration</span></div>
            {[
              ['Student record', 'Verified'],
              ['Departmental reviews', 'In progress'],
              ['Clearance certificate', 'Next step'],
            ].map(([title, status], i) => (
              <div className="nd-auth-preview-row" key={title}>
                <span className={`nd-auth-stage nd-auth-stage-${i}`}>{i === 0 ? <Check size={15} /> : i === 1 ? <LayoutDashboard size={15} /> : <FileCheck2 size={15} />}</span>
                <span>{title}</span><small>{status}</small>
              </div>
            ))}
          </div>
        </div>
        <div className="nd-auth-foot"><ShieldCheck size={17} /> Student-built clearance portal · Gaurav &amp; Hitesh Khutela</div>
      </aside>
      <main className="nd-auth-main">
        <header className="nd-auth-nav">
          <div className="nd-auth-mobile-brand"><PublicBrand /></div>
          <Link to="/" className="nd-back"><ArrowLeft size={16} /> Back to home</Link>
          <Link to="/help" className="nd-help"><CircleHelp size={17} /> Help</Link>
        </header>
        <div className="nd-auth-content">
          {children}
        </div>
        <footer className="nd-auth-bottom"><span>Student-built pilot · Not an official university system.</span><Link to="/verify">Verify a certificate <ArrowRight size={14} /></Link></footer>
      </main>
    </div>
  )
}
