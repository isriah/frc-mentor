import type { Finding } from './checks'
import type { ProjectResult } from './project'

// A plain-text report for the terminal and for pasting into a review.

const LABEL: Record<Finding['severity'], string> = { error: 'ERROR', warning: 'WARN ', info: 'info ' }

export function textReport(result: ProjectResult, { showInfo = true } = {}): string {
  const lines: string[] = []
  const r = result.robot
  lines.push(`Field: ${result.field.name}. Robot: ${r.length.toFixed(2)} x ${r.width.toFixed(2)} m with bumpers.`)
  for (const note of result.notes) lines.push(`  note: ${note}`)
  lines.push('')
  let errors = 0
  let warnings = 0
  for (const { timeline, findings } of result.autos) {
    const end = timeline.samples[timeline.samples.length - 1]?.t ?? 0
    const e = findings.filter(f => f.severity === 'error').length
    const w = findings.filter(f => f.severity === 'warning').length
    errors += e
    warnings += w
    const counts = e + w === 0 ? 'no problems' : [e && `${e} error${e > 1 ? 's' : ''}`, w && `${w} warning${w > 1 ? 's' : ''}`].filter(Boolean).join(', ')
    lines.push(`${timeline.auto}  (${end.toFixed(1)} s of driving, ${timeline.paths.length} path${timeline.paths.length === 1 ? '' : 's'}): ${counts}`)
    for (const f of findings) {
      if (f.severity === 'info' && !showInfo) continue
      lines.push(`  ${LABEL[f.severity]}  ${f.path ? `[${f.path}] ` : ''}${f.message}`)
    }
    for (const note of timeline.notes) lines.push(`  note:  ${note}`)
    lines.push('')
  }
  const clean = result.autos.filter(a => !a.findings.some(f => f.severity !== 'info')).length
  lines.push(`${result.autos.length} autos: ${clean} with no problems, ${errors} errors and ${warnings} warnings in all.`)
  return lines.join('\n')
}
