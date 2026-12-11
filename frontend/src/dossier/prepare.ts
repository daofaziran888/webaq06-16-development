import type { EntryRow } from '@/data/types'
import { addEvidence, type Dossier, type Section } from './records'

export type PreparedItem = {
  kind: Section['kind']
  source: number
  body: string
  audience: Section['audience']
  prepNo: string
  carrier: string
  role?: Section['role']
  internalBody?: string
  basisEdition?: number
  approved?: boolean
}

/**
 * 按准备号把一张来件登记到原报告：上一次登记过的同一准备号 + 类型 + 来源条目
 * 视为同一笔，重复导入不会产生第二份待办；同名不同来源条目不会被合并。
 */
export function registerPrepared(dossier: Dossier, prepared: PreparedItem[], rowsFor: (kind: Section['kind'], source: number) => EntryRow | undefined): Dossier {
  let next = dossier
  for (const entry of prepared) {
    const row = rowsFor(entry.kind, entry.source)
    if (!row) continue
    const exists = next.sectionList.some(section =>
      section.prepNo === entry.prepNo && section.kind === entry.kind && section.source === entry.source)
    if (exists) continue
    next = addEvidence(next, entry.kind, row, entry.body, entry.audience, {
      prepNo: entry.prepNo,
      carrier: entry.carrier,
      role: entry.role,
      internalBody: entry.internalBody,
      basisEdition: entry.basisEdition,
      approved: entry.approved,
      decision: entry.approved ? 'accepted' : 'pending',
    })
  }
  return next
}
