import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import boldFont from '../assets/fonts/NotoSans-Bold.ttf?url'
import regularFont from '../assets/fonts/NotoSans-Regular.ttf?url'
import { accounting, downloadLockedExcel } from './lockedExcel'
import { SHEET_MONTHS } from './offeringSheet'
import type { OfferingSheet } from './offeringSheet'

export interface SheetExport {
  sheet: OfferingSheet
  offering: string
  year: number
  churchName: string
  /** null for every branch. */
  branchName: string | null
  currencyCode: string
}

function fileName({ offering, year, branchName }: SheetExport) {
  return [offering, branchName, year].filter(Boolean).join('-').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
}

const memberCount = (n: number) => `${n.toLocaleString('en-US')} member${n === 1 ? '' : 's'}`

// ─── PDF ─────────────────────────────────────────────────────────────────────

const NAVY: [number, number, number] = [27, 35, 82]
const INK: [number, number, number] = [17, 24, 39]
const GREY: [number, number, number] = [95, 102, 115]
const LINE: [number, number, number] = [176, 181, 191]
const FONT = 'NotoSans'
const MARGIN = 8

async function loadFont(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error('The PDF font could not be loaded')
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}

/** A4 sideways, one line per member, numbered, with the headings on every page. */
export async function exportOfferingSheetPdf(data: SheetExport) {
  const { sheet, offering, year, churchName, branchName, currencyCode } = data
  const doc = new jsPDF({ orientation: 'landscape', format: 'a4', compress: true })

  // jsPDF's own fonts can't print names with letters like Ɛ and Ɔ.
  const [regular, bold] = await Promise.all([loadFont(regularFont), loadFont(boldFont)])
  doc.addFileToVFS('NotoSans-Regular.ttf', regular)
  doc.addFont('NotoSans-Regular.ttf', FONT, 'normal')
  doc.addFileToVFS('NotoSans-Bold.ttf', bold)
  doc.addFont('NotoSans-Bold.ttf', FONT, 'bold')

  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const width = { no: 9, name: 47, number: 22, total: 21 }
  const monthWidth = (pageWidth - MARGIN * 2 - width.no - width.name - width.number - width.total) / 12
  const padding = 0.9

  // Large amounts get smaller type rather than being split over two lines.
  doc.setFont(FONT, 'bold')
  let fontSize = 7.5
  const fits = () => {
    doc.setFontSize(fontSize)
    const widest = (values: (number | null)[]) => Math.max(0, ...values.map(v => doc.getTextWidth(accounting(v))))
    return widest([...sheet.monthTotals, ...sheet.rows.flatMap(r => r.months)]) <= monthWidth - padding * 2 - 0.2
      && widest([sheet.total, ...sheet.rows.map(r => r.total)]) <= width.total - padding * 2 - 0.2
  }
  while (fontSize > 4 && !fits()) fontSize -= 0.25

  const generated = new Date().toLocaleDateString('en-GH', { day: 'numeric', month: 'long', year: 'numeric' })

  autoTable(doc, {
    startY: 22,
    margin: { top: 22, right: MARGIN, bottom: 11, left: MARGIN },
    head: [['No.', 'Member', 'Member no.', ...SHEET_MONTHS, 'Total']],
    body: sheet.rows.map((r, i) => [String(i + 1), r.name, r.memberNumber, ...r.months.map(accounting), accounting(r.total)]),
    foot: [['', 'Total', '', ...sheet.monthTotals.map(accounting), accounting(sheet.total)]],
    showHead: 'everyPage',
    showFoot: 'lastPage',
    rowPageBreak: 'avoid',
    theme: 'grid',
    styles: {
      font: FONT, fontSize, cellPadding: { vertical: 0.75, horizontal: padding }, valign: 'middle', halign: 'right',
      textColor: INK, lineColor: LINE, lineWidth: 0.1, overflow: 'linebreak',
    },
    headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', halign: 'center' },
    footStyles: { fillColor: [238, 240, 244], textColor: INK, fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: width.no, textColor: GREY, halign: 'center' },
      1: { cellWidth: width.name, halign: 'left' },
      2: { cellWidth: width.number, halign: 'left' },
      ...Object.fromEntries(SHEET_MONTHS.map((_, i) => [i + 3, { cellWidth: monthWidth }])),
      15: { cellWidth: width.total, fontStyle: 'bold' },
    },
    didParseCell: cell => {
      if (cell.section === 'foot' && cell.column.index === 1) cell.cell.styles.halign = 'left'
    },
  })

  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page)
    doc.setFont(FONT, 'bold')
    doc.setFontSize(13)
    doc.setTextColor(...INK)
    doc.text(`${offering}, ${year}`, MARGIN, 12)
    doc.setFont(FONT, 'normal')
    doc.setFontSize(8.5)
    doc.setTextColor(...GREY)
    doc.text([churchName, branchName, memberCount(sheet.rows.length), `Amounts in ${currencyCode}`].filter(Boolean).join('  ·  '), MARGIN, 17.5)
    doc.text(`Exported ${generated}`, pageWidth - MARGIN, 17.5, { align: 'right' })
    doc.setFontSize(7.5)
    doc.text(`Page ${page} of ${pages}`, pageWidth - MARGIN, pageHeight - 5, { align: 'right' })
  }
  doc.save(`${fileName(data)}.pdf`)
}

// ─── Excel ───────────────────────────────────────────────────────────────────

/** A finished record: one row per member, the same as the sheet on screen. */
export function exportOfferingSheetExcel(data: SheetExport) {
  const { sheet, offering, year, churchName, currencyCode } = data
  const amounts = (values: (number | null)[], bold = false) => values.map(value => ({ value, amount: true, bold }))
  downloadLockedExcel({
    filename: fileName(data),
    sheetName: `${offering} ${year}`,
    title: `${offering}, ${year}`,
    company: churchName,
    comments: `Amounts in ${currencyCode}`,
    freeze: { rows: 1, columns: 2 },
    rows: [
      [
        { value: 'No.', bold: true, align: 'center' }, { value: 'Member', bold: true }, { value: 'Member no.', bold: true },
        ...[...SHEET_MONTHS, 'Total'].map(value => ({ value, bold: true, align: 'right' as const })),
      ],
      ...sheet.rows.map((r, i) => [
        { value: i + 1, align: 'center' as const }, { value: r.name }, { value: r.memberNumber }, ...amounts([...r.months, r.total]),
      ]),
      [{ value: null }, { value: 'Total', bold: true }, { value: null }, ...amounts([...sheet.monthTotals, sheet.total], true)],
    ],
  })
}
