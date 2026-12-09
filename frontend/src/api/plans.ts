/** 整套规划 API；字段以后端 plans_v2.py / models/plans.py 的 camelCase 响应为准。 */
import { request } from './client'
import type { Scenario } from './projects'
import type { TemplateSummary } from './types'

export type PlanStyle = TemplateSummary['style']
export type PlanStatus = 'draft' | 'needs_input' | 'needs_confirmation' | 'confirmed'

export interface PlanFact {
  id: string
  kind: 'time' | 'location' | 'person' | 'amount' | 'contact'
  value: string
}

/** 大纲中的一页；数组顺序即页面顺序。 */
export interface PlanOutline {
  title: string
  body: string
}

export interface PlanDocument {
  title: string
  theme: { scenario: Scenario; style: PlanStyle | null }
  pages: {
    index: number
    kind: 'cover' | 'content' | 'closing'
    title: string
    body: string
    templateId: string
  }[]
  facts: PlanFact[]
  warnings: string[]
}

export interface PlanCreate {
  rawText: string
  scenario: Scenario
  style?: PlanStyle | null
  /** 1–10，省略时后端默认 6。 */
  pageCount?: number
}

export interface PlanPatch {
  expectedRevision: number
  rawText?: string
  outline?: PlanOutline[]
  style?: PlanStyle | null
  pageCount?: number
}

export interface PlanView {
  id: string
  revision: number
  status: PlanStatus
  rawText: string
  scenario: Scenario
  style: PlanStyle | null
  pageCount: number
  outline: PlanOutline[]
  plan: PlanDocument | null
  missing: string[]
  questions: { field: string; question: string }[]
  analysisMode: 'mock' | 'real' | null
  confirmedRevision: number | null
  createdAt: string
  updatedAt: string
  lastError: { code: string; message: string; details?: Record<string, unknown> } | null
}

const base = (id: string) => `/api/v2/plans/${encodeURIComponent(id)}`
const json = (body: unknown, method = 'POST') => ({ method, body: JSON.stringify(body) })

/** 写操作均只发送一次；失败由用户重载/确认版本后显式重试，避免隐式重复生成。 */
export const plans = {
  list: () => request<{ items: PlanView[] }>('/api/v2/plans'),
  detail: (id: string) => request<PlanView>(base(id)),
  create: (body: PlanCreate) => request<PlanView>('/api/v2/plans', json(body)),
  patch: (id: string, body: PlanPatch) => request<PlanView>(base(id), json(body, 'PATCH')),
  generate: (id: string, expectedRevision: number, signal?: AbortSignal) =>
    request<PlanView>(`${base(id)}/generate`, { ...json({ expectedRevision }), signal }),
  confirm: (id: string, expectedRevision: number, confirmedFactIds: string[]) =>
    request<PlanView>(`${base(id)}/confirm`, json({ expectedRevision, confirmedFactIds })),
}
