import type { EntryRow } from '@/data/types'
import { hasReportContent } from './content'

export const evidenceKinds = {
  indicator: { label: '指标采集', title: '指标名称', detail: '当前数值' },
  alert: { label: '预警信号', title: '指标名称', detail: '当前状态' },
  measure: { label: '处置措施', title: '措施内容', detail: '执行期限' },
  review: { label: '复核结论', title: '复核意见', detail: '复核日期' },
  stress: { label: '压力测试', title: '测试场景', detail: '模拟结果' },
  history: { label: '历史追溯', title: '追溯期间', detail: '数据快照' },
  track: { label: '跟踪整改', title: '整改事项', detail: '当前进展' },
  handover: { label: '任务交接', title: '接手分析师', detail: '交接编号' },
} as const

export type EvidenceKind = keyof typeof evidenceKinds
export type SectionRole = 'evidence' | 'correction' | 'disposal' | 'supplement'

export type Section = {
  id: string
  kind: EvidenceKind
  source: number
  title: string
  body: string
  audience: 'public' | 'review'
  decision: 'pending' | 'accepted' | 'returned'
  /** 离线准备包（或来件）的准备号；人工加入的材料没有准备号。 */
  prepNo?: string
  /** 来件编号 / 交接批次，便于在原单核对。 */
  carrier?: string
  role?: SectionRole
  /** 只在复核入口展示的内阅步骤，永远不会进入公开副本。 */
  internalBody?: string
  /** 内部材料不参与签发（即使误设为公开副本）。 */
  internal?: boolean
  /** 准备包里声明的依据版次，只用于核对，不用于按名称归属。 */
  basisEdition?: number
  /** 来件已批准（例如读数更正）；已批准条目登记时即视为已确认。 */
  approved?: boolean
  /** 原待办在「原单收妥」方式下留存的实收回执号。 */
  receiptNo?: string
  /** 「更正事项承接」方式：原待办指向承接它的更正事项。 */
  takenOverBy?: string
  /** 原待办交回时不再持有回执，只交回所掌握的办理依据。 */
  handedBack?: boolean
  /** 原单可从更正事项找回的凭据号。 */
  basisReceiptNo?: string
  /** 原窗口是否已提交过同一说明（幂等）。 */
  submitted?: boolean
}

export type Edition = {
  number: number
  sections: Section[]
  state: 'issued' | 'archived'
  /** 已由档案员核准可作为哪些准备号（更正）的依据。按版次确认，不按同名推断。 */
  approvedFor?: string[]
}

/** 实收回执：一笔实收只对应一个逻辑事项（准备号 + 证据类型 + 来源条目）。 */
export type Receipt = {
  no: string
  key: string
  prepNo: string
  /** 实际收到的补充说明所在条目。 */
  sectionId: string
  /** 最初待复核的那一笔（原待办）。 */
  pendingSectionId: string
  heldBy: 'original' | 'correction'
  at: string
}

/** 更正事项：实际接收补充说明后承接那一个未决项。 */
export type Correction = {
  id: string
  prepNo: string
  /** 已批准的读数更正条目。 */
  correctionSectionId: string
  /** 仍待复核、由本更正事项承接的处置说明。 */
  pendingSectionId: string
  description: string
  /** 档案员核准作为依据的签发版次（按版次，不按同名指标）。 */
  basisEdition?: number
  status: 'open' | 'received' | 'linked'
  receiptNo?: string
}

/** 已开始、但回执还没返回的实收。期间任何一侧都不能再取得新的实收资格。 */
export type PendingReceipt = {
  token: string
  key: string
  prepNo: string
  sectionId: string
  pendingSectionId: string
  correctionId?: string
  mode: 'original' | 'correction'
  at: string
}

export type Dossier = {
  sectionList: Section[]
  editions: Edition[]
  sequence: number
  receipts: Receipt[]
  corrections: Correction[]
  pendingReceipts: PendingReceipt[]
}

const key = 'risk-report-desk:dossiers'

function readRecords(): Record<string, Dossier> {
  try {
    const records: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (records && typeof records === 'object' && !Array.isArray(records)) return records as Record<string, Dossier>
  } catch {
    // Unreadable storage is handled as an empty collection.
  }
  return {}
}

function normalize(value: Dossier): Dossier {
  return {
    ...value,
    receipts: Array.isArray(value.receipts) ? value.receipts : [],
    corrections: Array.isArray(value.corrections) ? value.corrections : [],
    pendingReceipts: Array.isArray(value.pendingReceipts) ? value.pendingReceipts : [],
  }
}

export function readDossier(report: string): Dossier {
  const records = readRecords()
  const dossier = Object.prototype.hasOwnProperty.call(records, report) ? records[report] : undefined
  if (dossier && Array.isArray(dossier.sectionList) && Array.isArray(dossier.editions) && Number.isSafeInteger(dossier.sequence)) {
    return normalize(dossier)
  }
  return { sectionList: [], editions: [], sequence: 0, receipts: [], corrections: [], pendingReceipts: [] }
}

export function saveDossier(report: string, dossier: Dossier): void {
  const records = readRecords()
  Object.defineProperty(records, report, { value: dossier, enumerable: true, configurable: true })
  localStorage.setItem(key, JSON.stringify(records))
}

/** 逻辑事项的身份：同名不算同一笔，必须准备号、类型、来源条目都相同。 */
export function itemKey(section: Pick<Section, 'id' | 'kind' | 'source' | 'prepNo'>): string {
  return section.prepNo ? `${section.prepNo}|${section.kind}|${section.source}` : `id:${section.id}`
}

/** 按准备号 + 类型 + 来源条目定位，不按指标/处置名称定位。 */
export function findPackSection(dossier: Dossier, prepNo: string, kind: EvidenceKind, source: number): Section | undefined {
  return dossier.sectionList.find(section => section.prepNo === prepNo && section.kind === kind && section.source === source)
}

export function packSections(dossier: Dossier, prepNo: string): Section[] {
  return dossier.sectionList.filter(section => section.prepNo === prepNo)
}

export function addEvidence(
  dossier: Dossier,
  kind: EvidenceKind,
  row: EntryRow,
  body: string,
  audience: Section['audience'],
  options: {
    prepNo?: string
    carrier?: string
    role?: SectionRole
    internalBody?: string
    internal?: boolean
    basisEdition?: number
    approved?: boolean
    decision?: Section['decision']
  } = {},
): Dossier {
  if (!hasReportContent(body, 'review')) throw new Error('证据说明需要可见正文。')
  const fields = evidenceKinds[kind]
  const section: Section = {
    id: crypto.randomUUID(),
    kind,
    source: Number(row.id),
    title: String(row[fields.title] || `记录 ${row.id}`),
    body,
    audience,
    decision: options.decision ?? 'pending',
    ...options,
    internal: options.internal ?? false,
  }
  return { ...dossier, sectionList: [...dossier.sectionList, section] }
}

export function eligibleSections(dossier: Dossier): Section[] {
  return dossier.sectionList.filter(section =>
    !section.internal && section.decision === 'accepted' && section.audience === 'public' && hasReportContent(section.body, 'public'))
}

export function issueEdition(dossier: Dossier): Dossier {
  const sections = eligibleSections(dossier)
  if (!sections.length) throw new Error('没有可签发的公开证据。')
  // 已核准作为某次更正依据的版次，即使再签发新版本也继续保留资格。
  const approvedFor = [...new Set(dossier.editions.flatMap(edition => edition.approvedFor ?? []))]
  const number = dossier.sequence + 1
  const edition: Edition = { number, sections: sections.map(section => ({ ...section })), state: 'issued', approvedFor }
  return { ...dossier, sequence: number, editions: [...dossier.editions, edition] }
}

/** 档案员核准某一签发版可作为某次更正的依据：按版次本身确认，不靠同名指标推断。 */
export function approveEditionFor(dossier: Dossier, number: number, prepNo: string): Dossier {
  const target = dossier.editions.find(edition => edition.number === number)
  if (!target) throw new Error('没有这一版签发记录。')
  const normalized = prepNo.trim()
  if (!normalized) throw new Error('核准依据需要准备号。')
  return {
    ...dossier,
    editions: dossier.editions.map(edition => edition.number === number
      ? { ...edition, approvedFor: [...new Set([...(edition.approvedFor ?? []), normalized])] }
      : edition),
  }
}

/** 已核准可作为该准备号依据的签发版（取最高版次）。 */
export function approvedEditionFor(dossier: Dossier, prepNo: string): Edition | undefined {
  return dossier.editions
    .filter(edition => (edition.approvedFor ?? []).includes(prepNo))
    .sort((left, right) => right.number - left.number)[0]
}

export function archiveEdition(dossier: Dossier, number: number): Dossier {
  return {
    ...dossier,
    editions: dossier.editions.map(edition => edition.number === number ? { ...edition, state: 'archived' } : edition),
  }
}

// ---------------------------------------------------------------------------
// 实收回执
// ---------------------------------------------------------------------------

export function receiptsFor(dossier: Dossier, section: Section): Receipt[] {
  const identity = itemKey(section)
  return dossier.receipts.filter(receipt =>
    receipt.key === identity || receipt.sectionId === section.id || receipt.pendingSectionId === section.id)
}

/** 从原单出发找真实实收凭据：原单自持，或由更正事项承接后持有。 */
export function resolveReceipt(dossier: Dossier, sectionId: string): { receipt: Receipt; heldBy: 'original' | 'correction' } | null {
  const section = dossier.sectionList.find(item => item.id === sectionId)
  if (!section) return null
  if (section.receiptNo) {
    const own = dossier.receipts.find(receipt => receipt.no === section.receiptNo)
    if (own) return { receipt: own, heldBy: own.heldBy }
  }
  if (section.takenOverBy) {
    const correction = dossier.corrections.find(item => item.id === section.takenOverBy)
    const held = correction?.receiptNo ? dossier.receipts.find(receipt => receipt.no === correction.receiptNo) : undefined
    if (held) return { receipt: held, heldBy: 'correction' }
  }
  const direct = dossier.receipts.find(receipt => receipt.sectionId === sectionId || receipt.pendingSectionId === sectionId)
  return direct ? { receipt: direct, heldBy: direct.heldBy } : null
}

export function pendingReceiptFor(dossier: Dossier, section: Section): PendingReceipt | undefined {
  const identity = itemKey(section)
  return dossier.pendingReceipts.find(pending => pending.key === identity || pending.pendingSectionId === section.id)
}

/**
 * 开始一次实收。回执尚未返回时，同一逻辑事项不能再从任何一侧取得新的实收资格。
 * mode = original：补件动作直接在原待办收妥，更正事项留用同一回执；
 * mode = correction：更正事项实收后承接未决项，原待办只交回所掌握的办理依据。
 */
export function startReceipt(
  dossier: Dossier,
  target: { pendingSectionId: string; correctionId?: string; mode: 'original' | 'correction' },
): Dossier {
  const pending = dossier.sectionList.find(section => section.id === target.pendingSectionId)
  if (!pending) throw new Error('没有找到这一笔待办说明。')
  const correction = target.correctionId
    ? dossier.corrections.find(item => item.id === target.correctionId)
    : undefined
  if (target.mode === 'correction' && !correction) throw new Error('没有找到要承接的更正事项。')
  if (correction && correction.pendingSectionId !== pending.id) {
    throw new Error('更正事项只承接它自己的未决项，不能按同名处置改办另一笔。')
  }

  const identity = itemKey(pending)
  if (dossier.receipts.some(receipt => receipt.key === identity)) {
    throw new Error('这一笔说明已经实收，不能重复取得实收资格。')
  }
  if (dossier.pendingReceipts.some(item => item.key === identity)) {
    throw new Error('回执尚未返回，不能重复实收。')
  }

  const record: PendingReceipt = {
    token: crypto.randomUUID(),
    key: identity,
    prepNo: pending.prepNo ?? '',
    sectionId: pending.id,
    pendingSectionId: pending.id,
    correctionId: correction?.id,
    mode: target.mode,
    at: new Date().toISOString(),
  }
  return { ...dossier, pendingReceipts: [...dossier.pendingReceipts, record] }
}

/** 回执返回后落成真实凭据。只认 token，不接受按名称或当前页面推断归属。 */
export function completeReceipt(dossier: Dossier, token: string): { dossier: Dossier; receipt: Receipt } {
  const pending = dossier.pendingReceipts.find(item => item.token === token)
  if (!pending) throw new Error('没有待返回的回执，可能已在另一处收妥。')
  const original = dossier.sectionList.find(item => item.id === pending.pendingSectionId)
  if (!original) throw new Error('凭据对应的说明已不在复核材料中。')

  const receipt: Receipt = {
    no: `RCPT-${String(dossier.receipts.length + 1).padStart(4, '0')}`,
    key: pending.key,
    prepNo: pending.prepNo,
    sectionId: pending.sectionId,
    pendingSectionId: pending.pendingSectionId,
    heldBy: pending.mode === 'correction' ? 'correction' : 'original',
    at: new Date().toISOString(),
  }

  const corrections = dossier.corrections.map(item => {
    if (item.id !== pending.correctionId) return item
    return {
      ...item,
      basisEdition: item.basisEdition ?? approvedEditionFor(dossier, item.prepNo)?.number,
      status: pending.mode === 'correction' ? 'received' as const : 'linked' as const,
      receiptNo: receipt.no,
    }
  })
  // 原单收妥时，同一准备号下由更正事项承接的未决项一并收妥，并留用同一回执号。
  const linkedCorrection = pending.mode === 'original'
    ? dossier.corrections.find(item => item.id !== pending.correctionId && item.prepNo === pending.prepNo && item.receiptNo === undefined)
    : undefined
  const sectionList = dossier.sectionList.map(item => {
    if (item.id !== original.id) return item
    if (pending.mode === 'correction') {
      // 更正事项实收并承接未决项；原待办不再持有回执，只交回所掌握的办理依据。
      return { ...item, takenOverBy: pending.correctionId, handedBack: true, basisReceiptNo: receipt.no }
    }
    // 原单直接收妥，原单留存真实回执；更正事项留用同一回执号。
    return { ...item, receiptNo: receipt.no, handedBack: false }
  })

  const linkedCorrections = dossier.corrections.map(item =>
    item.id === linkedCorrection?.id ? { ...item, status: 'linked' as const, receiptNo: receipt.no } : item)

  return {
    dossier: {
      ...dossier,
      sectionList,
      corrections: linkedCorrection ? linkedCorrections : corrections,
      receipts: [...dossier.receipts, receipt],
      pendingReceipts: dossier.pendingReceipts.filter(item => item.token !== token),
    },
    receipt,
  }
}

/**
 * 原窗口随后提交同一说明：必须从原单（或更正事项）找回真实实收凭据，
 * 不能新开一笔；回执未返回时也不取得新的实收资格。
 */
export function submitFromOriginal(
  dossier: Dossier,
  sectionId: string,
): { dossier: Dossier; receipt: Receipt | null; pending: boolean } {
  const section = dossier.sectionList.find(item => item.id === sectionId)
  if (!section) throw new Error('没有找到要提交的说明。')
  const pendingReceipt = pendingReceiptFor(dossier, section)
  if (pendingReceipt) {
    // 另一班已经打开并提交同一说明：允许继续提交，但只挂在同一笔待返回回执上。
    const sectionList = dossier.sectionList.map(item =>
      item.id === sectionId ? { ...item, submitted: true } : item)
    return { dossier: { ...dossier, sectionList }, receipt: null, pending: true }
  }
  const resolved = resolveReceipt(dossier, sectionId)
  if (!resolved) throw new Error('没有找到实收凭据，请先由档案员接收。')
  const sectionList = dossier.sectionList.map(item =>
    item.id === sectionId ? { ...item, submitted: true, basisReceiptNo: resolved.receipt.no } : item)
  return { dossier: { ...dossier, sectionList }, receipt: resolved.receipt, pending: false }
}

/**
 * 接班人交回原准备包：只触及本准备号下仍待复核的条目，同名处置一并不动。
 * 已批准的读数更正与已收妥的凭据保持原样。
 */
export function handBackPack(dossier: Dossier, prepNo: string): Dossier {
  const affected = dossier.sectionList.some(section => section.prepNo === prepNo)
  if (!affected) throw new Error('原报告没有这个准备号的来件。')
  return {
    ...dossier,
    sectionList: dossier.sectionList.map(section =>
      section.prepNo === prepNo && section.role !== 'correction' && section.decision === 'pending'
        ? { ...section, handedBack: true }
        : section),
  }
}

// ---------------------------------------------------------------------------
// 更正事项
// ---------------------------------------------------------------------------

export function addCorrection(
  dossier: Dossier,
  correction: Omit<Correction, 'id' | 'status' | 'receiptNo'> & { id?: string },
): Dossier {
  const existing = dossier.corrections.find(item =>
    item.prepNo === correction.prepNo && item.pendingSectionId === correction.pendingSectionId)
  if (existing) return dossier
  const record: Correction = {
    ...correction,
    id: correction.id ?? crypto.randomUUID(),
    status: 'open',
  }
  return { ...dossier, corrections: [...dossier.corrections, record] }
}

export function correctionForPending(dossier: Dossier, sectionId: string): Correction | undefined {
  return dossier.corrections.find(item => item.pendingSectionId === sectionId)
}

/** 为一张准备包建立更正事项：读数更正 + 仍待复核的处置说明。 */
export function correctionsForPack(dossier: Dossier, prepNo: string): Dossier {
  const sections = packSections(dossier, prepNo)
  // 没有显式角色时按来件语义推断：已批准的读数更正是更正，待复核的处置说明是未决项。
  const correction = sections.find(section => section.role === 'correction')
    ?? sections.find(section => section.approved && section.kind === 'indicator')
  const pending = sections.find(section => section.role === 'disposal' || section.role === 'supplement')
    ?? sections.find(section => !section.approved && section.kind === 'measure')
  if (!correction || !pending || pending.id === correction.id) return dossier
  if (pending.prepNo !== correction.prepNo) return dossier
  const basis = approvedEditionFor(dossier, prepNo)?.number ?? correction.basisEdition
  return addCorrection(dossier, {
    prepNo,
    correctionSectionId: correction.id,
    pendingSectionId: pending.id,
    description: pending.body,
    basisEdition: basis,
  })
}

/** 补写说明：保留重点与内阅步骤的标记，供复核入口渲染。 */
export function supplementSection(dossier: Dossier, sectionId: string, body: string): Dossier {
  if (!hasReportContent(body, 'review')) throw new Error('补充说明需要可见正文。')
  return {
    ...dossier,
    sectionList: dossier.sectionList.map(section => section.id === sectionId ? { ...section, body } : section),
  }
}
