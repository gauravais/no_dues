import {
  Clock,
  CheckCircle2,
  XCircle,
  Send,
  RotateCcw,
  MessageSquare,
  MessageSquareReply,
  PlusCircle,
  Award,
  Banknote,
  AlertTriangle,
  Ban,
  RefreshCw,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { formatDateTimeIST } from '@/lib/time'

function getEventPresentation(eventType) {
  const key = String(eventType || '').toUpperCase()
  if (key.includes('REJECT')) {
    return {
      Icon: XCircle,
      ringClass: 'bg-red-50 text-red-600 border-red-200',
    }
  }
  if (key.includes('CERTIFICATE')) {
    return {
      Icon: Award,
      ringClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    }
  }
  if (key.includes('APPROV') || key.includes('CLEARED')) {
    return {
      Icon: CheckCircle2,
      ringClass: 'bg-emerald-50 text-emerald-600 border-emerald-200',
    }
  }
  if (key.includes('QUERY_REPLIED') || key.includes('ANSWERED') || key.includes('REPLY')) {
    return {
      Icon: MessageSquareReply,
      ringClass: 'bg-blue-50 text-blue-600 border-blue-200',
    }
  }
  if (key.includes('QUERY')) {
    return {
      Icon: MessageSquare,
      ringClass: 'bg-amber-50 text-amber-700 border-amber-200',
    }
  }
  if (key.includes('RESUBMIT')) {
    return {
      Icon: RotateCcw,
      ringClass: 'bg-blue-50 text-blue-600 border-blue-200',
    }
  }
  if (key.includes('SUBMIT')) {
    return {
      Icon: Send,
      ringClass: 'bg-zinc-100 text-zinc-700 border-zinc-300',
    }
  }
  if (key.includes('ADD') || key.includes('OFFICE')) {
    return {
      Icon: PlusCircle,
      ringClass: 'bg-zinc-100 text-zinc-700 border-zinc-300',
    }
  }
  if (key.includes('REFUND') || key.includes('PAYMENT') || key.includes('DISBURSE')) {
    if (key.includes('FAIL') || key.includes('ISSUE')) {
      return {
        Icon: AlertTriangle,
        ringClass: 'bg-amber-50 text-amber-700 border-amber-200',
      }
    }
    return {
      Icon: Banknote,
      ringClass: 'bg-emerald-50 text-emerald-600 border-emerald-200',
    }
  }
  if (key.includes('CANCEL')) {
    return {
      Icon: Ban,
      ringClass: 'bg-red-50 text-red-600 border-red-200',
    }
  }
  return {
    Icon: Clock,
    ringClass: 'bg-zinc-100 text-zinc-600 border-zinc-200',
  }
}

export function Timeline({
  events = [],
  isLoading = false,
  isError = false,
  onRetry,
  emptyMessage = 'No timeline events recorded yet.',
}) {
  if (isLoading) {
    return (
      <div className="space-y-3 py-2">
        {[1, 2, 3].map((idx) => (
          <div key={idx} className="flex items-start gap-3">
            <div className="h-7 w-7 rounded-full bg-zinc-100 animate-pulse shrink-0" />
            <div className="flex-1 space-y-1.5 pt-0.5">
              <div className="h-3.5 w-48 bg-zinc-100 rounded animate-pulse" />
              <div className="h-3 w-32 bg-zinc-100 rounded animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (isError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50/70 px-3 py-2.5 text-xs text-red-700">
        <span>Unable to load the clearance timeline right now.</span>
        {onRetry && (
          <Button type="button" variant="outline" size="sm" className="h-7 text-xs bg-white" onClick={onRetry}>
            <RefreshCw className="mr-1.5 h-3 w-3" />
            Retry
          </Button>
        )}
      </div>
    )
  }

  if (!events || events.length === 0) {
    return (
      <p className="text-xs text-muted-foreground py-2">{emptyMessage}</p>
    )
  }

  return (
    <ol className="relative space-y-4 pl-2">
      {events.map((ev, index) => {
        const { Icon, ringClass } = getEventPresentation(ev.event_type)
        const isLast = index === events.length - 1
        const actor = ev.actor_name || 'recorded by the system'

        return (
          <li key={`${ev.timestamp || 't'}-${ev.event_type || 'e'}-${index}`} className="relative flex gap-3 pb-1">
            {!isLast && (
              <span
                className="absolute left-[13px] top-7 -bottom-4 w-px bg-zinc-200"
                aria-hidden="true"
              />
            )}
            <span
              className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${ringClass}`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 space-y-1 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-zinc-900">
                    {ev.label || ev.event_type}
                  </span>
                  {ev.office_name && (
                    <Badge
                      variant="outline"
                      className="text-[11px] font-normal bg-zinc-50 text-zinc-700 border-zinc-200"
                    >
                      {ev.office_name}
                    </Badge>
                  )}
                </div>
                <time className="text-xs text-zinc-500 whitespace-nowrap">
                  {formatDateTimeIST(ev.timestamp)}
                </time>
              </div>
              <p className="text-xs text-zinc-500">
                By <span className="text-zinc-700">{actor}</span>
              </p>
              {ev.remarks && (
                <div className="rounded-md border border-zinc-200 bg-zinc-50/70 px-2.5 py-1.5 text-xs text-zinc-700 whitespace-pre-wrap">
                  {ev.remarks}
                </div>
              )}
              {(() => {
                if (!ev.details) return null
                const detailsText =
                  typeof ev.details === 'string' ? ev.details : JSON.stringify(ev.details)
                if (ev.remarks && detailsText.trim() === String(ev.remarks).trim()) {
                  return null
                }
                return (
                  <p className="text-xs text-zinc-600 whitespace-pre-wrap">
                    {detailsText}
                  </p>
                )
              })()}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
