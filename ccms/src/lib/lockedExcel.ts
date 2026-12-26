import * as XLSX from 'xlsx'

// Every Excel file the app gives out is made here, so they all behave the same:
// locked, no dropdowns, plain figures, and amounts in Accounting format.

export interface ExcelCell {
  value: string | number | null
  /** Accounting format with no currency: 1,200.00, (100.00) for minus. */
  amount?: boolean
  bold?: boolean
  align?: 'left' | 'center' | 'right'
}

interface LockedExcel {
  /** Without .xlsx */
  filename: string
  sheetName: string
  rows: ExcelCell[][]
  title?: string
  company?: string
  comments?: string
  /** Rows and columns that stay in view while scrolling. */
  freeze?: { rows: number; columns: number }
  /** Rows (from 0) whose first cell runs across the whole sheet, like a title. */
  fullWidthRows?: number[]
}

/** 1,200.00, (100.00) for minus, - for nil, blank for no entry. */
export function accounting(value: number | null): string {
  if (value === null) return ''
  if (value === 0) return '-'
  const figure = Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return value < 0 ? `(${figure})` : figure
}

/** For a plain list: bold headings, one row per record. Give `amounts` the headings that are money. */
export function listRows(headings: string[], records: (string | number | null | undefined)[][], amounts: string[] = []): ExcelCell[][] {
  return [
    headings.map(value => ({ value, bold: true, align: amounts.includes(value) ? 'right' : undefined })),
    ...records.map(record => record.map((value, i) => ({ value: value ?? null, amount: amounts.includes(headings[i]) }))),
  ]
}

export function downloadLockedExcel(file: LockedExcel) {
  const width = Math.max(...file.rows.map(r => r.length))
  const ws = XLSX.utils.aoa_to_sheet(file.rows.map(row => row.map(({ value }): XLSX.CellObject =>
    value === null ? { t: 'z' } : typeof value === 'number' ? { t: 'n', v: value } : { t: 's', v: value })))
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: file.rows.length - 1, c: width - 1 } })

  // The columns can't be widened in a locked sheet, so they have to fit from the start.
  const spanning = new Set(file.fullWidthRows)
  ws['!cols'] = Array.from({ length: width }, (_, c) => {
    const lengths = file.rows.map((row, r) => {
      const cell = row[c]
      if (!cell || spanning.has(r)) return 0
      return cell.amount && typeof cell.value === 'number' ? accounting(cell.value).length + 4 : String(cell.value ?? '').length + 3
    })
    return { wch: Math.min(200, Math.max(6, ...lengths)) }
  })
  if (spanning.size) ws['!merges'] = [...spanning].map(r => ({ s: { r, c: 0 }, e: { r, c: width - 1 } }))

  const wb = XLSX.utils.book_new()
  wb.Props = { Title: file.title, Company: file.company, Comments: file.comments }
  XLSX.utils.book_append_sheet(wb, ws, file.sheetName.replace(/[:\\/?*[\]]/g, ' ').slice(-31).trim() || 'Sheet1')

  const bytes = lockAndFormat(XLSX.write(wb, { type: 'array', bookType: 'xlsx', bookSST: true, compression: true }), file, width)
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${file.filename}.xlsx`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const randomBase64 = (size: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(size))))

/**
 * The free version of the xlsx library can't lock a sheet, freeze panes, make
 * cells bold or format empty ones, so all of that is added to the file it makes.
 */
function lockAndFormat(bytes: ArrayBuffer, { rows, freeze }: LockedExcel, width: number): Uint8Array<ArrayBuffer> {
  const zip = XLSX.CFB.read(new Uint8Array(bytes), { type: 'array' })
  const edit = (path: string, change: (xml: string) => string) => {
    const entry = XLSX.CFB.find(zip, path)
    entry.content = new TextEncoder().encode(change(new TextDecoder().decode(Uint8Array.from(entry.content))))
    entry.size = entry.content.length
  }
  // Stops the export if the library's output ever changes, rather than handing over an unlocked file.
  const swap = (xml: string, find: RegExp, replacement: string | ((...found: string[]) => string)) => {
    if (!find.test(xml)) throw new Error(`The Excel file could not be finished: ${find}`)
    return xml.replace(find, replacement as string)
  }

  // One Excel style for each look that is used.
  const lookOf = (cell: ExcelCell | undefined) => [cell?.amount ? 'amount' : '', cell?.bold ? 'bold' : '', cell?.align ?? 'general'].join()
  const looks = [...new Set(rows.flatMap(row => Array.from({ length: width }, (_, c) => lookOf(row[c]))))]
  let firstStyle = 0
  edit('/xl/styles.xml', xml => {
    let boldFont = 0
    const withFont = swap(xml, /<fonts count="(\d+)">(.*?)<\/fonts>/s, (_, count, fonts) => {
      boldFont = Number(count)
      return `<fonts count="${boldFont + 1}">${fonts}<font><b/><sz val="12"/><color theme="1"/><name val="Calibri"/><family val="2"/><scheme val="minor"/></font></fonts>`
    })
    return swap(withFont, /<cellXfs count="(\d+)">(.*?)<\/cellXfs>/s, (_, count, formats) => {
      firstStyle = Number(count)
      const added = looks.map(look => {
        const [amount, bold, align] = look.split(',')
        // Number format 43 is Excel's own Accounting format with the symbol set to None.
        return `<xf numFmtId="${amount ? 43 : 0}" fontId="${bold ? boldFont : 0}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="${align}"/></xf>`
      })
      return `<cellXfs count="${firstStyle + added.length}">${formats}${added.join('')}</cellXfs>`
    })
  })

  edit('/xl/worksheets/sheet1.xml', xml => {
    const frozen = !freeze ? xml : swap(xml, /<sheetView ([^>]*)\/>/, (_, attributes) => {
      const pane = freeze.columns && freeze.rows ? 'bottomRight' : freeze.rows ? 'bottomLeft' : 'topRight'
      const split = `${freeze.columns ? ` xSplit="${freeze.columns}"` : ''}${freeze.rows ? ` ySplit="${freeze.rows}"` : ''}`
      return `<sheetView ${attributes}><pane${split} topLeftCell="${XLSX.utils.encode_cell({ r: freeze.rows, c: freeze.columns })}" activePane="${pane}" state="frozen"/></sheetView>`
    })
    // Random codes instead of a password, so there is no password that opens it for editing.
    const locked = swap(frozen, /<\/sheetData>/,
      `</sheetData><sheetProtection algorithmName="SHA-512" hashValue="${randomBase64(64)}" saltValue="${randomBase64(16)}" spinCount="100000" sheet="1" objects="1" scenarios="1"/>`)
    return swap(locked, /<sheetData>(.*)<\/sheetData>/s, (_, content) => {
      const written = new Map([...content.matchAll(/<c r="([A-Z]+\d+)"(.*?)(?:\/>|<\/c>)/gs)].map(c => [c[1], c[0]]))
      return `<sheetData>${rows.map((row, r) => {
        const cells = Array.from({ length: width }, (_cell, c) => {
          const name = XLSX.utils.encode_cell({ r, c })
          const style = firstStyle + looks.indexOf(lookOf(row[c]))
          return (written.get(name) ?? `<c r="${name}"/>`).replace(/^<c r="[A-Z]+\d+"/, `$& s="${style}"`)
        })
        return `<row r="${r + 1}">${cells.join('')}</row>`
      }).join('')}</sheetData>`
    })
  })
  return Uint8Array.from(XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }) as number[])
}
