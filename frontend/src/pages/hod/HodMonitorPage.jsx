import { useState, useEffect, useMemo, Fragment } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Clock,
  AlertTriangle,
  MessageSquare,
  MessageSquareReply,
  ChevronDown,
  ChevronRight,
  Search,
  UserX,
  RefreshCw,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  XCircle,
} from 'lucide-react'
import { hodApi } from '@/api/hod'
import { AppShell } from '@/components/AppShell'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Timeline } from '@/components/Timeline'
import {
  DEFAULT_SLA_HOURS,
  formatDateTimeIST,
  formatDurationHours,
  getPendingHours,
  getSlaVisualState,
} from '@/lib/time'

const DEFAULT_ASK_MESSAGE = 'Why is this clearance still pending?'

function ExpandedRowTimeline({ requestId }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['hod-request-timeline', requestId],
    queryFn: () => hodApi.getRequestTimeline(requestId),
    enabled: Boolean(requestId),
  })

  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-2.5">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-zinc-500" />
          <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-600">
            Clearance Timeline
          </h4>
        </div>
        <Link
          to={`/hod/requests/${requestId}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-700 hover:text-zinc-900 underline underline-offset-2"
        >
          Inspect full dossier
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
      <Timeline
        events={data?.events || []}
        isLoading={isLoading}
        isError={isError}
        onRetry={refetch}
      />
    </div>
  )
}

function getQueryStatusBadge(status) {
  switch (status) {
    case 'OPEN':
      return (
        <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 gap-1">
          <MessageSquare className="h-3 w-3" />
          Open
        </Badge>
      )
    case 'ANSWERED':
      return (
        <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 gap-1">
          <MessageSquareReply className="h-3 w-3" />
          Answered
        </Badge>
      )
    default:
      return (
        <Badge variant="outline" className="bg-zinc-100 text-zinc-700 border-zinc-200 gap-1">
          <CheckCircle2 className="h-3 w-3" />
          Closed
        </Badge>
      )
  }
}

export default function HodMonitorPage() {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState('monitor')

  // Monitor filters
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [programmeFilter, setProgrammeFilter] = useState('ALL')
  const [officeFilter, setOfficeFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const [expandedRequestId, setExpandedRequestId] = useState(null)

  // My questions filters
  const [queryStatusFilter, setQueryStatusFilter] = useState('ALL')
  const [queriesPage, setQueriesPage] = useState(1)

  // Ask-why modal state
  const [askTarget, setAskTarget] = useState(null)
  const [askMessage, setAskMessage] = useState(DEFAULT_ASK_MESSAGE)
  const [askError, setAskError] = useState('')

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput)
      setPage(1)
    }, 300)
    return () => clearTimeout(t)
  }, [searchInput])

  const monitorQuery = useQuery({
    queryKey: [
      'hod-monitor',
      {
        search: debouncedSearch,
        programmeFilter,
        officeFilter,
        statusFilter,
        overdueOnly,
        page,
        pageSize,
      },
    ],
    queryFn: () =>
      hodApi.getMonitor({
        search: debouncedSearch,
        programmeId: programmeFilter,
        officeId: officeFilter,
        statuses: statusFilter,
        overdueOnly,
        page,
        pageSize,
      }),
    placeholderData: (prev) => prev,
  })

  const queriesListQuery = useQuery({
    queryKey: ['hod-queries', { status: queryStatusFilter, page: queriesPage }],
    queryFn: () =>
      hodApi.getQueries({
        status: queryStatusFilter,
        page: queriesPage,
        pageSize: 50,
      }),
    enabled: activeTab === 'queries',
    placeholderData: (prev) => prev,
  })

  const createQueryMutation = useMutation({
    mutationFn: ({ approvalId, message }) => hodApi.createQuery(approvalId, { message }),
    onSuccess: () => {
      toast.success('Question sent to the office officers.')
      setAskTarget(null)
      setAskMessage(DEFAULT_ASK_MESSAGE)
      setAskError('')
      queryClient.invalidateQueries({ queryKey: ['hod-monitor'] })
      queryClient.invalidateQueries({ queryKey: ['hod-queries'] })
      queryClient.invalidateQueries({ queryKey: ['hod-request-timeline'] })
    },
    onError: (err) => {
      const status = err.response?.status
      const detail = err.response?.data?.detail || 'Could not send question.'
      setAskError(detail)
      if (status === 409 || status === 429) {
        toast.error(detail)
      } else {
        toast.error(detail)
      }
    },
  })

  const monitorData = monitorQuery.data || {}
  const summary = monitorData.summary || {}
  const officeStats = useMemo(() => monitorQuery.data?.office_stats || [], [monitorQuery.data?.office_stats])
  const items = monitorData.items || []
  const programmeOptions = monitorData.programme_options || []
  const total = monitorData.total || 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  const hasActiveFilters = Boolean(
    debouncedSearch ||
      programmeFilter !== 'ALL' ||
      officeFilter !== 'ALL' ||
      statusFilter !== 'ALL' ||
      overdueOnly
  )

  const clearAllFilters = () => {
    setSearchInput('')
    setDebouncedSearch('')
    setProgrammeFilter('ALL')
    setOfficeFilter('ALL')
    setStatusFilter('ALL')
    setOverdueOnly(false)
    setPage(1)
  }

  const handleOpenAskDialog = (reqItem, approvalItem) => {
    setAskTarget({
      approvalId: approvalItem.approval_id,
      officeName: approvalItem.office_name,
      studentName: reqItem.student_name,
      registrationNumber: reqItem.registration_number,
      pendingHours: getPendingHours(approvalItem),
      overdue: approvalItem.overdue,
      officerNames: approvalItem.officer_names || [],
      noActiveOfficer: approvalItem.no_active_officer,
    })
    setAskMessage(DEFAULT_ASK_MESSAGE)
    setAskError('')
  }

  const handleSubmitAsk = (e) => {
    e.preventDefault()
    if (!askTarget) return
    const trimmed = askMessage.trim()
    if (trimmed.length < 5) {
      setAskError('Please enter at least 5 characters.')
      return
    }
    if (trimmed.length > 500) {
      setAskError('Question cannot exceed 500 characters.')
      return
    }
    setAskError('')
    createQueryMutation.mutate({
      approvalId: askTarget.approvalId,
      message: trimmed,
    })
  }

  const selectedOfficeName = useMemo(() => {
    if (officeFilter === 'ALL') return null
    return officeStats.find((o) => String(o.office_id) === String(officeFilter))?.office_name || null
  }, [officeFilter, officeStats])

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Page Header */}
        <div className="nd-work-pagehead flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="font-heading text-2xl sm:text-3xl font-normal tracking-tight text-foreground">
              Pending Clearance &amp; SLA Monitor
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              Track how long each office has kept student clearances waiting, identify bottlenecks, and follow up on overdue requests.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                monitorQuery.refetch()
                if (activeTab === 'queries') queriesListQuery.refetch()
              }}
              disabled={monitorQuery.isFetching}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${monitorQuery.isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button variant="default" size="sm" asChild className="gap-1.5">
              <Link to="/hod">
                HoD Approvals
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col space-y-5">
          <TabsList className="bg-zinc-100/80 self-start">
            <TabsTrigger value="monitor" className="gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Monitor
              {typeof summary.requests_waiting_at_offices === 'number' && (
                <Badge variant="secondary" className="ml-1 bg-white text-zinc-700 font-mono text-[11px] px-1.5 py-0">
                  {summary.requests_waiting_at_offices}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="queries" className="gap-1.5">
              <MessageSquare className="h-3.5 w-3.5" />
              My questions
            </TabsTrigger>
          </TabsList>

          {/* MONITOR TAB */}
          <TabsContent value="monitor" className="space-y-6 mt-0">
            {/* 4 Top Summary Cards */}
            <div className="nd-metric-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="border-zinc-200 shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Waiting at offices
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-zinc-900">
                    {monitorQuery.isLoading ? '—' : summary.requests_waiting_at_offices ?? 0}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 text-xs text-muted-foreground">
                  Requests currently waiting on one or more offices
                </CardContent>
              </Card>

              <Card className={`shadow-xs ${(summary.overdue_offices ?? 0) > 0 ? 'border-red-200 bg-red-50/30' : 'border-zinc-200'}`}>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Overdue (&gt; {DEFAULT_SLA_HOURS} h)
                  </CardDescription>
                  <CardTitle className={`text-2xl font-bold ${(summary.overdue_offices ?? 0) > 0 ? 'text-red-700' : 'text-zinc-900'}`}>
                    {monitorQuery.isLoading ? '—' : summary.overdue_offices ?? 0}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 text-xs text-muted-foreground">
                  Pending office approvals past the {DEFAULT_SLA_HOURS}-hour target
                </CardContent>
              </Card>

              <Card className="border-zinc-200 shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Waiting for you
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold text-zinc-900">
                    {monitorQuery.isLoading ? '—' : summary.requests_waiting_for_hod ?? 0}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 text-xs">
                  <Link
                    to="/hod"
                    className="inline-flex items-center gap-1 font-medium text-zinc-800 hover:underline"
                  >
                    Review HoD approval queue
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </CardContent>
              </Card>

              <Card className={`shadow-xs ${(summary.offices_with_no_active_officer ?? 0) > 0 ? 'border-amber-200 bg-amber-50/30' : 'border-zinc-200'}`}>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Offices with no officer
                  </CardDescription>
                  <CardTitle className={`text-2xl font-bold ${(summary.offices_with_no_active_officer ?? 0) > 0 ? 'text-amber-800' : 'text-zinc-900'}`}>
                    {monitorQuery.isLoading ? '—' : summary.offices_with_no_active_officer ?? 0}
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-0 text-xs text-muted-foreground">
                  Offices with pending items but no active officer assigned
                </CardContent>
              </Card>
            </div>

            {/* Offices Summary Table */}
            <Card className="border-zinc-200 shadow-xs">
              <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-semibold">Offices Overview</CardTitle>
                  <CardDescription className="text-xs">
                    Click an office row to filter the student requests below. Response averages cover the last 30 days.
                  </CardDescription>
                </div>
                {officeFilter !== 'ALL' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setOfficeFilter('ALL')
                      setPage(1)
                    }}
                  >
                    Clear office filter ({selectedOfficeName || `#${officeFilter}`})
                  </Button>
                )}
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-zinc-50/70">
                        <TableHead>Office</TableHead>
                        <TableHead className="text-right">Pending</TableHead>
                        <TableHead className="text-right">Overdue</TableHead>
                        <TableHead className="text-right">Oldest pending</TableHead>
                        <TableHead className="text-right">Avg response time</TableHead>
                        <TableHead>Officers</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {officeStats.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center py-6 text-sm text-muted-foreground">
                            {monitorQuery.isLoading ? 'Loading office statistics...' : 'No pending office activity recorded.'}
                          </TableCell>
                        </TableRow>
                      ) : (
                        officeStats.map((stat) => {
                          const isSelected = String(officeFilter) === String(stat.office_id)
                          return (
                            <TableRow
                              key={stat.office_id}
                              onClick={() => {
                                setOfficeFilter((prev) =>
                                  String(prev) === String(stat.office_id) ? 'ALL' : String(stat.office_id)
                                )
                                setPage(1)
                              }}
                              className={`cursor-pointer transition-colors ${
                                isSelected ? 'bg-zinc-100 font-medium' : 'hover:bg-zinc-50/80'
                              }`}
                            >
                              <TableCell>
                                <div className="flex flex-col">
                                  <span className="font-medium text-zinc-900">{stat.office_name}</span>
                                  {stat.category_label && (
                                    <span className="text-xs text-muted-foreground">{stat.category_label}</span>
                                  )}
                                </div>
                              </TableCell>
                              <TableCell className="text-right font-mono text-sm">
                                {stat.pending_count ?? 0}
                              </TableCell>
                              <TableCell className="text-right font-mono text-sm">
                                {(stat.overdue_count ?? 0) > 0 ? (
                                  <Badge variant="outline" className="bg-red-50 text-red-700 border-red-200 font-mono">
                                    {stat.overdue_count}
                                  </Badge>
                                ) : (
                                  <span className="text-zinc-500">0</span>
                                )}
                              </TableCell>
                              <TableCell className="text-right text-sm">
                                {stat.oldest_pending_hours != null ? formatDurationHours(stat.oldest_pending_hours) : '—'}
                              </TableCell>
                              <TableCell className="text-right text-sm text-zinc-700">
                                {stat.avg_response_hours != null ? formatDurationHours(stat.avg_response_hours) : '—'}
                              </TableCell>
                              <TableCell>
                                {stat.no_active_officer ? (
                                  <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-200 gap-1 text-xs">
                                    <UserX className="h-3 w-3" />
                                    No officer assigned
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                                    Active
                                  </Badge>
                                )}
                              </TableCell>
                            </TableRow>
                          )
                        })
                      )}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>

            {/* Filters + Main Pending Requests List */}
            <Card className="border-zinc-200 shadow-xs">
              <CardHeader className="pb-4 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div>
                    <CardTitle className="text-base font-semibold">Pending Student Clearances</CardTitle>
                    <CardDescription className="text-xs">
                      Expand any student row to inspect the full timeline or click &ldquo;Ask why&rdquo; on a pending office.
                    </CardDescription>
                  </div>
                  {hasActiveFilters && (
                    <Button variant="ghost" size="sm" onClick={clearAllFilters} className="self-start lg:self-auto text-xs">
                      Reset filters
                    </Button>
                  )}
                </div>

                {/* Filter Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search student or reg no..."
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      className="pl-8 bg-white"
                    />
                  </div>

                  <Select
                    value={programmeFilter}
                    onValueChange={(val) => {
                      setProgrammeFilter(val)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger className="bg-white">
                      <SelectValue placeholder="All courses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All courses</SelectItem>
                      {programmeOptions.map((prog) => (
                        <SelectItem key={prog.id} value={String(prog.id)}>
                          {prog.name} ({prog.count})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={officeFilter}
                    onValueChange={(val) => {
                      setOfficeFilter(val)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger className="bg-white">
                      <SelectValue placeholder="All offices" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All offices</SelectItem>
                      {officeStats.map((office) => (
                        <SelectItem key={office.office_id} value={String(office.office_id)}>
                          {office.office_name} ({office.pending_count})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={statusFilter}
                    onValueChange={(val) => {
                      setStatusFilter(val)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger className="bg-white">
                      <SelectValue placeholder="All waiting statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">All waiting statuses</SelectItem>
                      <SelectItem value="SUBMITTED">Submitted (in review)</SelectItem>
                      <SelectItem value="ACTION_NEEDED">Action Needed</SelectItem>
                      <SelectItem value="HOD_REVIEW">Waiting for HoD</SelectItem>
                    </SelectContent>
                  </Select>

                  <label className="flex items-center gap-2 rounded-md border border-input bg-white px-3 py-2 text-sm cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={overdueOnly}
                      onChange={(e) => {
                        setOverdueOnly(e.target.checked)
                        setPage(1)
                      }}
                      className="h-4 w-4 rounded border-zinc-300 accent-zinc-900"
                    />
                    <span className="text-zinc-800">Overdue only</span>
                  </label>
                </div>
              </CardHeader>

              <CardContent className="p-0">
                {monitorQuery.isError ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-sm text-red-700">Unable to load pending requests.</p>
                    <Button variant="outline" size="sm" onClick={() => monitorQuery.refetch()}>
                      Retry
                    </Button>
                  </div>
                ) : items.length === 0 ? (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    {monitorQuery.isLoading ? 'Loading pending requests...' : 'No pending clearances match the selected filters.'}
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-zinc-50/70">
                            <TableHead className="w-10" />
                            <TableHead>Student</TableHead>
                            <TableHead>Course</TableHead>
                            <TableHead>Submitted</TableHead>
                            <TableHead>Pending offices</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {items.map((req) => {
                            const isExpanded = expandedRequestId === req.request_id
                            return (
                              <Fragment key={req.request_id}>
                                <TableRow className="align-top hover:bg-zinc-50/60">
                                  <TableCell className="pt-3.5">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-7 w-7"
                                      aria-label={isExpanded ? 'Collapse timeline' : 'Expand timeline'}
                                      onClick={() =>
                                        setExpandedRequestId((prev) =>
                                          prev === req.request_id ? null : req.request_id
                                        )
                                      }
                                    >
                                      {isExpanded ? (
                                        <ChevronDown className="h-4 w-4" />
                                      ) : (
                                        <ChevronRight className="h-4 w-4" />
                                      )}
                                    </Button>
                                  </TableCell>
                                  <TableCell className="pt-3">
                                    <div className="space-y-0.5">
                                      <Link
                                        to={`/hod/requests/${req.request_id}`}
                                        className="font-medium text-zinc-900 hover:underline"
                                      >
                                        {req.student_name}
                                      </Link>
                                      <div className="text-xs font-mono text-muted-foreground">
                                        {req.registration_number}
                                      </div>
                                    </div>
                                  </TableCell>
                                  <TableCell className="pt-3 text-sm text-zinc-700">
                                    {req.programme_name}
                                  </TableCell>
                                  <TableCell className="pt-3 text-xs text-zinc-600 whitespace-nowrap">
                                    <div>{formatDateTimeIST(req.submitted_at)}</div>
                                    <div className="text-muted-foreground mt-0.5">
                                      Age: {formatDurationHours(req.age_hours)}
                                    </div>
                                  </TableCell>
                                  <TableCell className="pt-3">
                                    {req.pending_approvals?.length === 0 ? (
                                      <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                                        Ready for HoD approval
                                      </Badge>
                                    ) : (
                                      <div className="flex flex-wrap gap-2">
                                        {(req.pending_approvals || []).map((pa) => {
                                          const pendingHours = getPendingHours(pa)
                                          const sla = getSlaVisualState({
                                            pendingHours,
                                            overdue: pa.overdue,
                                          })
                                          const queryStatus = pa.open_query?.status

                                          return (
                                            <div
                                              key={pa.approval_id}
                                              className={`inline-flex flex-wrap items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${sla.chipClass}`}
                                            >
                                              {sla.tier === 'overdue' ? (
                                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                              ) : (
                                                <Clock className="h-3.5 w-3.5 shrink-0" />
                                              )}
                                              <span className="font-medium">{pa.office_name}</span>
                                              <span className="opacity-80">
                                                · {formatDurationHours(pendingHours)}
                                              </span>
                                              {sla.tier === 'overdue' && (
                                                <span className="font-semibold">(Overdue)</span>
                                              )}
                                              {pa.no_active_officer && (
                                                <Badge
                                                  variant="outline"
                                                  className="bg-white/90 text-amber-800 border-amber-300 text-[10px] py-0 px-1.5 gap-1"
                                                >
                                                  <UserX className="h-2.5 w-2.5" />
                                                  No officer assigned
                                                </Badge>
                                              )}
                                              {queryStatus === 'OPEN' ? (
                                                <Badge
                                                  variant="outline"
                                                  className="bg-white text-amber-800 border-amber-300 text-[10px] py-0 px-1.5 gap-1"
                                                  title={pa.open_query?.message}
                                                >
                                                  <MessageSquare className="h-2.5 w-2.5" />
                                                  Query open
                                                </Badge>
                                              ) : queryStatus === 'ANSWERED' ? (
                                                <div className="inline-flex items-center gap-1">
                                                  <Badge
                                                    variant="outline"
                                                    className="bg-white text-blue-700 border-blue-200 text-[10px] py-0 px-1.5 gap-1"
                                                    title={pa.open_query?.reply_message || 'Answered'}
                                                  >
                                                    <MessageSquareReply className="h-2.5 w-2.5" />
                                                    Answered
                                                  </Badge>
                                                  <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-5 px-1.5 text-[11px] bg-white/80 hover:bg-white text-zinc-800 border border-zinc-200"
                                                    onClick={() => handleOpenAskDialog(req, pa)}
                                                  >
                                                    Ask again
                                                  </Button>
                                                </div>
                                              ) : (
                                                <Button
                                                  type="button"
                                                  variant="ghost"
                                                  size="sm"
                                                  className="h-5 px-1.5 text-[11px] bg-white/80 hover:bg-white text-zinc-800 border border-zinc-200"
                                                  onClick={() => handleOpenAskDialog(req, pa)}
                                                >
                                                  Ask why
                                                </Button>
                                              )}
                                            </div>
                                          )
                                        })}
                                      </div>
                                    )}
                                  </TableCell>
                                </TableRow>
                                {isExpanded && (
                                  <TableRow className="bg-zinc-50/70">
                                    <TableCell colSpan={5} className="p-4">
                                      <ExpandedRowTimeline requestId={req.request_id} />
                                    </TableCell>
                                  </TableRow>
                                )}
                              </Fragment>
                            )
                          })}
                        </TableBody>
                      </Table>
                    </div>

                    {/* Mobile Cards */}
                    <div className="md:hidden divide-y divide-zinc-200">
                      {items.map((req) => {
                        const isExpanded = expandedRequestId === req.request_id
                        return (
                          <div key={req.request_id} className="p-4 space-y-3">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <Link
                                  to={`/hod/requests/${req.request_id}`}
                                  className="font-medium text-zinc-900 hover:underline"
                                >
                                  {req.student_name}
                                </Link>
                                <div className="text-xs font-mono text-muted-foreground">
                                  {req.registration_number}
                                </div>
                                <div className="text-xs text-zinc-600 mt-0.5">{req.programme_name}</div>
                              </div>
                              <div className="text-right text-xs text-zinc-500">
                                <div>{formatDateTimeIST(req.submitted_at)}</div>
                                <div>Age: {formatDurationHours(req.age_hours)}</div>
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              {(req.pending_approvals || []).map((pa) => {
                                const pendingHours = getPendingHours(pa)
                                const sla = getSlaVisualState({ pendingHours, overdue: pa.overdue })
                                return (
                                  <div
                                    key={pa.approval_id}
                                    className={`inline-flex flex-wrap items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${sla.chipClass}`}
                                  >
                                    {sla.tier === 'overdue' ? (
                                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                    ) : (
                                      <Clock className="h-3.5 w-3.5 shrink-0" />
                                    )}
                                    <span className="font-medium">{pa.office_name}</span>
                                    <span>· {formatDurationHours(pendingHours)}</span>
                                    {pa.no_active_officer && (
                                      <Badge variant="outline" className="bg-white text-amber-800 border-amber-300 text-[10px] py-0 px-1">
                                        No officer assigned
                                      </Badge>
                                    )}
                                    {pa.open_query?.status === 'OPEN' ? (
                                      <Badge variant="outline" className="bg-white text-amber-800 border-amber-300 text-[10px] py-0 px-1">
                                        Query open
                                      </Badge>
                                    ) : (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-5 px-1.5 text-[11px] bg-white border border-zinc-200"
                                        onClick={() => handleOpenAskDialog(req, pa)}
                                      >
                                        {pa.open_query?.status === 'ANSWERED' ? 'Ask again' : 'Ask why'}
                                      </Button>
                                    )}
                                  </div>
                                )
                              })}
                            </div>

                            <div className="pt-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-7 text-xs gap-1"
                                onClick={() =>
                                  setExpandedRequestId((prev) =>
                                    prev === req.request_id ? null : req.request_id
                                  )
                                }
                              >
                                {isExpanded ? (
                                  <>
                                    <ChevronDown className="h-3.5 w-3.5" />
                                    Hide timeline
                                  </>
                                ) : (
                                  <>
                                    <ChevronRight className="h-3.5 w-3.5" />
                                    Show timeline
                                  </>
                                )}
                              </Button>
                            </div>

                            {isExpanded && <ExpandedRowTimeline requestId={req.request_id} />}
                          </div>
                        )
                      })}
                    </div>

                    {/* Pagination Footer */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-zinc-200 px-4 py-3 text-xs text-muted-foreground">
                      <div>
                        Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total} requests
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5">
                          <span>Rows:</span>
                          <Select
                            value={String(pageSize)}
                            onValueChange={(v) => {
                              setPageSize(Number(v))
                              setPage(1)
                            }}
                          >
                            <SelectTrigger className="h-8 w-[76px] bg-white text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {[20, 50, 100, 200].map((size) => (
                                <SelectItem key={size} value={String(size)}>
                                  {size}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            disabled={page <= 1}
                            onClick={() => setPage((p) => Math.max(1, p - 1))}
                          >
                            Previous
                          </Button>
                          <span className="px-2 text-zinc-700">
                            Page {page} of {totalPages}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            disabled={page >= totalPages}
                            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                          >
                            Next
                          </Button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* MY QUESTIONS TAB */}
          <TabsContent value="queries" className="space-y-4 mt-0">
            <Card className="border-zinc-200 shadow-xs">
              <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-semibold">My Questions to Offices</CardTitle>
                  <CardDescription className="text-xs">
                    Questions you sent regarding pending office approvals, replies from officers, and auto-closed records.
                  </CardDescription>
                </div>
                <Select
                  value={queryStatusFilter}
                  onValueChange={(val) => {
                    setQueryStatusFilter(val)
                    setQueriesPage(1)
                  }}
                >
                  <SelectTrigger className="w-[180px] bg-white">
                    <SelectValue placeholder="All statuses" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All questions</SelectItem>
                    <SelectItem value="OPEN">Open</SelectItem>
                    <SelectItem value="ANSWERED">Answered</SelectItem>
                    <SelectItem value="CLOSED">Closed</SelectItem>
                  </SelectContent>
                </Select>
              </CardHeader>

              <CardContent className="p-0">
                {queriesListQuery.isError ? (
                  <div className="p-6 text-center space-y-2">
                    <p className="text-sm text-red-700">Unable to load your questions.</p>
                    <Button variant="outline" size="sm" onClick={() => queriesListQuery.refetch()}>
                      Retry
                    </Button>
                  </div>
                ) : (queriesListQuery.data?.items || []).length === 0 ? (
                  <div className="p-8 text-center text-sm text-muted-foreground">
                    {queriesListQuery.isLoading ? 'Loading questions...' : 'No questions found for this status filter.'}
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-200">
                    {(queriesListQuery.data?.items || []).map((q) => (
                      <div key={q.id} className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <Link
                                to={`/hod/requests/${q.request_id}`}
                                className="font-medium text-zinc-900 hover:underline"
                              >
                                {q.student_name}
                              </Link>
                              <span className="text-xs font-mono text-muted-foreground">
                                {q.registration_number}
                              </span>
                              <Badge variant="outline" className="bg-zinc-50 text-zinc-700 border-zinc-200 text-xs">
                                {q.office_name}
                              </Badge>
                              {getQueryStatusBadge(q.status)}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {q.programme_name} · Asked {formatDurationHours(q.age_hours)} ago ({formatDateTimeIST(q.created_at)})
                            </div>
                          </div>
                          {q.close_reason && q.status === 'CLOSED' && (
                            <span className="text-xs text-zinc-500">
                              Closed ({q.close_reason})
                            </span>
                          )}
                        </div>

                        <div className="rounded-md border border-zinc-200 bg-zinc-50/70 p-3 text-sm text-zinc-800">
                          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500 block mb-1">
                            Your question
                          </span>
                          {q.message}
                        </div>

                        {q.reply_message && (
                          <div className="rounded-md border border-blue-200 bg-blue-50/50 p-3 text-sm text-zinc-800">
                            <span className="text-xs font-semibold uppercase tracking-wider text-blue-700 block mb-1">
                              Reply from {q.replied_by_name || 'office officer'} · {formatDateTimeIST(q.replied_at)}
                            </span>
                            {q.reply_message}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Ask Why Dialog */}
      <Dialog
        open={Boolean(askTarget)}
        onOpenChange={(open) => {
          if (!open && !createQueryMutation.isPending) {
            setAskTarget(null)
            setAskError('')
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ask Office About Pending Clearance</DialogTitle>
            <DialogDescription>
              {askTarget
                ? `Send a question to ${askTarget.officeName} regarding ${askTarget.studentName} (${askTarget.registrationNumber}).`
                : ''}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitAsk} className="space-y-4">
            {askTarget && (
              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-700 space-y-1">
                <div>
                  <span className="font-medium">Waiting time:</span>{' '}
                  {formatDurationHours(askTarget.pendingHours)}
                  {askTarget.overdue ? ' (Overdue)' : ''}
                </div>
                {askTarget.noActiveOfficer ? (
                  <div className="text-amber-800 font-medium">
                    Note: No active officer is currently assigned to this office.
                  </div>
                ) : askTarget.officerNames?.length > 0 ? (
                  <div>
                    <span className="font-medium">Assigned officers:</span>{' '}
                    {askTarget.officerNames.join(', ')}
                  </div>
                ) : null}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="hod-ask-message">Question</Label>
                <span className="text-xs text-muted-foreground">
                  {askMessage.trim().length} / 500 (min 5)
                </span>
              </div>
              <Textarea
                id="hod-ask-message"
                value={askMessage}
                onChange={(e) => {
                  setAskMessage(e.target.value)
                  if (askError) setAskError('')
                }}
                rows={4}
                maxLength={500}
                placeholder="Ask why this student's clearance is still pending..."
              />
              <p className="text-xs text-muted-foreground">
                The officers of this office will see your question on their queue
              </p>
            </div>

            {askError && (
              <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{askError}</span>
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAskTarget(null)}
                disabled={createQueryMutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createQueryMutation.isPending}>
                {createQueryMutation.isPending ? 'Sending...' : 'Send question'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </AppShell>
  )
}
