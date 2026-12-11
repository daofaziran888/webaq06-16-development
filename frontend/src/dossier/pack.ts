import { readIntake, type Intake, type IntakeItem } from './intake'

/**
 * 离线准备包：来件检查后可导出给同事补写说明，补完后重新导入，
 * 仍回到原报告、原准备号下办理。
 */
export type PrepPack = {
  format: 'risk-report-prep'
  version: 1
  prepNo: string
  report: string
  carrier: string
  items: IntakeItem[]
}

export function prepNoFor(carrier: string): string {
  const suffix = carrier.trim().replace(/^IN-/i, '') || 'DRAFT'
  return `PREP-${suffix}`
}

export function readPack(raw: string): PrepPack {
  const value = JSON.parse(raw)
  if (!value || typeof value !== 'object' || value.format !== 'risk-report-prep') {
    throw new Error('这不是离线准备包。')
  }
  if (value.version !== 1) throw new Error('离线准备包版本不受支持。')
  if (typeof value.prepNo !== 'string' || !value.prepNo.trim()) throw new Error('离线准备包缺少准备号。')
  const intake = readIntake(JSON.stringify({ report: value.report, carrier: value.carrier, items: value.items }))
  return {
    format: 'risk-report-prep',
    version: 1,
    prepNo: value.prepNo.trim(),
    report: intake.report,
    carrier: intake.carrier,
    items: intake.items,
  }
}

export function exportPack(intake: Intake, prepNo = intake.prepNo ?? prepNoFor(intake.carrier)): PrepPack {
  return {
    format: 'risk-report-prep',
    version: 1,
    prepNo,
    report: intake.report,
    carrier: intake.carrier,
    items: intake.items,
  }
}

/**
 * 同名不等于同一笔：按准备号 + 证据类型 + 来源条目定位，
 * 不允许按指标名称、处置名称或当前页面推断。
 */
export function sameItem(
  pack: PrepPack,
  item: Pick<IntakeItem, 'kind' | 'source'>,
): IntakeItem | undefined {
  return pack.items.find(entry => entry.kind === item.kind && entry.source === item.source)
}
