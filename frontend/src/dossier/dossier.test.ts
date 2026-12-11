import { beforeEach, describe, expect, it } from 'vitest'
import { reportContent } from './content'
import { publicEditionDocument } from './edition'
import { readIntake } from './intake'
import { exportPack, readPack } from './pack'
import { registerPrepared } from './prepare'
import {
  addCorrection,
  approvedEditionFor,
  handBackPack,
  approveEditionFor,
  completeReceipt,
  issueEdition,
  readDossier,
  saveDossier,
  startReceipt,
  submitFromOriginal,
  type Dossier,
  type Section,
} from './records'
import type { EntryRow } from '@/data/types'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
    configurable: true,
  })
})

function row(id: number, report: string, extra: Partial<EntryRow> = {}): EntryRow {
  return { id, status: '已核准', pending: false, abnormal: false, 报告编号: report, ...extra }
}

function packDossier(): Dossier {
  const intake = readIntake(JSON.stringify({
    report: 'REPO-0001',
    carrier: 'IN-1001',
    prepNo: 'PREP-1001',
    items: [
      { kind: 'indicator', source: 901, audience: 'public', approved: true, role: 'correction', body: '<p>读数更正 <strong>74%</strong>。</p>', internalBody: '<p>内阅：核对现场读数。</p>' },
      { kind: 'measure', source: 901, audience: 'review', role: 'disposal', body: '<p>增加移动供电车，待复核。</p>' },
    ],
  }))
  const rows: Record<string, EntryRow[]> = {
    indicator: [row(901, 'REPO-0001', { 指标名称: '临时供电备用率' })],
    measure: [row(901, 'REPO-0001', { 措施内容: '增加移动供电车' })],
  }
  let dossier = registerPrepared(
    { sectionList: [], editions: [], sequence: 0, receipts: [], corrections: [], pendingReceipts: [] },
    intake.items.map(item => ({
      ...item,
      prepNo: 'PREP-1001',
      carrier: intake.carrier,
    })),
    (kind, source) => rows[kind].find(item => Number(item.id) === source),
  )
  const correction = dossier.sectionList.find(section => section.role === 'correction')!
  const disposal = dossier.sectionList.find(section => section.role === 'disposal')!
  dossier = addCorrection(dossier, {
    prepNo: 'PREP-1001',
    correctionSectionId: correction.id,
    pendingSectionId: disposal.id,
    description: disposal.body,
  })
  return dossier
}

function section(dossier: Dossier, role: Section['role']): Section {
  return dossier.sectionList.find(item => item.role === role)!
}

describe('离线准备包', () => {
  it('导出后可原样导入，请求回到原报告与准备号', () => {
    const intake = readIntake(JSON.stringify({
      report: 'REPO-0001', carrier: 'IN-1001',
      items: [{ kind: 'indicator', source: 901, audience: 'public', body: '<p>读数 <strong>74%</strong>。</p>' }],
    }))
    const pack = exportPack(intake)
    const reopened = readPack(JSON.stringify(pack))
    expect(reopened.report).toBe('REPO-0001')
    expect(reopened.prepNo).toBe(pack.prepNo)
    expect(reopened.items[0].body).toContain('<strong>')
  })

  it('同名不同准备号不会合并成同一笔', () => {
    let dossier = packDossier()
    dossier = registerPrepared(dossier, [{
      kind: 'measure', source: 901, body: '<p>另一个班的同名处置。</p>', audience: 'review',
      prepNo: 'PREP-2002', carrier: 'IN-2002', role: 'disposal',
    }], (kind, source) => kind === 'measure' ? row(901, 'REPO-0001') : undefined)
    expect(dossier.sectionList.filter(item => item.kind === 'measure')).toHaveLength(2)
  })
})

describe('更正事项与实收回执', () => {
  it('更正事项只承接自己的未决项，同名另一笔不能顶替', () => {
    const dossier = packDossier()
    const disposal = section(dossier, 'disposal')
    const sameNamed: Dossier = {
      ...dossier,
      sectionList: [...dossier.sectionList, { ...disposal, id: 'other', prepNo: 'PREP-2002', source: 902 }],
    }
    const correction = dossier.corrections[0]
    expect(() => startReceipt(sameNamed, {
      pendingSectionId: 'other', correctionId: correction.id, mode: 'correction',
    })).toThrow()
  })

  it('回执未返回时两侧都不能再取得新的实收资格', () => {
    const dossier = packDossier()
    const disposal = section(dossier, 'disposal')
    const correction = dossier.corrections[0]
    const started = startReceipt(dossier, { pendingSectionId: disposal.id, correctionId: correction.id, mode: 'correction' })
    expect(() => startReceipt(started, { pendingSectionId: disposal.id, mode: 'original' })).toThrow()
    expect(() => startReceipt(started, { pendingSectionId: disposal.id, correctionId: correction.id, mode: 'correction' })).toThrow()
  })

  it('原单收妥：原待办留存真实回执，更正事项留用同一凭据', () => {
    const dossier = packDossier()
    const disposal = section(dossier, 'disposal')
    const correction = dossier.corrections[0]
    const started = startReceipt(dossier, { pendingSectionId: disposal.id, correctionId: correction.id, mode: 'original' })
    const { dossier: done, receipt } = completeReceipt(started, started.pendingReceipts[0].token)
    expect(receipt.heldBy).toBe('original')
    expect(done.sectionList.find(item => item.id === disposal.id)?.receiptNo).toBe(receipt.no)
    expect(done.corrections[0].receiptNo).toBe(receipt.no)
    const submitted = submitFromOriginal(done, disposal.id)
    expect(submitted.receipt?.no).toBe(receipt.no)
  })

  it('更正事项承接：原待办只交回依据，原窗口仍能从原单找回更正事项凭据', () => {
    const dossier = packDossier()
    const disposal = section(dossier, 'disposal')
    const correction = dossier.corrections[0]
    const started = startReceipt(dossier, { pendingSectionId: disposal.id, correctionId: correction.id, mode: 'correction' })
    const { dossier: done, receipt } = completeReceipt(started, started.pendingReceipts[0].token)
    expect(receipt.heldBy).toBe('correction')
    const original = done.sectionList.find(item => item.id === disposal.id)!
    expect(original.receiptNo).toBeUndefined()
    expect(original.takenOverBy).toBe(correction.id)
    const submitted = submitFromOriginal(done, disposal.id)
    expect(submitted.receipt?.no).toBe(done.corrections[0].receiptNo)
  })

  it('回执未返回时原窗口提交同一说明不会新开凭据', () => {
    const dossier = packDossier()
    const disposal = section(dossier, 'disposal')
    const started = startReceipt(dossier, { pendingSectionId: disposal.id, mode: 'original' })
    const submitted = submitFromOriginal(started, disposal.id)
    expect(submitted.pending).toBe(true)
    expect(submitted.receipt).toBeNull()
    expect(submitted.dossier.receipts).toHaveLength(0)
  })
})

describe('签发与公开副本', () => {
  it('已核准的签发版按版次作为更正依据，不按同名指标', () => {
    let dossier = packDossier()
    dossier = {
      ...dossier,
      sectionList: dossier.sectionList.map(item => item.role === 'correction' ? { ...item, decision: 'accepted' as const } : item),
    }
    dossier = issueEdition(dossier)
    dossier = approveEditionFor(dossier, 1, 'PREP-1001')
    expect(dossier.editions[0].approvedFor).toEqual(['PREP-1001'])
    expect(dossier.editions.filter(edition => (edition.approvedFor ?? []).includes('PREP-1001'))).toHaveLength(1)
  })

  it('公开签发件只含该版实际确认可公开的正文，不含内阅步骤', () => {
    const edition = {
      number: 1,
      state: 'issued' as const,
      sections: [{
        id: 's1', kind: 'indicator' as const, source: 901, title: '备用率', decision: 'accepted' as const,
        audience: 'public' as const,
        body: '<p>公开读数 <strong>74%</strong></p><ul><li>内阅步骤甲</li></ul><blockquote>内阅备注</blockquote>',
      }],
    }
    const html = publicEditionDocument('REPO-0001', edition)
    expect(html).toContain('公开读数')
    expect(html).not.toContain('内阅步骤甲')
    expect(html).not.toContain('内阅备注')
  })

  it('内阅段即使位于公开段落中间也不会被展平带出', () => {
    const fragment = reportContent('<p>前</p><ol><li>内部第二段</li></ol><p>后</p>', 'public')
    expect(fragment.textContent).toBe('前后')
  })
})

describe('草稿持久化', () => {
  it('证据包按报告持久化，重读仍是同一准备号', () => {
    const dossier = packDossier()
    saveDossier('REPO-0001', dossier)
    const reopened = readDossier('REPO-0001')
    expect(reopened.sectionList.map(item => item.prepNo)).toEqual(['PREP-1001', 'PREP-1001'])
  })
})

describe('交回与依据归位', () => {
  it('交接只带本准备号的待复核条目，同名处置保持不动', () => {
    let dossier = packDossier()
    const other: Dossier = {
      ...dossier,
      sectionList: [...dossier.sectionList, {
        ...section(dossier, 'disposal'), id: 'same-name', prepNo: 'PREP-2002', source: 902, body: '<p>同名处置。</p>',
      }],
    }
    const handed = handBackPack(other, 'PREP-1001')
    expect(handed.sectionList.find(item => item.id === section(other, 'disposal').id)?.handedBack).toBe(true)
    expect(handed.sectionList.find(item => item.id === 'same-name')?.handedBack).toBeUndefined()
  })

  it('原单收妥后更正事项留用同一回执', () => {
    const dossier = packDossier()
    const disposal = section(dossier, 'disposal')
    const correction = dossier.corrections[0]
    const started = startReceipt(dossier, { pendingSectionId: disposal.id, correctionId: correction.id, mode: 'original' })
    const { dossier: done, receipt } = completeReceipt(started, started.pendingReceipts[0].token)
    expect(done.corrections[0].receiptNo).toBe(receipt.no)
    expect(done.corrections[0].status).toBe('linked')
  })

  it('更正事项只承接经核准版次作为依据，不按同名指标另找版本', () => {
    let dossier = packDossier()
    const other = { ...section(dossier, 'correction'), id: 'other-indicator', source: 902, prepNo: 'PREP-2002' }
    dossier = { ...dossier, sectionList: [...dossier.sectionList, other] }
    dossier = { ...dossier, editions: [
      { number: 1, state: 'issued', sections: [], approvedFor: ['PREP-2002'] },
      { number: 2, state: 'issued', sections: [], approvedFor: [] },
    ] }
    expect(approvedEditionFor(dossier, 'PREP-1001')).toBeUndefined()
    expect(approvedEditionFor(dossier, 'PREP-2002')?.number).toBe(1)
  })
})
