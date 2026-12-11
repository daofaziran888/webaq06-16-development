import { hasReportContent } from './content'
import { evidenceKinds, type EvidenceKind, type Section } from './records'

export type IntakeItem = {
  kind: EvidenceKind
  source: number
  audience: Section['audience']
  body: string
  /** 离线准备包带回来的内部段说明（复核入口可见，公开副本略去）。 */
  internalBody?: string
  /** 已批准的读数更正要按实际签发版确认，而不是按同名指标。 */
  basisEdition?: number
  role?: 'evidence' | 'correction' | 'disposal' | 'supplement'
  /** 来件已批准（例如读数更正），登记时直接记为已确认。 */
  approved?: boolean
}
export type Intake = { report: string; carrier: string; items: IntakeItem[]; prepNo?: string }

export function readIntake(raw: string): Intake {
  const value = JSON.parse(raw)
  if (!value || typeof value !== 'object' || typeof value.report !== 'string' || typeof value.carrier !== 'string' || !Array.isArray(value.items)) {
    throw new Error('来件应提供报告编号、来件编号和证据条目。')
  }
  const report = value.report.trim()
  const carrier = value.carrier.trim()
  if (!report || !carrier || value.items.length === 0 || value.items.length > 100) throw new Error('来件缺少编号，或条目数超出 1 至 100 条。')
  const items = value.items.map((entry: Partial<IntakeItem> | null): IntakeItem => {
    if (!entry || !entry.kind || !Object.prototype.hasOwnProperty.call(evidenceKinds, entry.kind) ||
        typeof entry.source !== 'number' || !Number.isSafeInteger(entry.source) || entry.source < 1 ||
        typeof entry.body !== 'string' || entry.body.length > 24000 ||
        (entry.audience !== 'review' && entry.audience !== 'public')) {
      throw new Error('存在无法识别的条目，核对证据类型、来源及使用范围。')
    }
    if (!hasReportContent(entry.body, 'review')) throw new Error('来件含空白证据。')
    if (entry.internalBody !== undefined) {
      if (typeof entry.internalBody !== 'string' || entry.internalBody.length > 24000) throw new Error('内阅说明格式不正确。')
      if (entry.internalBody && !hasReportContent(entry.internalBody, 'review')) throw new Error('内阅说明含空白内容。')
    }
    if (entry.basisEdition !== undefined && (!Number.isSafeInteger(entry.basisEdition) || entry.basisEdition < 1)) {
      throw new Error('作为依据的签发版次不正确。')
    }
    if (entry.approved !== undefined && typeof entry.approved !== 'boolean') throw new Error('批准标记格式不正确。')
    return {
      kind: entry.kind, source: entry.source, body: entry.body, audience: entry.audience,
      internalBody: entry.internalBody, basisEdition: entry.basisEdition, role: entry.role, approved: entry.approved,
    }
  })
  const prepNo = typeof value.prepNo === 'string' && value.prepNo.trim() ? value.prepNo.trim() : undefined
  if (prepNo && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(prepNo)) throw new Error('准备号格式不正确。')
  return { report, carrier, items, prepNo }
}
