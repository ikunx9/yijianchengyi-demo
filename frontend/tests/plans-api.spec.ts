import { afterEach, describe, expect, it, vi } from 'vitest'
import { ensureSession, getSessionScope, invalidateSession } from '../src/api/client'
import { plans, type PlanView } from '../src/api/plans'
import { projects, type FromPlanResult } from '../src/api/projects'

const plan: PlanView = {
  id: 'plan-1', revision: 2, status: 'needs_confirmation',
  rawText: '标题：软件工程讲座\n时间：2026年12月9日\n地点：广楼204\n主办方：软件学院',
  scenario: 'article_image', style: 'modern', pageCount: 1,
  outline: [{ title: '软件工程讲座', body: '介绍软件架构。' }],
  plan: {
    title: '软件工程讲座', theme: { scenario: 'article_image', style: 'modern' },
    pages: [{ index: 0, kind: 'cover', title: '软件工程讲座', body: '介绍软件架构。', templateId: 'article-image-modern-v2' }],
    facts: [{ id: 'organizer', kind: 'person', value: '软件学院' }], warnings: [],
  },
  missing: [], questions: [], analysisMode: 'mock', confirmedRevision: null,
  createdAt: '2026-12-09T10:00:00Z', updatedAt: '2026-12-09T10:00:01Z', lastError: null,
}

function fromPlanResult(created: boolean): FromPlanResult {
  return {
    created,
    project: {
      id: 'project-1', scenario: 'article_image', title: '软件工程讲座', revision: 1,
      source: { planId: plan.id, planRevision: plan.revision, analysisMode: 'mock' },
      createdAt: plan.createdAt, updatedAt: plan.updatedAt, pages: [],
      summary: { total: 0, fresh: 0, rendering: 0, failed: 0, needsConfirmation: 0, exportable: false },
    },
    render: { projectId: 'project-1', queued: [], skipped: [], failed: [] },
  }
}

const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  invalidateSession()
})

describe('整套规划 API', () => {
  it('lists complete camelCase plan views and encodes a detail identifier as one path segment', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(response({ items: [plan] })).mockResolvedValueOnce(response(plan))
    vi.stubGlobal('fetch', fetch)
    expect(await plans.list()).toEqual({ items: [plan] })
    expect(await plans.detail('plan/a ?#中')).toEqual(plan)
    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      '/api/v2/plans', `/api/v2/plans/${encodeURIComponent('plan/a ?#中')}`,
    ])
    expect(fetch.mock.calls[1][1]).toMatchObject({ credentials: 'same-origin' })
  })

  it('sends the selected deck configuration without client-side content rewriting', async () => {
    const fetch = vi.fn().mockResolvedValue(response(plan, 201))
    vi.stubGlobal('fetch', fetch)
    const input = { rawText: plan.rawText, scenario: 'article_image' as const, style: 'modern' as const, pageCount: 6 }
    expect(await plans.create(input)).toEqual(plan)
    expect(fetch).toHaveBeenCalledWith('/api/v2/plans', expect.objectContaining({
      method: 'POST', body: JSON.stringify(input), credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
    }))
  })

  it('patches outline and page count against the exact saved revision', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ ...plan, revision: 3, status: 'draft', plan: null }))
    vi.stubGlobal('fetch', fetch)
    const patch = { expectedRevision: 2, outline: [{ title: '新的标题', body: '保留原文段落。' }], pageCount: 1 }
    await plans.patch('a/b', patch)
    expect(fetch).toHaveBeenCalledWith('/api/v2/plans/a%2Fb', expect.objectContaining({
      method: 'PATCH', body: JSON.stringify(patch),
    }))
  })

  it('passes the generate revision and AbortSignal through to the request', async () => {
    const fetch = vi.fn().mockResolvedValue(response(plan))
    vi.stubGlobal('fetch', fetch)
    const controller = new AbortController()
    await plans.generate('a/b', 7, controller.signal)
    expect(fetch).toHaveBeenCalledWith('/api/v2/plans/a%2Fb/generate', expect.objectContaining({
      method: 'POST', body: '{"expectedRevision":7}', signal: controller.signal,
    }))
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps a cancelled generation cancelled instead of silently retrying it', async () => {
    const cancelled = new DOMException('取消', 'AbortError')
    const fetch = vi.fn().mockRejectedValue(cancelled)
    vi.stubGlobal('fetch', fetch)
    await expect(plans.generate('plan-1', 2, new AbortController().signal)).rejects.toBe(cancelled)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('confirms the actual fact ids, including organizer, rather than substituting fact kinds', async () => {
    const fetch = vi.fn().mockResolvedValue(response({ ...plan, status: 'confirmed', confirmedRevision: 2 }))
    vi.stubGlobal('fetch', fetch)
    await plans.confirm('plan/1', 2, ['time', 'location', 'organizer', 'person-2'])
    expect(fetch).toHaveBeenCalledWith('/api/v2/plans/plan%2F1/confirm', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ expectedRevision: 2, confirmedFactIds: ['time', 'location', 'organizer', 'person-2'] }),
    }))
  })

  it('preserves revision conflicts so the wizard can reload instead of overwriting another revision', async () => {
    const fetch = vi.fn().mockResolvedValue(response({
      error: { code: 'PLAN_REVISION_CONFLICT', message: '规划已变化', details: { currentRevision: 9 } }, requestId: 'plan-conflict',
    }, 409))
    vi.stubGlobal('fetch', fetch)
    await expect(plans.generate('plan-1', 2)).rejects.toMatchObject({
      status: 409, code: 'PLAN_REVISION_CONFLICT', details: { currentRevision: 9 }, requestId: 'plan-conflict',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['create', () => plans.create({ rawText: '讲座资料', scenario: 'article_image' })],
    ['patch', () => plans.patch('plan-1', { expectedRevision: 2, pageCount: 6 })],
    ['generate', () => plans.generate('plan-1', 2)],
    ['confirm', () => plans.confirm('plan-1', 2, ['organizer'])],
    ['fromPlan', () => projects.fromPlan('plan-1', 2)],
  ] as const)('does not automatically retry %s after a network failure', async (_name, action) => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetch)
    await expect(action()).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('uses the identical plan and confirmed revision for an explicit from-plan retry', async () => {
    const first = fromPlanResult(true)
    const repeated = fromPlanResult(false)
    const fetch = vi.fn().mockResolvedValueOnce(response(first, 201)).mockResolvedValueOnce(response(repeated))
    vi.stubGlobal('fetch', fetch)
    expect(await projects.fromPlan(plan.id, 2)).toEqual(first)
    expect(await projects.fromPlan(plan.id, 2)).toEqual(repeated)
    expect(fetch).toHaveBeenCalledTimes(2)
    for (const call of fetch.mock.calls) {
      expect(call[0]).toBe('/api/v2/projects/from-plan')
      expect(call[1]).toMatchObject({ method: 'POST', body: '{"planId":"plan-1","expectedRevision":2}', credentials: 'same-origin' })
      expect(call[1].headers).not.toHaveProperty('Idempotency-Key')
    }
    expect(repeated.project.id).toBe(first.project.id)
    expect(repeated.project.source).toEqual({ planId: plan.id, planRevision: 2, analysisMode: 'mock' })
  })
})

describe('多页 PDF/PPTX 下载', () => {
  it.each([
    ['pdf', 'json'], ['pdf', 'html'], ['pptx', 'json'], ['pptx', 'html'],
  ] as const)('clears the cached session after a %s export returns a %s 401 without retrying the download', async (format, bodyFormat) => {
    const expired = bodyFormat === 'json'
      ? response({ error: { code: 'SESSION_REQUIRED', message: '会话已过期', details: { reconnect: true } }, requestId: 'export-expired' }, 401)
      : new Response('<html>会话已过期</html>', { status: 401 })
    const session = { expiresAt: '2026-12-16T10:00:00Z' }
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(session), { headers: { 'X-Session-Scope': 'export_scope_A' } }))
      .mockResolvedValueOnce(expired)
      .mockResolvedValueOnce(new Response(JSON.stringify(session), { headers: { 'X-Session-Scope': 'export_scope_B' } }))
    const createObjectURL = vi.fn()
    const blob = vi.spyOn(expired, 'blob')
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL: vi.fn() })
    const initialSession = ensureSession()
    await expect(initialSession).resolves.toEqual(session)
    expect(getSessionScope()).toBe('export_scope_A')
    expect(ensureSession()).toBe(initialSession)
    expect(fetch).toHaveBeenCalledTimes(1)

    await expect(format === 'pdf'
      ? projects.exportPdf('project/a', 5, '演示')
      : projects.exportPptx('project/a', 5, '演示')).rejects.toMatchObject(bodyFormat === 'json'
      ? { status: 401, code: 'SESSION_REQUIRED', message: '会话已过期', details: { reconnect: true }, requestId: 'export-expired' }
      : { status: 401, code: 'EXPORT_FAILED', message: '导出未能完成，请重试。' })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(blob).not.toHaveBeenCalled()
    expect(createObjectURL).not.toHaveBeenCalled()
    expect(click).not.toHaveBeenCalled()
    expect(getSessionScope()).toBe('')

    const renewedSession = ensureSession()
    expect(renewedSession).not.toBe(initialSession)
    await expect(renewedSession).resolves.toEqual(session)
    expect(getSessionScope()).toBe('export_scope_B')
    expect(ensureSession()).toBe(renewedSession)
    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      '/api/session',
      `/api/v2/projects/project%2Fa/export?expectedRevision=5${format === 'pptx' ? '&format=pptx' : ''}`,
      '/api/session',
    ])
    expect(fetch.mock.calls[2][1]).toMatchObject({ method: 'POST', credentials: 'same-origin' })
  })

  it.each(['pdf', 'pptx'] as const)('keeps the cached session after a non-401 %s export failure', async format => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { headers: { 'X-Session-Scope': 'export_scope_A' } }))
      .mockResolvedValueOnce(response({
        error: { code: 'PREVIEW_STALE', message: '部分页面需要重新生成', details: { taskIds: ['page-2'] } }, requestId: 'export-stale',
      }, 409))
    vi.stubGlobal('fetch', fetch)
    const initialSession = ensureSession()
    await initialSession
    await expect(format === 'pdf'
      ? projects.exportPdf('project-1', 5, '演示')
      : projects.exportPptx('project-1', 5, '演示')).rejects.toMatchObject({
      status: 409, code: 'PREVIEW_STALE', message: '部分页面需要重新生成', details: { taskIds: ['page-2'] }, requestId: 'export-stale',
    })
    expect(getSessionScope()).toBe('export_scope_A')
    expect(ensureSession()).toBe(initialSession)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('preserves actionable PPTX export errors and sends the expected project revision', async () => {
    const fetch = vi.fn().mockResolvedValue(response({
      error: { code: 'PREVIEW_STALE', message: '部分页面需要重新生成', details: { taskIds: ['page-2'] } }, requestId: 'pptx-stale',
    }, 409))
    vi.stubGlobal('fetch', fetch)
    await expect(projects.exportPptx('project/a', 5, '演示')).rejects.toMatchObject({
      status: 409, code: 'PREVIEW_STALE', details: { taskIds: ['page-2'] }, requestId: 'pptx-stale',
    })
    expect(fetch).toHaveBeenCalledWith('/api/v2/projects/project%2Fa/export?expectedRevision=5&format=pptx', { credentials: 'same-origin' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('reports a non-JSON PPTX server failure without creating a fake successful download', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('<html>维护</html>', { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    await expect(projects.exportPptx('project-1', 1, '演示')).rejects.toMatchObject({ status: 503, code: 'EXPORT_FAILED' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps the project and asks for an explicit retry after a PPTX network failure', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    vi.stubGlobal('fetch', fetch)
    await expect(projects.exportPptx('project-1', 1, '演示')).rejects.toMatchObject({
      status: 0, code: 'NETWORK_ERROR', message: '下载连接中断，请检查网络后重试；项目已保留。',
    })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each(['pdf', 'pptx'] as const)('downloads %s with a safe filename and releases its blob URL', async format => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockResolvedValue(new Response(new Blob(['文件内容']), { headers: { 'X-Export-Pages': '6' } }))
    const createObjectURL = vi.fn().mockReturnValue('blob:project-export')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const downloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download)
    })
    const result = format === 'pdf'
      ? await projects.exportPdf('project/a', 4, '汇报/演示:稿')
      : await projects.exportPptx('project/a', 4, '汇报/演示:稿')
    expect(result).toEqual({ pages: 6 })
    expect(fetch).toHaveBeenCalledWith(
      `/api/v2/projects/project%2Fa/export?expectedRevision=4${format === 'pptx' ? '&format=pptx' : ''}`,
      { credentials: 'same-origin' },
    )
    expect(downloads).toEqual([`汇报演示稿-6页.${format}`])
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:project-export')
  })
})
