import { downloadLockedExcel } from './lockedExcel'
import type { ExcelCell } from './lockedExcel'
import type { IncomeExpenditureReportData, ReportLineItem } from './exportIncomeExpenditurePdf'

/**
 * Income & Expenditure account as a locked Excel sheet, laid out like the PDF:
 *
 *   PARTICULARS | one column per month | TOTAL
 *   B/F (optional), INCOME, categories, GRAND TOTAL,
 *   EXPENDITURE, [group name], categories, [group TOTAL], GRAND TOTAL
 */
export function generateIncomeExpenditureExcel(data: IncomeExpenditureReportData, filename: string): void {
  const rows: ExcelCell[][] = []
  const fullWidthRows: number[] = []

  const band = (value: string) => {
    fullWidthRows.push(rows.length)
    rows.push([{ value, bold: true }])
  }
  const line = (item: ReportLineItem, bold = false) => rows.push([
    { value: item.particulars, bold },
    ...data.monthLabels.map((_, m) => ({ value: item.monthlyActuals[m] ?? null, amount: true, bold })),
    { value: item.total, amount: true, bold },
  ])

  band(data.churchName)
  band(data.reportTitle)
  band('')
  rows.push([
    { value: 'PARTICULARS', bold: true },
    ...[...data.monthLabels, 'TOTAL'].map(value => ({ value, bold: true, align: 'right' as const })),
  ])
  const headingRows = rows.length

  if (data.broughtForward !== null && data.broughtForward !== undefined) {
    line({ particulars: 'B/F', monthlyActuals: [], total: data.broughtForward })
  }
  band('INCOME')
  data.income.categories.forEach(c => line(c))
  line(data.income.grandTotal, true)
  band('EXPENDITURE')
  data.expenditure.groups.forEach(group => {
    if (group.groupName !== null) band(group.groupName)
    group.categories.forEach(c => line(c))
    if (group.groupName !== null) line(group.groupTotal, true)
  })
  line(data.expenditure.grandTotal, true)

  downloadLockedExcel({
    filename: filename.replace(/\.xlsx$/i, ''),
    sheetName: 'I&E Account',
    title: data.reportTitle,
    company: data.churchName,
    freeze: { rows: headingRows, columns: 1 },
    fullWidthRows,
    rows,
  })
}
