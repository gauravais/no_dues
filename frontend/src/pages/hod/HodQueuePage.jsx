import { useState, useMemo, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { hodApi } from '@/api/hod'
import { useAuth } from '@/auth/AuthContext'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { AppShell } from '@/components/AppShell'
import { DataTable } from '@/components/DataTable'
import { StatusBadge } from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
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
  GraduationCap,
  RotateCw,
  Clock,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  AlertTriangle,
  Building2,
  Search,
  CheckCircle2,
  ListChecks,
} from 'lucide-react'
import { formatDateTimeIST, formatDurationHours, computeHoursSince } from '@/lib/time'

const MAX_BULK_SELECT = 200

export function HodQueuePage() {
  useDocumentTitle('HoD Review Queue')
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [selectedDeptId, setSelectedDeptId] = useState('ALL')
  const [selectedProgrammeId, setSelectedProgrammeId] = useState('ALL')
  const [searchTerm, setSearchTerm] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [pageIndex, setPageIndex] = useState(0)
  const [pageSize, setPageSize] = useState(25)

  // Bulk selection state: Map<request_id, itemMetadata>
  const [selectedMap, setSelectedMap] = useState(() => new Map())
  const [cappedAt200, setCappedAt200] = useState(false)
  const [isSelectingAllMatching, setIsSelectingAllMatching] = useState(false)

  // Bulk confirm & result modal state
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [bulkRemarks, setBulkRemarks] = useState('')
  const [reviewConfirmed, setReviewConfirmed] = useState(false)
  const [bulkResult, setBulkResult] = useState(null)

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm)
      setPageIndex(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchTerm])

  const academicDepts = useMemo(() => {
    return (user?.departments || []).filter((d) => d.kind === 'academic')
  }, [user])

  const hasMultipleAcademic = academicDepts.length > 1
  const departmentName = user?.department_name || academicDepts[0]?.name || 'Academic Department'

  // Fetch paginated HoD Review Queue
  const {
    data: queueData,
    isLoading,
    isError,
    error,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: [
      'hod',
      'queue',
      {
        programmeId: selectedProgrammeId,
        departmentId: selectedDeptId,
        search: debouncedSearch,
        page: pageIndex + 1,
        pageSize,
      },
    ],
    queryFn: () =>
      hodApi.getQueue({
        programmeId: selectedProgrammeId,
        departmentId: selectedDeptId,
        search: debouncedSearch,
        page: pageIndex + 1,
        pageSize,
      }),
    placeholderData: (prev) => prev,
  })

  const items = useMemo(() => queueData?.items || [], [queueData?.items])
  const totalItems = queueData?.total ?? 0
  const programmeOptions = useMemo(
    () => queueData?.programme_options || [],
    [queueData?.programme_options]
  )

  const selectedCount = selectedMap.size

  const allCurrentPageSelected = useMemo(() => {
    if (items.length === 0) return false
    return items.every((it) => selectedMap.has(it.request_id))
  }, [items, selectedMap])

  const toggleItem = (item) => {
    setCappedAt200(false)
    setSelectedMap((prev) => {
      const next = new Map(prev)
      if (next.has(item.request_id)) {
        next.delete(item.request_id)
      } else {
        if (next.size >= MAX_BULK_SELECT) {
          toast.warning(`You can select at most ${MAX_BULK_SELECT} requests at once.`)
          return prev
        }
        next.set(item.request_id, item)
      }
      return next
    })
  }

  const toggleCurrentPage = () => {
    setCappedAt200(false)
    setSelectedMap((prev) => {
      const next = new Map(prev)
      if (allCurrentPageSelected) {
        items.forEach((it) => next.delete(it.request_id))
      } else {
        for (const it of items) {
          if (!next.has(it.request_id)) {
            if (next.size >= MAX_BULK_SELECT) {
              toast.warning(`Selection capped at ${MAX_BULK_SELECT} requests.`)
              break
            }
            next.set(it.request_id, it)
          }
        }
      }
      return next
    })
  }

  const handleSelectAllMatching = async () => {
    setIsSelectingAllMatching(true)
    try {
      const res = await hodApi.getQueue({
        programmeId: selectedProgrammeId,
        departmentId: selectedDeptId,
        search: debouncedSearch,
        page: 1,
        pageSize: MAX_BULK_SELECT,
      })
      const matchingItems = res?.items || []
      const next = new Map()
      matchingItems.slice(0, MAX_BULK_SELECT).forEach((it) => {
        next.set(it.request_id, it)
      })
      setSelectedMap(next)
      setCappedAt200((res?.total || matchingItems.length) > MAX_BULK_SELECT)
    } catch {
      toast.error('Unable to load all matching requests.')
    } finally {
      setIsSelectingAllMatching(false)
    }
  }

  const clearSelection = () => {
    setSelectedMap(new Map())
    setCappedAt200(false)
  }

  const courseBreakdown = useMemo(() => {
    const counts = new Map()
    selectedMap.forEach((it) => {
      const name = it.programme_name || 'Unknown Course'
      counts.set(name, (counts.get(name) || 0) + 1)
    })
    return Array.from(counts.entries())
  }, [selectedMap])

  const bulkApproveMutation = useMutation({
    mutationFn: ({ requestIds, remarks }) =>
      hodApi.bulkApproveRequests({ requestIds, remarks }),
    onSuccess: (result) => {
      setConfirmOpen(false)
      setBulkRemarks('')
      setReviewConfirmed(false)
      setBulkResult({
        ...result,
        selectionSnapshot: new Map(selectedMap),
      })
      clearSelection()
      queryClient.invalidateQueries({ queryKey: ['hod', 'queue'] })
      queryClient.invalidateQueries({ queryKey: ['hod-monitor'] })
      if (result.skipped === 0) {
        toast.success(
          `Approved ${result.approved} clearance ${result.approved === 1 ? 'request' : 'requests'}.`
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

  const handleOpenConfirm = () => {
    setBulkRemarks('')
    setReviewConfirmed(false)
    setConfirmOpen(true)
  }

  const handleExecuteBulkApprove = () => {
    if (!reviewConfirmed || selectedCount === 0) return
    if (bulkRemarks.trim().length > 500) {
      toast.error('Remark cannot exceed 500 characters.')
      return
    }
    bulkApproveMutation.mutate({
      requestIds: Array.from(selectedMap.keys()),
      remarks: bulkRemarks.trim() || null,
    })
  }

  const columns = useMemo(
    () => [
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
          const checked = selectedMap.has(item.request_id)
          return (
            <input
              type="checkbox"
              aria-label={`Select ${item.student_name}`}
              checked={checked}
              onChange={() => toggleItem(item)}
              className="h-4 w-4 rounded border-zinc-300 accent-zinc-900 cursor-pointer"
            />
          )
        },
      },
      {
        id: 'student',
        header: 'Student',
        cell: ({ row }) => {
          const item = row.original
          return (
            <div>
              <span className="font-semibold text-zinc-900 block text-xs sm:text-sm">
                {item.student_name}
              </span>
              <span className="font-mono text-[11px] text-zinc-500">
                {item.registration_number}
              </span>
            </div>
          )
        },
      },
      {
        accessorKey: 'programme_name',
        header: 'Course',
        cell: ({ row }) => (
          <span className="text-xs text-zinc-700 max-w-[280px] line-clamp-2">
            {row.original.programme_name}
          </span>
        ),
      },
      {
        accessorKey: 'submitted_at',
        header: 'Submitted (IST)',
        cell: ({ row }) => {
          const dateStr = row.original.submitted_at
          if (!dateStr) return <span className="text-zinc-400">—</span>
          const age = computeHoursSince(dateStr)
          return (
            <div className="text-xs text-zinc-700">
              <span>{formatDateTimeIST(dateStr)}</span>
              {age != null && (
                <span className="block text-[11px] text-zinc-400">
                  {formatDurationHours(age)} ago
                </span>
              )}
            </div>
          )
        },
      },
      {
        id: 'status',
        header: 'Workflow Stage',
        cell: () => <StatusBadge status="HOD_REVIEW" />,
      },
      {
        id: 'actions',
        header: 'Action',
        cell: ({ row }) => {
          const item = row.original
          return (
            <Button
              size="sm"
              onClick={() => navigate(`/hod/requests/${item.request_id}`)}
              className="h-8 px-3 text-xs gap-1.5 bg-zinc-950 text-white hover:bg-zinc-800"
            >
              Review Dossier
              <ArrowRight className="w-3 h-3" />
            </Button>
          )
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navigate, allCurrentPageSelected, selectedMap, items]
  )

  const renderMobileCard = (item) => {
    const checked = selectedMap.has(item.request_id)
    return (
      <div className="p-4 rounded-xl border border-border bg-white shadow-2xs space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <input
              type="checkbox"
              aria-label={`Select ${item.student_name}`}
              checked={checked}
              onChange={() => toggleItem(item)}
              className="mt-1 h-4 w-4 rounded border-zinc-300 accent-zinc-900 cursor-pointer"
            />
            <div>
              <span className="font-semibold text-zinc-900 block text-sm">
                {item.student_name}
              </span>
              <span className="font-mono text-xs text-zinc-500">
                {item.registration_number}
              </span>
            </div>
          </div>
          <StatusBadge status="HOD_REVIEW" />
        </div>

        <div className="text-xs text-zinc-600">{item.programme_name}</div>

        <div className="flex items-center justify-between text-xs text-zinc-500 pt-1 border-t border-zinc-100">
          <span className="flex items-center gap-1 text-[11px]">
            <Clock className="w-3 h-3 text-zinc-400" />
            {formatDateTimeIST(item.submitted_at)}
          </span>
        </div>

        <Button
          size="sm"
          onClick={() => navigate(`/hod/requests/${item.request_id}`)}
          className="w-full mt-2 h-8 text-xs gap-1.5 bg-zinc-950 text-white hover:bg-zinc-800"
        >
          Inspect Full Dossier
          <ArrowRight className="w-3 h-3" />
        </Button>
      </div>
    )
  }

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto space-y-6 pb-20">
        {/* Header */}
        <div className="nd-work-pagehead flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-6">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <div className="w-8 h-8 rounded-lg bg-zinc-100 border border-border flex items-center justify-center text-zinc-900">
                <GraduationCap className="w-4 h-4" />
              </div>
              <h1 className="font-heading text-2xl sm:text-3xl font-normal tracking-tight text-zinc-950">
                Chairperson Review Queue
              </h1>
              {isRefetching && (
                <RotateCw className="w-4 h-4 text-zinc-400 animate-spin" />
              )}
            </div>
            <p className="text-xs sm:text-sm text-zinc-500">
              {hasMultipleAcademic ? (
                <>
                  Covering <span className="font-semibold text-zinc-900">{academicDepts.length} Academic Departments</span> • Final authority for student certificate issuance.
                </>
              ) : (
                <>
                  Covering Academic Department:{' '}
                  <span className="font-semibold text-zinc-900">{departmentName}</span> • Final authority for student certificate issuance.
                </>
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/hod/monitor')}
              className="text-xs gap-1.5 h-8 border-border bg-white hover:bg-zinc-100"
            >
              <Clock className="w-3.5 h-3.5" />
              SLA Monitor
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                refetch()
                toast.info('HoD queue updated.')
              }}
              className="text-xs gap-1.5 h-8 border-border bg-white hover:bg-zinc-100"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        {/* API Error State */}
        {isError && (
          <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-destructive">
            <div className="flex items-center gap-2 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Failed to load Chairperson review queue: {error?.response?.data?.detail || error?.message || 'Server connection error'}</span>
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

        {/* Guidance Banner */}
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 flex items-start gap-3 text-xs text-zinc-600">
          <ShieldCheck className="w-4 h-4 text-zinc-900 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <span className="font-semibold text-zinc-900 block">Final Departmental Clearance Protocol</span>
            <p className="leading-relaxed text-[11px] text-zinc-500">
              Only students approved by all applicable service offices appear here. You can review dossiers one by one or select multiple reviewed requests for bulk approval. Rejections must still be done individually with clear remarks.
            </p>
          </div>
        </div>

        {/* Filters Toolbar */}
        <div className="nd-work-toolbar flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3 rounded-xl border border-border bg-zinc-50/60">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <Input
                type="text"
                placeholder="Search student or reg no..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-9 h-9 text-xs bg-white"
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

            {hasMultipleAcademic && (
              <Select
                value={selectedDeptId}
                onValueChange={(val) => {
                  setSelectedDeptId(val)
                  setPageIndex(0)
                  clearSelection()
                }}
              >
                <SelectTrigger className="w-full sm:w-64 h-9 text-xs bg-white">
                  <Building2 className="w-3.5 h-3.5 mr-1.5 text-zinc-500 shrink-0" />
                  <SelectValue placeholder="All academic departments" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All academic departments</SelectItem>
                  {academicDepts.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-zinc-600">
            <span>Rows per page:</span>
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

        {/* Select-all controls banner */}
        {items.length > 0 && (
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
                    ? 'Selecting matching requests...'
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
            {selectedCount > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                className="text-zinc-500 hover:text-zinc-900"
              >
                Clear selection ({selectedCount})
              </button>
            )}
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
          renderMobileCard={renderMobileCard}
          emptyTitle="Review queue is clear"
          emptyDescription={`There are currently no clearance dossiers awaiting Chairperson review matching these filters in ${departmentName}.`}
        />
      </div>

      {/* Sticky Bulk Action Bar */}
      {selectedCount > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-900 bg-zinc-950 px-4 py-3 text-white shadow-lg">
            <div className="flex items-center gap-2.5 text-sm">
              <ListChecks className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="font-semibold">
                {selectedCount} request{selectedCount === 1 ? '' : 's'} selected
              </span>
              {cappedAt200 && (
                <span className="text-[11px] text-amber-300">(First 200 max)</span>
              )}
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
                onClick={handleOpenConfirm}
                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold gap-1.5"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Approve selected ({selectedCount})
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Approve Confirmation Dialog */}
      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open && !bulkApproveMutation.isPending) setConfirmOpen(false)
        }}
      >
        <DialogContent className="sm:max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-700" />
              Confirm Bulk Clearance Approval
            </DialogTitle>
            <DialogDescription>
              You are about to grant final HoD clearance and issue certificates for {selectedCount} selected student request{selectedCount === 1 ? '' : 's'}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 text-xs">
            <div className="rounded-md border border-amber-200 bg-amber-50/80 p-3 text-amber-950 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">Approvals cannot be undone.</p>
                <p className="text-[11px] text-amber-900">
                  Each approved student moves to CLEARED and enters Accounts verification for deposit refund. Rejections must be performed individually.
                </p>
              </div>
            </div>

            {courseBreakdown.length > 0 && (
              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3 space-y-1.5">
                <span className="font-semibold text-zinc-800 block">Breakdown by course</span>
                <ul className="space-y-1">
                  {courseBreakdown.map(([course, count]) => (
                    <li key={course} className="flex items-center justify-between text-zinc-700">
                      <span className="truncate pr-3">{course}</span>
                      <span className="font-mono font-semibold text-zinc-900">{count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="hod-bulk-remark">Common remark (optional)</Label>
                <span className="text-[11px] text-muted-foreground">
                  {bulkRemarks.trim().length} / 500
                </span>
              </div>
              <Textarea
                id="hod-bulk-remark"
                rows={3}
                maxLength={500}
                value={bulkRemarks}
                onChange={(e) => setBulkRemarks(e.target.value)}
                placeholder="Optional final clearance note applied to all approved requests..."
              />
            </div>

            <label className="flex items-start gap-2.5 rounded-md border border-zinc-200 p-3 cursor-pointer select-none bg-zinc-50/50">
              <input
                type="checkbox"
                checked={reviewConfirmed}
                onChange={(e) => setReviewConfirmed(e.target.checked)}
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
              onClick={() => setConfirmOpen(false)}
              disabled={bulkApproveMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!reviewConfirmed || bulkApproveMutation.isPending}
              onClick={handleExecuteBulkApprove}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {bulkApproveMutation.isPending
                ? 'Approving...'
                : `Approve ${selectedCount} request${selectedCount === 1 ? '' : 's'}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Result Dialog */}
      <Dialog open={Boolean(bulkResult)} onOpenChange={(open) => !open && setBulkResult(null)}>
        <DialogContent className="sm:max-w-lg bg-white">
          <DialogHeader>
            <DialogTitle>Bulk Approval Result</DialogTitle>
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
                  <span className="font-semibold text-zinc-900 block">Skipped requests</span>
                  <div className="max-h-56 overflow-y-auto rounded-md border border-zinc-200">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-zinc-50">
                          <TableHead>Student / Request</TableHead>
                          <TableHead>Reason</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(bulkResult.results || [])
                          .filter((r) => String(r.outcome || '').toUpperCase() !== 'APPROVED')
                          .map((r) => {
                            const snap = bulkResult.selectionSnapshot?.get(r.request_id)
                            return (
                              <TableRow key={r.request_id}>
                                <TableCell>
                                  {snap ? (
                                    <div>
                                      <span className="font-medium block text-zinc-900">{snap.student_name}</span>
                                      <span className="font-mono text-[11px] text-zinc-500">{snap.registration_number}</span>
                                    </div>
                                  ) : (
                                    <span className="font-mono">Request #{r.request_id}</span>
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
    </AppShell>
  )
}

export default HodQueuePage
