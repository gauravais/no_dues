export const DEFAULT_SLA_HOURS = 24

/**
 * Format an ISO timestamp in Asia/Kolkata (IST).
 */
export function formatDateTimeIST(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date)
}

/**
 * Format an ISO date (date only) in Asia/Kolkata (IST).
 */
export function formatDateIST(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

/**
 * Compute elapsed floating hours from an ISO timestamp until now.
 */
export function computeHoursSince(iso) {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return Math.max(0, (Date.now() - date.getTime()) / (1000 * 60 * 60))
}

/**
 * Return the effective pending hours from either pending_hours or pending_since.
 */
export function getPendingHours(item) {
  if (!item) return null
  if (typeof item.pending_hours === 'number' && Number.isFinite(item.pending_hours)) {
    return Math.max(0, item.pending_hours)
  }
  if (item.pending_since) {
    return computeHoursSince(item.pending_since)
  }
  return null
}

/**
 * Format floating hours as readable durations such as "2 days 3 h", "5 h", or "< 1 h".
 */
export function formatDurationHours(hours) {
  if (hours == null || !Number.isFinite(Number(hours))) return '—'
  const numeric = Math.max(0, Number(hours))
  const wholeHours = Math.floor(numeric)
  if (wholeHours < 1) return '< 1 h'
  const days = Math.floor(wholeHours / 24)
  const remHours = wholeHours % 24
  if (days === 0) return `${wholeHours} h`
  if (remHours === 0) return `${days} ${days === 1 ? 'day' : 'days'}`
  return `${days} ${days === 1 ? 'day' : 'days'} ${remHours} h`
}

/**
 * Compute SLA visual tier (neutral under 75% SLA, amber from 75% to SLA, red when overdue).
 */
export function getSlaVisualState({ pendingHours, overdue, slaHours = DEFAULT_SLA_HOURS }) {
  if (overdue) {
    return {
      tier: 'overdue',
      label: 'Overdue',
      chipClass: 'bg-red-50 text-red-700 border-red-200',
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
    }
  }
  if (pendingHours != null && Number.isFinite(Number(pendingHours)) && Number(pendingHours) >= slaHours * 0.75) {
    return {
      tier: 'warning',
      label: 'Near SLA',
      chipClass: 'bg-amber-50 text-amber-800 border-amber-200',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    }
  }
  return {
    tier: 'normal',
    label: 'On track',
    chipClass: 'bg-zinc-50 text-zinc-700 border-zinc-200',
    badgeClass: 'bg-zinc-50 text-zinc-700 border-zinc-200',
  }
}
