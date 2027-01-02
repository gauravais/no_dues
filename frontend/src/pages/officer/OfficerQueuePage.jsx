import { useState, useMemo, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { departmentApi } from '@/api/department'
import { useAuth } from '@/auth/AuthContext'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { AppShell } from '@/components/AppShell'
import { DataTable } from '@/components/DataTable'
import { StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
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
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { toast } from 'sonner'
import {
  Building2,
  CheckCircle2,
  XCircle,
  Search,
  RotateCw,
  AlertTriangle,
  AlertCircle,
  History,
  Clock,
  ShieldCheck,
  MessageSquare,
  MessageSquareReply,
  ListChecks,
} from 'lucide-react'
import { formatDateTimeIST, formatDurationHours, getPendingHours, getSlaVisualState } from '@/lib/time'

const MAX_BULK_SELECT = 200

export function OfficerQueuePage() {
  useDocumentTitle('Department Clearance Queue')
  const { user } = useAuth()
  const queryClient = useQueryClient()

  const [statusTab, setStatusTab] = useState('PENDING')
  const [selectedOfficeId, setSelectedOfficeId] = useState('ALL')
  const [selectedProgrammeId, setSelectedProgrammeId] = useState('ALL')
  const [pageIndex, setPageIndex] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  // Multi-department detection
  const userOffices = useMemo(() => user?.departments || [], [user?.departments])
  const hasMultipleOffices = userOffices.length > 1

  // Single Decision Modal State
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedItem, setSelectedItem] = useState(null)
  const [decision, setDecision] = useState('APPROVED')
  const [remarks, setRemarks] = useState('')
  const [remarksError, setRemarksError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [conflictError, setConflictError] = useState(null)

  // HoD Query Reply Modal State
  const [replyTarget, setReplyTarget] = useState(null)
  const [replyMessage, setReplyMessage] = useState('')
  const [replyError, setReplyError] = useState('')

  // Bulk selection state (PENDING tab only): Map<approval_id, itemMetadata>
  const [selectedMap, setSelectedMap] = useState(() => new Map())
  const [cappedAt200, setCappedAt200] = useState(false)
  const [isSelectingAllMatching, setIsSelectingAllMatching] = useState(false)
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false)
  const [bulkRemarks, setBulkRemarks] = useState('')
  const [bulkReviewedTick, setBulkReviewedTick] = useState(false)
  const [bulkResult, setBulkResult] = useState(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
      setPageIndex(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  // Clear selection whenever leaving PENDING tab or changing filters
  const clearSelection = () => {
    setSelectedMap(new Map())
    setCappedAt200(false)
  }

  // Fetch queue with server-side filters and pagination
  const {
    data: queueResponse,
    isLoading,
    isError,
    error,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: [
      'department',
      'queue',
      statusTab,
      pageIndex,
      pageSize,
      debouncedSearch,
      selectedOfficeId,
      selectedProgrammeId,
    ],
    queryFn: async () => {
      return await departmentApi.getQueue({
        status: statusTab === 'ALL' ? undefined : statusTab,
        search: debouncedSearch.trim() || undefined,
        page: pageIndex + 1,
        pageSize,
        departmentId: selectedOfficeId === 'ALL' ? undefined : selectedOfficeId,
        programmeId: selectedProgrammeId === 'ALL' ? undefined : selectedProgrammeId,
      })
    },
    placeholderData: (prev) => prev,
  })

  // Fetch open HoD queries targeting officer's offices
  const openQueriesQuery = useQuery({
    queryKey: ['department', 'queries', 'OPEN'],
    queryFn: () => departmentApi.getQueries({ status: 'OPEN' }),
  })

  const openQueries = useMemo(
    () => openQueriesQuery.data?.items || [],
    [openQueriesQuery.data?.items]
  )
  const openQueryCount =
    openQueriesQuery.data?.total ?? queueResponse?.open_query_count ?? openQueries.length

  const items = useMemo(() => queueResponse?.items || [], [queueResponse?.items])
  const totalItems = queueResponse?.total || 0
  const programmeOptions = useMemo(
    () => queueResponse?.programme_options || [],
    [queueResponse?.programme_options]
  )

  const replyMutation = useMutation({
    mutationFn: ({ queryId, message }) => departmentApi.replyQuery(queryId, { message }),
    onSuccess: () => {
      toast.success('Reply sent to your Head of Department.')
      setReplyTarget(null)
      setReplyMessage('')
      setReplyError('')
      queryClient.invalidateQueries({ queryKey: ['department', 'queries'] })
      queryClient.invalidateQueries({ queryKey: ['department', 'queue'] })
    },
    onError: (err) => {
      const detail = err.response?.data?.detail || 'Could not send reply.'
      setReplyError(detail)
      toast.error(detail)
    },
  })

  const bulkApproveMutation = useMutation({
    mutationFn: ({ approvalIds, remarks }) =>
      departmentApi.bulkApproveApprovals({ approvalIds, remarks }),
    onSuccess: (result) => {
      setBulkConfirmOpen(false)
      setBulkRemarks('')
      setBulkReviewedTick(false)
      setBulkResult({
        ...result,
        selectionSnapshot: new Map(selectedMap),
      })
      clearSelection()
      queryClient.invalidateQueries({ queryKey: ['department', 'queue'] })
      queryClient.invalidateQueries({ queryKey: ['department', 'queries'] })
      if (result.skipped === 0) {
        toast.success(
          `Approved ${result.approved} pending ${result.approved === 1 ? 'clearance' : 'clearances'}.`
        )
      } else {
        toast.info(`Approved ${result.approved} of ${result.requested}; ${result.skipped} skipped.`)
      }
    },
    onError: (err) => {
      const detail = err.response?.data?.detail || 'Bulk approval failed.'
      toast.error(detail)
    },
  })

  const isPendingTab = statusTab === 'PENDING'
  const selectedCount = selectedMap.size

  const allCurrentPageSelected = useMemo(() => {
    if (!isPendingTab || items.length === 0) return false
    return items.every((it) => selectedMap.has(it.approval_id))
  }, [isPendingTab, items, selectedMap])

  const toggleItem = (item) => {
    setCappedAt200(false)
    setSelectedMap((prev) => {
      const next = new Map(prev)
      if (next.has(item.approval_id)) {
        next.delete(item.approval_id)
      } else {
        if (next.size >= MAX_BULK_SELECT) {
          toast.warning(`You can select at most ${MAX_BULK_SELECT} approvals at once.`)
          return prev
        }
        next.set(item.approval_id, item)
      }
      return next
    })
  }

  const toggleCurrentPage = () => {
    setCappedAt200(false)
    setSelectedMap((prev) => {
      const next = new Map(prev)
      if (allCurrentPageSelected) {
        items.forEach((it) => next.delete(it.approval_id))
      } else {
        for (const it of items) {
          if (!next.has(it.approval_id)) {
            if (next.size >= MAX_BULK_SELECT) {
              toast.warning(`Selection capped at ${MAX_BULK_SELECT} approvals.`)
              break
            }
            next.set(it.approval_id, it)
          }
        }
      }
      return next
    })
  }

  const handleSelectAllMatching = async () => {
    setIsSelectingAllMatching(true)
    try {
      const res = await departmentApi.getQueue({
        status: 'PENDING',
        search: debouncedSearch.trim() || undefined,
        departmentId: selectedOfficeId === 'ALL' ? undefined : selectedOfficeId,
        programmeId: selectedProgrammeId === 'ALL' ? undefined : selectedProgrammeId,
        page: 1,
        pageSize: MAX_BULK_SELECT,
      })
      const matchingItems = res?.items || []
      const next = new Map()
      matchingItems.slice(0, MAX_BULK_SELECT).forEach((it) => {
        next.set(it.approval_id, it)
      })
      setSelectedMap(next)
      setCappedAt200((res?.total || matchingItems.length) > MAX_BULK_SELECT)
    } catch {
      toast.error('Unable to select all matching items.')
    } finally {
      setIsSelectingAllMatching(false)
    }
  }

  const officeBreakdown = useMemo(() => {
    const counts = new Map()
    selectedMap.forEach((it) => {
      const name = it.department_name || 'Assigned Office'
      counts.set(name, (counts.get(name) || 0) + 1)
    })
    return Array.from(counts.entries())
  }, [selectedMap])

  const openReplyDialog = (q) => {
    setReplyTarget(q)
    setReplyMessage('')
    setReplyError('')
  }

  const handleReplySubmit = (e) => {
    e.preventDefault()
    if (!replyTarget) return
    const trimmed = replyMessage.trim()
    if (trimmed.length < 5) {
      setReplyError('Please enter at least 5 characters.')
      return
    }
    if (trimmed.length > 500) {
      setReplyError('Reply cannot exceed 500 characters.')
      return
    }
    setReplyError('')
    replyMutation.mutate({ queryId: replyTarget.id, message: trimmed })
  }

  const openDecisionModal = (item) => {
    setSelectedItem(item)
    setDecision('APPROVED')
    setRemarks('')
    setRemarksError('')
    setConflictError(null)
    setDialogOpen(true)
  }

  const handleDecisionSubmit = async () => {
    if (!selectedItem) return

    if (decision === 'REJECTED' && !remarks.trim()) {
      setRemarksError('Remarks are strictly mandatory when rejecting an application.')
      return
    }

    if (remarks.length > 500) {
      setRemarksError('Remarks cannot exceed 500 characters.')
      return
    }

    setIsSubmitting(true)
    setConflictError(null)

    try {
      await departmentApi.submitDecision(selectedItem.approval_id, {
        decision,
        remarks: remarks.trim() || null,
      })

      toast.success(
        decision === 'APPROVED'
          ? `Cleared dues for ${selectedItem.student_name}.`
          : `Rejected dues for ${selectedItem.student_name} with remarks.`
      )
      setDialogOpen(false)
      refetch()
      queryClient.invalidateQueries({ queryKey: ['department', 'queries'] })
    } catch (err) {
      const status = err.response?.status
      const detail = err.response?.data?.detail

      if (status === 409) {
        setConflictError(
          'Conflict: This approval was already decided by another officer or session. Please refresh the queue.'
        )
        toast.error('Approval already decided. (HTTP 409 Conflict)')
      } else if (status === 404) {
        setConflictError(
          'Approval record not found or does not belong to your assigned department.'
        )
        toast.error('Record not found. (HTTP 404)')
      } else if (status === 400) {
        setRemarksError(detail || 'Invalid submission.')
        toast.error(detail || 'Validation error.')
      } else {
        toast.error(detail || 'Failed to submit decision. Please try again.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  // Column definitions
  const columns = useMemo(
    () => [
      ...(isPendingTab
        ? [
            {
              id: 'select',
              header: () => (
                <input
                  type="checkbox"
                  aria-label="Select all on this page"
                  checked={allCurrentPageSelected}
                  onChange={toggleCurrentPage}
                  className="h-4 w-4 rounded border-zinc-300 accent-zinc-900 cursor-pointer"
                />
              ),
              cell: ({ row }) => {
                const item = row.original
                return (
                  <input
                    type="checkbox"
                    aria-label={`Select ${item.student_name}`}
                    checked={selectedMap.has(item.approval_id)}
                    onChange={() => toggleItem(item)}
                    className="h-4 w-4 rounded border-zinc-300 accent-zinc-900 cursor-pointer"
                  />
                )
              },
            },
          ]
        : []),
      {
        id: 'student',
        header: 'Student',
        cell: ({ row }) => {
          const item = row.original
          const openRowQuery = (item.open_queries || []).find((q) => q.status === 'OPEN') || item.open_queries?.[0]
          return (
            <div className="space-y-1">
              <div>
                <span className="font-semibold text-zinc-900 block text-xs sm:text-sm">
                  {item.student_name}
                </span>
                <span className="font-mono text-[11px] text-zinc-500">
                  {item.registration_number}
                </span>
              </div>
              {openRowQuery && (
                <button
                  type="button"
                  onClick={() => {
                    const matched = openQueries.find((q) => q.id === openRowQuery.id) || {
                      ...openRowQuery,
                      student_name: item.student_name,
                      registration_number: item.registration_number,
                      office_name: item.department_name,
                    }
                    openReplyDialog(matched)
                  }}
                  className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-900 hover:bg-amber-100"
                >
                  <MessageSquare className="h-3 w-3 shrink-0" />
                  HoD question · Reply
                </button>
              )}
            </div>
          )
        },
      },
      ...(hasMultipleOffices
        ? [
            {
              accessorKey: 'department_name',
              header: 'Office',
              cell: ({ row }) => (
                <Badge
                  variant="outline"
                  className="text-[11px] font-medium bg-zinc-50 border-zinc-200 text-zinc-800"
                >
                  {row.original.department_name}
                </Badge>
              ),
            },
          ]
        : []),
      {
        accessorKey: 'programme_name',
        header: 'Course',
        cell: ({ row }) => (
          <span className="text-xs text-zinc-600 line-clamp-2 max-w-[200px]">
            {row.original.programme_name}
          </span>
        ),
      },
      {
        id: 'declared_items',
        header: 'Declared Subjects / Items',
        cell: ({ row }) => {
          const item = row.original
          const subs = item.declared_subjects || []
          const hasHostel = item.declared_is_hosteller !== null && item.declared_is_hosteller !== undefined
          const hasNote = Boolean(item.others_note)

          return (
            <div className="space-y-1.5 max-w-[220px]">
              {hasHostel && (
                <div>
                  <Badge
                    variant="outline"
                    className={`text-[10px] font-medium ${
                      item.declared_is_hosteller
                        ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                        : 'bg-zinc-50 text-zinc-700 border-zinc-200'
                    }`}
                  >
                    Hostel: {item.declared_is_hosteller ? 'Hosteller (Yes)' : 'Day Scholar (No)'}
                  </Badge>
                </div>
              )}
              {subs.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {subs.map((s, idx) => (
                    <Badge
                      key={idx}
                      variant="outline"
                      className="font-mono text-[10px] bg-zinc-50 border-zinc-200 text-zinc-800"
                    >
                      {s}
                    </Badge>
                  ))}
                </div>
              )}
              {hasNote && (
                <div className="text-[10px] text-zinc-600 bg-amber-50/70 border border-amber-200 rounded px-1.5 py-0.5 line-clamp-2">
                  <span className="font-semibold text-amber-900">Note:</span> {item.others_note}
                </div>
              )}
              {!hasHostel && subs.length === 0 && !hasNote && (
                <span className="text-[11px] text-zinc-400 italic">No specific subjects</span>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'submitted_at',
        header: 'Submitted & Waiting',
        cell: ({ row }) => {
          const item = row.original
          const pendingHours = item.status === 'PENDING' ? getPendingHours(item) : null
          const sla = pendingHours != null ? getSlaVisualState({ pendingHours, overdue: item.overdue }) : null

          return (
            <div className="space-y-1 text-xs text-zinc-600">
              <div className="whitespace-nowrap">{formatDateTimeIST(item.submitted_at)}</div>
              {sla && (
                <div className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${sla.chipClass}`}>
                  {sla.tier === 'overdue' ? (
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                  ) : (
                    <Clock className="h-3 w-3 shrink-0" />
                  )}
                  <span>Waiting for {formatDurationHours(pendingHours)}</span>
                  {sla.tier === 'overdue' && <span>(Overdue)</span>}
                </div>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: 'resubmission_count',
        header: 'Resubmissions',
        cell: ({ row }) => {
          const count = row.original.resubmission_count
          return count > 0 ? (
            <Badge variant="outline" className="bg-amber-50 text-amber-900 border-amber-200 text-[10px] gap-1">
              <History className="w-3 h-3 text-amber-700" />
              {count} {count === 1 ? 'resubmission' : 'resubmissions'}
            </Badge>
          ) : (
            <span className="text-zinc-400 text-xs font-mono">0</span>
          )
        },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.status} />,
      },
      {
        id: 'actions',
        header: 'Action',
        cell: ({ row }) => {
          const item = row.original
          const isPending = item.status === 'PENDING'

          return (
            <div className="flex items-center gap-1.5">
              {isPending ? (
                <Button
                  size="sm"
                  onClick={() => openDecisionModal(item)}
                  className="h-8 px-3 text-xs bg-zinc-950 text-white hover:bg-zinc-800"
                >
                  Review
                </Button>
              ) : (
                <span className="text-xs text-zinc-400 italic mr-1">Decided</span>
              )}
              <Link to={`/officer/requests/${item.request_id}`}>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 px-2.5 text-xs border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                >
                  Dossier
                </Button>
              </Link>
            </div>
          )
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasMultipleOffices, isPendingTab, allCurrentPageSelected, selectedMap, items, openQueries]
  )

  const officeList = useMemo(() => {
    const countsMap = new Map()
    ;(queueResponse?.office_counts || []).forEach((c) => {
      countsMap.set(c.department_id, c.pending)
    })
    return userOffices.map((off) => ({
      ...off,
      pending: countsMap.has(off.id) ? countsMap.get(off.id) : 0,
    }))
  }, [userOffices, queueResponse?.office_counts])

  const totalPending = useMemo(() => {
    return (queueResponse?.office_counts || []).reduce((acc, o) => acc + (o.pending || 0), 0)
  }, [queueResponse?.office_counts])

  const statusTabsConfig = {
    currentTab: statusTab,
    onTabChange: (val) => {
      setStatusTab(val)
      setPageIndex(0)
      clearSelection()
    },
    tabs: [
      { value: 'PENDING', label: 'Pending Dues' },
      { value: 'APPROVED', label: 'Approved' },
      { value: 'REJECTED', label: 'Rejected' },
      { value: 'ALL', label: 'All Records' },
    ],
  }

  // Mobile Card Renderer
  const renderMobileCard = (item) => {
    const pendingHours = item.status === 'PENDING' ? getPendingHours(item) : null
    const sla = pendingHours != null ? getSlaVisualState({ pendingHours, overdue: item.overdue }) : null
    const openRowQuery = (item.open_queries || []).find((q) => q.status === 'OPEN') || item.open_queries?.[0]

    return (
      <div className="p-4 rounded-xl border border-border bg-white shadow-2xs space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            {isPendingTab && (
              <input
                type="checkbox"
                aria-label={`Select ${item.student_name}`}
                checked={selectedMap.has(item.approval_id)}
                onChange={() => toggleItem(item)}
                className="mt-1 h-4 w-4 rounded border-zinc-300 accent-zinc-900 cursor-pointer"
              />
            )}
            <div>
              <span className="font-semibold text-zinc-900 block text-sm">
                {item.student_name}
              </span>
              <span className="font-mono text-xs text-zinc-500">
                {item.registration_number}
              </span>
            </div>
          </div>
          <StatusBadge status={item.status} />
        </div>

        {openRowQuery && (
          <button
            type="button"
            onClick={() => {
              const matched = openQueries.find((q) => q.id === openRowQuery.id) || {
                ...openRowQuery,
                student_name: item.student_name,
                registration_number: item.registration_number,
                office_name: item.department_name,
              }
              openReplyDialog(matched)
            }}
            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
          >
            <MessageSquare className="h-3 w-3 shrink-0" />
            HoD question · Reply
          </button>
        )}

        {hasMultipleOffices && (
          <div className="flex items-center gap-1.5 pt-0.5">
            <span className="text-[11px] text-zinc-500 font-medium">Office:</span>
            <Badge variant="outline" className="text-[10px] bg-zinc-50 text-zinc-800 border-zinc-200">
              {item.department_name}
            </Badge>
          </div>
        )}

        <div className="text-xs text-zinc-600 line-clamp-2">{item.programme_name}</div>

        {sla && (
          <div className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${sla.chipClass}`}>
            {sla.tier === 'overdue' ? (
              <AlertTriangle className="h-3 w-3 shrink-0" />
            ) : (
              <Clock className="h-3 w-3 shrink-0" />
            )}
            <span>Waiting for {formatDurationHours(pendingHours)}</span>
            {sla.tier === 'overdue' && <span>(Overdue)</span>}
          </div>
        )}

        {item.declared_subjects && item.declared_subjects.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1">
            {item.declared_subjects.map((s, idx) => (
              <Badge key={idx} variant="outline" className="font-mono text-[10px] bg-zinc-50">
                {s}
              </Badge>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-zinc-500 pt-1 border-t border-zinc-100">
          <span className="flex items-center gap-1 text-[11px]">
            <Clock className="w-3 h-3 text-zinc-400" />
            {formatDateTimeIST(item.submitted_at)}
          </span>
          {item.resubmission_count > 0 && (
            <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-900 border-amber-200">
              {item.resubmission_count} resubmission(s)
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          {item.status === 'PENDING' && (
            <Button
              size="sm"
              onClick={() => openDecisionModal(item)}
              className="flex-1 h-8 text-xs bg-zinc-950 text-white hover:bg-zinc-800"
            >
              Review Clearance
            </Button>
          )}
          <Link to={`/officer/requests/${item.request_id}`} className="flex-1">
            <Button
              variant="outline"
              size="sm"
              className="w-full h-8 text-xs border-zinc-200 text-zinc-700 hover:bg-zinc-50"
            >
              View Dossier
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-6 pb-20">
        {/* Page Header */}
        <div className="nd-work-pagehead flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-6">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-lg bg-zinc-100 border border-border flex items-center justify-center text-zinc-900">
                <Building2 className="w-4 h-4" />
              </div>
              <h1 className="font-heading text-2xl sm:text-3xl font-normal tracking-tight text-zinc-950">
                {hasMultipleOffices
                  ? 'Department Clearance Queue'
                  : user?.department_name
                  ? `${user.department_name} Clearance Queue`
                  : 'Department Clearance Queue'}
              </h1>
              {isRefetching && (
                <RotateCw className="w-4 h-4 text-zinc-400 animate-spin" />
              )}
            </div>
            <p className="text-xs sm:text-sm text-zinc-500">
              Department Officer: <span className="font-medium text-zinc-800">{user?.full_name || user?.email}</span>
              {hasMultipleOffices && (
                <span> • Managing {userOffices.length} assigned offices</span>
              )} • Authenticated Department Reviewer
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                refetch()
                openQueriesQuery.refetch()
                toast.info('Department queue refreshed.')
              }}
              className="text-xs gap-1.5 h-8 border-border bg-white hover:bg-zinc-100"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Sync Queue
            </Button>
          </div>
        </div>

        {/* Open HoD Questions Banner */}
        {openQueryCount > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-950">
                <MessageSquare className="h-4 w-4 text-amber-700 shrink-0" />
                <h2 className="text-sm font-semibold">
                  {openQueryCount} question{openQueryCount === 1 ? '' : 's'} from your Head of Department
                </h2>
              </div>
              <span className="text-xs text-amber-800">
                Reply directly or resolve the request to close the question automatically.
              </span>
            </div>

            {openQueries.length > 0 && (
              <div className="divide-y divide-amber-200/80 rounded-lg border border-amber-200 bg-white">
                {openQueries.map((q) => (
                  <div key={q.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-zinc-900">{q.student_name}</span>
                        <span className="font-mono text-[11px] text-zinc-500">{q.registration_number}</span>
                        {q.office_name && (
                          <Badge variant="outline" className="text-[10px] bg-zinc-50">
                            {q.office_name}
                          </Badge>
                        )}
                        <span className="text-[11px] text-amber-800">
                          Asked {formatDurationHours(q.age_hours)} ago
                        </span>
                      </div>
                      <p className="text-xs text-zinc-700">{q.message}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openReplyDialog(q)}
                      className="h-8 text-xs shrink-0 gap-1.5 border-amber-300 text-amber-950 hover:bg-amber-50"
                    >
                      <MessageSquareReply className="h-3.5 w-3.5" />
                      Reply
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* API Error State */}
        {isError && (
          <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-destructive">
            <div className="flex items-center gap-2 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Failed to load clearance queue: {error?.response?.data?.detail || error?.message || 'Server connection error'}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              className="border-destructive/30 hover:bg-destructive/10 text-xs shrink-0"
            >
              <RotateCw className="w-3.5 h-3.5 mr-1.5" />
              Retry
            </Button>
          </div>
        )}

        {/* Multi-Office Selector */}
        {hasMultipleOffices && (
          <div className="flex items-center gap-2 flex-wrap p-2.5 rounded-xl border border-border bg-zinc-50/70">
            <span className="text-xs font-semibold text-zinc-600 mr-1">Offices:</span>
            <button
              type="button"
              onClick={() => {
                setSelectedOfficeId('ALL')
                setPageIndex(0)
                clearSelection()
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                selectedOfficeId === 'ALL'
                  ? 'bg-zinc-950 text-white border-zinc-950 shadow-2xs'
                  : 'bg-white text-zinc-700 border-border hover:bg-zinc-100'
              }`}
            >
              All my offices
              <span
                className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                  selectedOfficeId === 'ALL'
                    ? 'bg-zinc-800 text-zinc-200'
                    : 'bg-zinc-100 text-zinc-600'
                }`}
              >
                {totalPending}
              </span>
            </button>
            {officeList.map((off) => {
              const isSelected = selectedOfficeId === String(off.id)
              return (
                <button
                  key={off.id}
                  type="button"
                  onClick={() => {
                    setSelectedOfficeId(String(off.id))
                    setPageIndex(0)
                    clearSelection()
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    isSelected
                      ? 'bg-zinc-950 text-white border-zinc-950 shadow-2xs'
                      : 'bg-white text-zinc-700 border-border hover:bg-zinc-100'
                  }`}
                >
                  {off.name}
                  <span
                    className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono ${
                      isSelected
                        ? 'bg-zinc-800 text-zinc-200'
                        : 'bg-zinc-100 text-zinc-600'
                    }`}
                  >
                    {off.pending}
                  </span>
                </button>
              )
            })}
          </div>
        )}

        {/* Toolbar: Search + Course Filter + Rows Per Page */}
        <div className="nd-work-toolbar flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <Input
                type="text"
                placeholder="Search by student or registration..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-9 text-xs bg-white border-border"
              />
            </div>

            <Select
              value={selectedProgrammeId}
              onValueChange={(val) => {
                setSelectedProgrammeId(val)
                setPageIndex(0)
                clearSelection()
              }}
            >
              <SelectTrigger className="w-full sm:w-72 h-9 text-xs bg-white">
                <SelectValue placeholder="All courses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All courses ({totalItems})</SelectItem>
                {programmeOptions.map((prog) => (
                  <SelectItem key={prog.id} value={String(prog.id)}>
                    {prog.name} ({prog.count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2 text-xs text-zinc-600">
            <span>Rows:</span>
            <Select
              value={String(pageSize)}
              onValueChange={(val) => {
                setPageSize(Number(val))
                setPageIndex(0)
              }}
            >
              <SelectTrigger className="w-20 h-9 text-xs bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[25, 50, 100, 200].map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Bulk Selection Controls (PENDING tab only) */}
        {isPendingTab && items.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={toggleCurrentPage}
                className="font-medium text-zinc-800 hover:underline"
              >
                {allCurrentPageSelected ? 'Unselect this page' : `Select all on this page (${items.length})`}
              </button>
              {totalItems > items.length && (
                <button
                  type="button"
                  onClick={handleSelectAllMatching}
                  disabled={isSelectingAllMatching}
                  className="font-medium text-zinc-900 underline underline-offset-2 hover:text-zinc-700 disabled:opacity-50"
                >
                  {isSelectingAllMatching
                    ? 'Selecting matching...'
                    : `Select all ${totalItems} matching this filter`}
                </button>
              )}
              {cappedAt200 && (
                <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 font-medium">
                  <AlertTriangle className="h-3 w-3" />
                  First 200 selected, repeat for the rest
                </span>
              )}
            </div>
            <span className="text-[11px] text-zinc-500">
              Reject each student separately so they get clear remarks.
            </span>
          </div>
        )}

        {/* DataTable */}
        <DataTable
          columns={columns}
          data={items}
          isLoading={isLoading}
          manualPagination={true}
          totalItems={totalItems}
          pageIndex={pageIndex}
          pageSize={pageSize}
          onPageChange={setPageIndex}
          statusTabs={statusTabsConfig}
          renderMobileCard={renderMobileCard}
          emptyTitle={`No ${statusTab.toLowerCase()} requests`}
          emptyDescription={`There are currently no student clearance applications in ${statusTab} status for your department.`}
        />

        {/* Sticky Bulk Approve Bar (PENDING tab only) */}
        {isPendingTab && selectedCount > 0 && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-900 bg-zinc-950 px-4 py-3 text-white shadow-lg">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <ListChecks className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>{selectedCount} pending item{selectedCount === 1 ? '' : 's'} selected</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Reject each student separately so they get clear remarks.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearSelection}
                  className="h-8 text-xs text-zinc-300 hover:text-white hover:bg-zinc-800"
                >
                  Clear
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setBulkRemarks('')
                    setBulkReviewedTick(false)
                    setBulkConfirmOpen(true)
                  }}
                  className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve selected ({selectedCount})
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Single Decision Modal Dialog */}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="sm:max-w-md bg-white border-border">
            <DialogHeader>
              <DialogTitle className="font-heading text-lg font-bold text-zinc-950">
                Department Clearance Review
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-500">
                Record your department's decision for the student's security deposit refund application.
              </DialogDescription>
            </DialogHeader>

            {selectedItem && (
              <div className="space-y-4 py-2">
                {/* Student Context Card */}
                <div className="p-3 rounded-lg bg-zinc-50 border border-zinc-200 text-xs space-y-1">
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-zinc-900">{selectedItem.student_name}</span>
                    <span className="font-mono text-zinc-600">{selectedItem.registration_number}</span>
                  </div>
                  <p className="text-[11px] text-zinc-500">{selectedItem.programme_name}</p>
                  {selectedItem.resubmission_count > 0 && (
                    <div className="pt-1 flex items-center gap-1 text-[11px] text-amber-800">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      <span>Resubmitted record (#{selectedItem.resubmission_count})</span>
                    </div>
                  )}
                </div>

                {/* Office Target Banner */}
                <div className="p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-200 text-xs flex items-center justify-between">
                  <span className="text-indigo-900 font-medium text-[11px]">Deciding for:</span>
                  <span className="font-bold text-indigo-950 text-xs">
                    {selectedItem.department_name}
                  </span>
                </div>

                <p className="text-[11px] text-zinc-500">
                  Submitting a decision automatically closes any open or answered question from your Head of Department for this approval.
                </p>

                {/* Conflict / Error Banner */}
                {conflictError && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{conflictError}</span>
                  </div>
                )}

                {/* Decision Selection */}
                <div className="space-y-2">
                  <Label className="text-xs font-semibold text-zinc-900">
                    Decision Action
                  </Label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setDecision('APPROVED')
                        setRemarksError('')
                      }}
                      className={`flex items-center justify-center gap-2 p-3 rounded-xl border text-xs font-semibold transition-all ${
                        decision === 'APPROVED'
                          ? 'border-emerald-600 bg-emerald-50/50 text-emerald-950 ring-1 ring-emerald-600'
                          : 'border-border bg-white text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      <CheckCircle2 className={`w-4 h-4 ${decision === 'APPROVED' ? 'text-emerald-600' : 'text-zinc-400'}`} />
                      Approve Clearance
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setDecision('REJECTED')
                      }}
                      className={`flex items-center justify-center gap-2 p-3 rounded-xl border text-xs font-semibold transition-all ${
                        decision === 'REJECTED'
                          ? 'border-rose-600 bg-rose-50/50 text-rose-950 ring-1 ring-rose-600'
                          : 'border-border bg-white text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      <XCircle className={`w-4 h-4 ${decision === 'REJECTED' ? 'text-rose-600' : 'text-zinc-400'}`} />
                      Reject with Remarks
                    </button>
                  </div>
                </div>

                {/* Remarks Field */}
                <div className="space-y-1.5">
                  <div className="flex justify-between items-center text-xs">
                    <Label htmlFor="officer-remarks" className="font-semibold text-zinc-900">
                      {decision === 'REJECTED' ? (
                        <span className="text-rose-700">Rejection Remarks (Mandatory) *</span>
                      ) : (
                        <span>Officer Remarks (Optional)</span>
                      )}
                    </Label>
                    <span className={`text-[11px] font-mono ${remarks.length > 500 ? 'text-rose-600 font-bold' : 'text-zinc-400'}`}>
                      {remarks.length} / 500
                    </span>
                  </div>

                  <Textarea
                    id="officer-remarks"
                    rows={3}
                    placeholder={
                      decision === 'REJECTED'
                        ? 'Specify outstanding dues, missing equipment, fine amounts, or books to return...'
                        : 'Optional verification notes (e.g. All books returned and dues cleared).'
                    }
                    value={remarks}
                    onChange={(e) => {
                      setRemarks(e.target.value)
                      if (remarksError) setRemarksError('')
                    }}
                    className={`text-xs bg-white resize-none ${remarksError ? 'border-rose-500 focus-visible:ring-rose-500' : 'border-border'}`}
                  />

                  {decision === 'APPROVED' && (
                    <p className="text-[11px] text-zinc-500 leading-snug">
                      Note: Approving with an explanatory remark such as <span className="font-semibold text-zinc-700">&ldquo;student did not use this lab&rdquo;</span> is allowed.
                    </p>
                  )}
                  {remarksError && (
                    <p className="text-[11px] text-rose-600 font-medium">{remarksError}</p>
                  )}
                  {decision === 'REJECTED' && (
                    <p className="text-[11px] text-zinc-500">
                      The student will see these remarks in their dashboard and will be required to resolve them before resubmitting.
                    </p>
                  )}
                </div>
              </div>
            )}

            <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDialogOpen(false)}
                disabled={isSubmitting}
                className="text-xs h-9 border-border hover:bg-zinc-100"
              >
                Cancel
              </Button>

              <Button
                size="sm"
                onClick={handleDecisionSubmit}
                disabled={isSubmitting}
                className={`text-xs h-9 gap-1.5 text-white ${
                  decision === 'APPROVED'
                    ? 'bg-emerald-600 hover:bg-emerald-700 focus-visible:ring-emerald-600'
                    : 'bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-600'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <RotateCw className="w-3.5 h-3.5 animate-spin" />
                    Recording...
                  </>
                ) : decision === 'APPROVED' ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Confirm Approval
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    Confirm Rejection
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* HoD Query Reply Dialog */}
        <Dialog
          open={Boolean(replyTarget)}
          onOpenChange={(open) => {
            if (!open && !replyMutation.isPending) {
              setReplyTarget(null)
              setReplyError('')
            }
          }}
        >
          <DialogContent className="sm:max-w-lg bg-white">
            <DialogHeader>
              <DialogTitle>Reply to Head of Department</DialogTitle>
              <DialogDescription>
                {replyTarget
                  ? `Regarding ${replyTarget.student_name} (${replyTarget.registration_number})${replyTarget.office_name ? ` — ${replyTarget.office_name}` : ''}`
                  : ''}
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleReplySubmit} className="space-y-4">
              {replyTarget && (
                <div className="rounded-md border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-1">
                  <span className="font-semibold text-amber-950 block">Question from HoD</span>
                  <p className="text-zinc-800">{replyTarget.message}</p>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="officer-query-reply">Your reply</Label>
                  <span className="text-xs text-muted-foreground">
                    {replyMessage.trim().length} / 500 (min 5)
                  </span>
                </div>
                <Textarea
                  id="officer-query-reply"
                  rows={4}
                  maxLength={500}
                  value={replyMessage}
                  onChange={(e) => {
                    setReplyMessage(e.target.value)
                    if (replyError) setReplyError('')
                  }}
                  placeholder="Explain the status or what step the office is waiting on..."
                />
              </div>

              {replyError && (
                <p className="text-xs text-red-600 font-medium">{replyError}</p>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setReplyTarget(null)}
                  disabled={replyMutation.isPending}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={replyMutation.isPending}>
                  {replyMutation.isPending ? 'Sending...' : 'Send reply'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Bulk Approve Confirmation Dialog */}
        <Dialog
          open={bulkConfirmOpen}
          onOpenChange={(open) => {
            if (!open && !bulkApproveMutation.isPending) setBulkConfirmOpen(false)
          }}
        >
          <DialogContent className="sm:max-w-lg bg-white">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-700" />
                Confirm Bulk Office Approval
              </DialogTitle>
              <DialogDescription>
                Approve {selectedCount} selected pending office clearance{selectedCount === 1 ? '' : 's'}. Reject each student separately so they get clear remarks.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-1 text-xs">
              <div className="rounded-md border border-amber-200 bg-amber-50/80 p-3 text-amber-950 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">Approvals cannot be undone.</p>
                  <p className="text-[11px] text-amber-900">
                    Any open or answered questions from your Head of Department on these approvals will close automatically when approved.
                  </p>
                </div>
              </div>

              {(hasMultipleOffices || officeBreakdown.length > 1) && (
                <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 space-y-1.5">
                  <span className="font-semibold text-zinc-800 block">Breakdown by office</span>
                  <ul className="space-y-1">
                    {officeBreakdown.map(([office, count]) => (
                      <li key={office} className="flex items-center justify-between text-zinc-700">
                        <span className="truncate pr-3">{office}</span>
                        <span className="font-mono font-semibold text-zinc-900">{count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="officer-bulk-remark">Common remark (optional)</Label>
                  <span className="text-[11px] text-muted-foreground">
                    {bulkRemarks.trim().length} / 500
                  </span>
                </div>
                <Textarea
                  id="officer-bulk-remark"
                  rows={3}
                  maxLength={500}
                  value={bulkRemarks}
                  onChange={(e) => setBulkRemarks(e.target.value)}
                  placeholder="Optional clearance note applied to all approved items..."
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-md border border-zinc-200 p-3 cursor-pointer select-none bg-zinc-50/50">
                <input
                  type="checkbox"
                  checked={bulkReviewedTick}
                  onChange={(e) => setBulkReviewedTick(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 accent-zinc-900"
                />
                <span className="text-xs font-medium text-zinc-800">
                  I have reviewed these requests
                </span>
              </label>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBulkConfirmOpen(false)}
                disabled={bulkApproveMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!bulkReviewedTick || bulkApproveMutation.isPending}
                onClick={() => {
                  if (bulkRemarks.trim().length > 500) {
                    toast.error('Remark cannot exceed 500 characters.')
                    return
                  }
                  bulkApproveMutation.mutate({
                    approvalIds: Array.from(selectedMap.keys()),
                    remarks: bulkRemarks.trim() || null,
                  })
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {bulkApproveMutation.isPending
                  ? 'Approving...'
                  : `Approve ${selectedCount} item${selectedCount === 1 ? '' : 's'}`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Bulk Result Dialog */}
        <Dialog open={Boolean(bulkResult)} onOpenChange={(open) => !open && setBulkResult(null)}>
          <DialogContent className="sm:max-w-lg bg-white">
            <DialogHeader>
              <DialogTitle>Bulk Office Approval Result</DialogTitle>
              <DialogDescription>
                Summary of batch #{bulkResult?.batch_id || '—'}
              </DialogDescription>
            </DialogHeader>

            {bulkResult && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-center">
                    <span className="block text-[11px] text-zinc-500">Requested</span>
                    <span className="text-lg font-bold text-zinc-900">{bulkResult.requested}</span>
                  </div>
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-center">
                    <span className="block text-[11px] text-emerald-700">Approved</span>
                    <span className="text-lg font-bold text-emerald-800">{bulkResult.approved}</span>
                  </div>
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-center">
                    <span className="block text-[11px] text-amber-700">Skipped</span>
                    <span className="text-lg font-bold text-amber-800">{bulkResult.skipped}</span>
                  </div>
                </div>

                {bulkResult.skipped > 0 && (
                  <div className="space-y-1.5">
                    <span className="font-semibold text-zinc-900 block">Skipped items</span>
                    <div className="max-h-56 overflow-y-auto rounded-md border border-zinc-200">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-zinc-50">
                            <TableHead>Student / Office</TableHead>
                            <TableHead>Reason</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(bulkResult.results || [])
                            .filter((r) => String(r.outcome || '').toUpperCase() !== 'APPROVED')
                            .map((r) => {
                              const snap = bulkResult.selectionSnapshot?.get(r.approval_id)
                              return (
                                <TableRow key={r.approval_id}>
                                  <TableCell>
                                    {snap ? (
                                      <div>
                                        <span className="font-medium block text-zinc-900">{snap.student_name}</span>
                                        <span className="font-mono text-[11px] text-zinc-500">
                                          {snap.registration_number} · {snap.department_name}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="font-mono">Approval #{r.approval_id}</span>
                                    )}
                                  </TableCell>
                                  <TableCell className="text-zinc-700">
                                    {r.reason || r.outcome || 'Unavailable'}
                                  </TableCell>
                                </TableRow>
                              )
                            })}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}
              </div>
            )}

            <DialogFooter>
              <Button type="button" onClick={() => setBulkResult(null)}>
                Done
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </AppShell>
  )
}

export default OfficerQueuePage
