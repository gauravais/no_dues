import React from 'react'
import { Check, Clock, AlertTriangle, ShieldCheck, FileCheck, XCircle } from 'lucide-react'

export function StepTimeline({ status, approvals = [], hodRemarks = null }) {
  // Determine status of each step:
  // Step 1: Submission (always complete if request exists)
  // Step 2: Department Clearance
  // Step 3: Chairperson / HoD Clearance
  // Step 4: Certificate & Refund

  const isCancelled = status === 'CANCELLED'
  const hasRejectedDepts = approvals.some((a) => a.status === 'REJECTED')
  const allDeptsApproved =
    approvals.length > 0 && approvals.every((a) => a.status === 'APPROVED')

  const steps = [
    {
      id: 'submitted',
      title: 'Applied',
      subtitle: isCancelled ? 'Request Cancelled' : 'Dispatched to departments',
      icon: Check,
      state: 'complete',
    },
    {
      id: 'departments',
      title: 'Departments',
      subtitle: isCancelled
        ? 'Request Cancelled'
        : hasRejectedDepts
        ? 'Dues / Action Required'
        : allDeptsApproved
        ? 'All Departments Cleared'
        : 'Parallel Reviews Pending',
      icon: isCancelled ? XCircle : hasRejectedDepts ? AlertTriangle : allDeptsApproved ? Check : Clock,
      state: isCancelled
        ? 'pending'
        : hasRejectedDepts
        ? 'warning'
        : allDeptsApproved
        ? 'complete'
        : 'active',
    },
    {
      id: 'hod',
      title: 'HoD Review',
      subtitle: isCancelled
        ? 'Request Cancelled'
        : status === 'CLEARED' || status === 'REFUND_VERIFIED'
        ? 'Chairperson Approved'
        : status === 'ACTION_NEEDED' && !hasRejectedDepts && hodRemarks
        ? 'HoD Action Needed'
        : status === 'HOD_REVIEW'
        ? 'Awaiting HoD Decision'
        : 'Pending Department Approvals',
      icon: isCancelled
        ? XCircle
        : status === 'CLEARED' || status === 'REFUND_VERIFIED'
        ? Check
        : status === 'ACTION_NEEDED' && !hasRejectedDepts
        ? AlertTriangle
        : ShieldCheck,
      state: isCancelled
        ? 'pending'
        : status === 'CLEARED' || status === 'REFUND_VERIFIED'
        ? 'complete'
        : status === 'HOD_REVIEW'
        ? 'active'
        : status === 'ACTION_NEEDED' && !hasRejectedDepts
        ? 'warning'
        : 'pending',
    },
    {
      id: 'refund',
      title: 'Cleared & Refund',
      subtitle: isCancelled
        ? 'Request Cancelled'
        : status === 'REFUND_VERIFIED'
        ? 'Refund Verified'
        : status === 'CLEARED'
        ? 'Certificate Issued'
        : 'Pending Final Clearance',
      icon: isCancelled ? XCircle : FileCheck,
      state: isCancelled
        ? 'pending'
        : status === 'REFUND_VERIFIED'
        ? 'complete'
        : status === 'CLEARED'
        ? 'active'
        : 'pending',
    },
  ]

  return (
    <div className="w-full py-4">
      <div className="nd-clearance-steps grid grid-cols-2 md:grid-cols-4">
        {steps.map((step, idx) => {
          const Icon = step.icon

          return (
            <div key={step.id} className="nd-clearance-step" data-step-state={step.state}>
              <div className="flex items-center gap-2 mb-2.5">
                <span className="nd-step-icon">
                  <Icon className="w-4 h-4" />
                </span>
                <span className="text-xs font-semibold text-muted-foreground">
                  Step {idx + 1}
                </span>
              </div>
              <p className="text-sm font-semibold text-foreground tracking-tight">
                {step.title}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                {step.subtitle}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default StepTimeline
