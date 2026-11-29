import api from '@/lib/axios'

export const hodApi = {
  /**
   * Get paginated clearance requests waiting in HOD_REVIEW for HoD's academic department
   */
  async getQueue({ programmeId, departmentId, search, page = 1, pageSize = 50 } = {}) {
    const params = { page, page_size: pageSize }
    if (programmeId !== undefined && programmeId !== null && programmeId !== 'ALL') {
      params.programme_id = Number(programmeId)
    }
    if (departmentId !== undefined && departmentId !== null && departmentId !== 'ALL') {
      params.department_id = Number(departmentId)
    }
    if (search?.trim()) {
      params.search = search.trim()
    }
    const response = await api.get('/hod/queue', { params })
    return response.data
  },

  /**
   * Get SLA monitor summary, office stats, and pending requests for HoD's academic departments
   */
  async getMonitor({
    programmeId,
    departmentId,
    officeId,
    overdueOnly,
    statuses,
    search,
    page = 1,
    pageSize = 50,
  } = {}) {
    const searchParams = new URLSearchParams()
    searchParams.set('page', String(page))
    searchParams.set('page_size', String(pageSize))
    if (programmeId !== undefined && programmeId !== null && programmeId !== 'ALL') {
      searchParams.set('programme_id', String(Number(programmeId)))
    }
    if (departmentId !== undefined && departmentId !== null && departmentId !== 'ALL') {
      searchParams.set('department_id', String(Number(departmentId)))
    }
    if (officeId !== undefined && officeId !== null && officeId !== 'ALL') {
      searchParams.set('office_id', String(Number(officeId)))
    }
    if (overdueOnly) {
      searchParams.set('overdue_only', 'true')
    }
    if (Array.isArray(statuses)) {
      statuses.forEach((st) => {
        if (st) searchParams.append('status', st)
      })
    } else if (statuses && statuses !== 'ALL') {
      searchParams.append('status', statuses)
    }
    if (search?.trim()) {
      searchParams.set('search', search.trim())
    }
    const response = await api.get('/hod/monitor', { params: searchParams })
    return response.data
  },

  /**
   * Get chronological lifecycle timeline for a request in HoD's academic departments
   * @param {number} requestId
   */
  async getRequestTimeline(requestId) {
    const response = await api.get(`/hod/requests/${requestId}/timeline`)
    return response.data
  },

  /**
   * Send a pending-clearance query to a PENDING office approval
   * @param {number} approvalId
   * @param {{ message: string }} data
   */
  async createQuery(approvalId, { message }) {
    const response = await api.post(`/hod/approvals/${approvalId}/queries`, {
      message: message.trim(),
    })
    return response.data
  },

  /**
   * List queries raised by HoD across their academic departments
   */
  async getQueries({ status, page = 1, pageSize = 50 } = {}) {
    const params = { page, page_size: pageSize }
    if (status && status !== 'ALL') {
      params.status = status
    }
    const response = await api.get('/hod/queries', { params })
    return response.data
  },

  /**
   * Bulk-approve up to 200 clearance requests in HOD_REVIEW
   * @param {{ requestIds: number[], remarks?: string | null }} data
   */
  async bulkApproveRequests({ requestIds, remarks }) {
    const response = await api.post('/hod/requests/bulk-decision', {
      request_ids: requestIds,
      decision: 'APPROVED',
      remarks: remarks?.trim() || null,
    })
    return response.data
  },

  /**
   * Get full student clearance dossier and all department sign-offs
   * @param {number} requestId
   */
  async getRequestDetail(requestId) {
    const response = await api.get(`/hod/requests/${requestId}`)
    return response.data
  },

  /**
   * HoD adds an assigned office to student clearance request
   * @param {number} requestId
   * @param {Object} data
   * @param {number} data.departmentId
   * @param {string} data.reason
   */
  async addDepartment(requestId, { departmentId, reason }) {
    const response = await api.post(`/hod/requests/${requestId}/add-department`, {
      department_id: Number(departmentId),
      reason: reason.trim(),
    })
    return response.data
  },

  /**
   * Submit final HoD decision (APPROVED: CLEARED + Cert; REJECTED: ACTION_NEEDED)
   * @param {number} requestId
   * @param {Object} data
   * @param {'APPROVED' | 'REJECTED'} data.decision
   * @param {string} [data.remarks] - mandatory on rejection
   */
  async submitDecision(requestId, { decision, remarks }) {
    const response = await api.post(`/hod/requests/${requestId}/decision`, {
      decision,
      remarks: remarks?.trim() || null,
    })
    return response.data
  },
}
