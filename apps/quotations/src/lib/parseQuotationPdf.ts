import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { todayDotted } from '@naveen/shared/format'
import { newId } from '@naveen/shared/store'
import {
  newTermRow,
  type QuoteItem,
  type QuoteMeta,
  type QuoteTemplate,
} from '@naveen/shared/quote'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

export interface ParsedQuotationPdf {
  fileName: string
  template: QuoteTemplate
  buyerName: string
  buyerAddress: string[]
  dated: string
  slNo: string
  ref: string
  refDate: string
  subject: string
  gstRate: number
  items: QuoteItem[]
  terms: QuoteMeta['terms']
  warnings: string[]
}

interface TextCell {
  x: number
  y: number
  str: string
}

interface Row {
  y: number
  cells: TextCell[]
  text: string
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim()

const extractPages = async (file: File): Promise<Row[][]> => {
  const buf = await file.arrayBuffer()
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise
  const pages: Row[][] = []

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const cells: TextCell[] = []

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue
      const [, , , , x, y] = item.transform as number[]
      cells.push({ x, y, str: item.str })
    }

    // Group into horizontal rows by y (PDF y increases upwards, so sort descending)
    cells.sort((a, b) => b.y - a.y || a.x - b.x)
    const rows: Row[] = []
    for (const c of cells) {
      const last = rows[rows.length - 1]
      if (last && Math.abs(last.y - c.y) <= 3.5) {
        last.cells.push(c)
      } else {
        rows.push({ y: c.y, cells: [c], text: '' })
      }
    }

    for (const r of rows) {
      r.cells.sort((a, b) => a.x - b.x)
      r.text = clean(r.cells.map((c) => c.str).join(' '))
    }

    pages.push(rows)
  }

  return pages
}

const KNOWN_TERMS = ['Payment', 'Delivery', 'Freight', 'Validity', 'P & F', 'P&F', 'Warranty']

const parseNum = (s: string): number => {
  const n = Number(s.replace(/,/g, '').replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

export const parseQuotationPdf = async (file: File): Promise<ParsedQuotationPdf> => {
  const pages = await extractPages(file)
  const allRows = pages.flat()
  const allText = allRows.map((r) => r.text).join('\n')
  const warnings: string[] = []

  if (!allRows.length) {
    warnings.push(
      'No selectable text was found in this PDF (it may be a scanned or image-only PDF). Please enter the details manually below.',
    )
    return {
      fileName: file.name,
      template: 'spares',
      buyerName: '',
      buyerAddress: [],
      dated: todayDotted(),
      slNo: '',
      ref: '',
      refDate: '',
      subject: '',
      gstRate: 18,
      items: [],
      terms: [],
      warnings,
    }
  }

  const isMachine =
    /\bAMOUNT\s*\(R\.?S\)/i.test(allText) ||
    /\bGST\s+\d+(?:\.\d+)?%\s+Extra\b/i.test(allText) ||
    /\bEACH\b/i.test(allText)
  const template: QuoteTemplate = isMachine ? 'machine' : 'spares'

  const datedMatch =
    /(?:Dated|Date)\s*:?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i.exec(allText) ??
    /\b(\d{2}\.\d{2}\.\d{4})\b/.exec(allText)
  const dated = datedMatch ? datedMatch[1].replace(/[/-]/g, '.') : todayDotted()
  if (!datedMatch) warnings.push('Could not find the quotation date — defaulted to today.')

  const slMatch = /(?:SI\.?\s*No\.?|Sl\.?\s*No\.?|Quotation\s*No\.?)\s*:?\s*([A-Za-z0-9/_-]+)/i.exec(
    allText,
  )
  const slNo = slMatch ? slMatch[1].trim() : ''

  const refMatch = /\bRef\s*:?\s*([^\n]+?)(?:\s+Ref\.?\s*Date|$)/i.exec(allText)
  const ref = refMatch ? clean(refMatch[1]).replace(/^:/, '').trim() : ''

  const refDateMatch = /Ref\.?\s*Date\s*:?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/i.exec(allText)
  const refDate = refDateMatch ? refDateMatch[1].replace(/[/-]/g, '.') : ''

  const subMatch = /\bSub\s*:?\s*(.+)/i.exec(allText)
  const subject = subMatch ? clean(subMatch[1]) : ''

  const gstMatch = /GST\s*(\d+(?:\.\d+)?)\s*%/i.exec(allText)
  const gstRate = gstMatch ? Number(gstMatch[1]) || 18 : 18

  // Extract buyer name & address: look after "To," / "M/s" up to Sub / Dear Sir / Ref / Table header
  let buyerName = ''
  const buyerAddress: string[] = []
  const toIdx = allRows.findIndex((r) => /^(To\s*,?|M\/s\.?)/i.test(r.text))
  if (toIdx >= 0) {
    const first = clean(allRows[toIdx].text.replace(/^(To\s*,?|M\/s\.?)\s*/i, ''))
    const addrLines: string[] = first ? [first] : []
    for (let i = toIdx + 1; i < Math.min(allRows.length, toIdx + 8); i++) {
      const t = allRows[i].text
      if (/^(Sub\s*:|Ref\s*:|Dear\s+Sir|S\.?\s*No\.?|SI\.?\s*No\.?)/i.test(t)) break
      if (/(Dated|Date)\s*:/i.test(t) && addrLines.length > 0) break
      const cleaned = clean(
        t
          .replace(/^(Dated|Date|SI\.?\s*No\.?|Ref\.?\s*Date|Ref)\s*:.*$/i, '')
          .replace(/^M\/s\.?\s*/i, ''),
      )
      if (cleaned) addrLines.push(cleaned)
    }
    if (addrLines.length) {
      buyerName = addrLines[0]
      buyerAddress.push(...addrLines.slice(1))
    }
  }
  if (!buyerName) warnings.push('Could not extract company name automatically — please select or type it.')

  // Extract table items across pages
  const items: QuoteItem[] = []
  let inTable = false
  let rateColX = 0
  let unitColX = 0
  let hsnColX = 0

  for (const pageRows of pages) {
    for (const row of pageRows) {
      if (/S\.?\s*No\.?/i.test(row.text) && /(Particulars|Description)/i.test(row.text)) {
        inTable = true
        for (const c of row.cells) {
          if (/HSN/i.test(c.str)) hsnColX = c.x
          if (/^(Unit|QTY)$/i.test(c.str.trim())) unitColX = c.x
          if (/^(Unit Price|EACH|Rate)$/i.test(c.str.trim())) rateColX = c.x
        }
        continue
      }
      if (!inTable) continue
      if (/^(TERMS|Thanking you|Sub\s*Total|Total\b)/i.test(row.text)) {
        inTable = false
        continue
      }
      if (/^GST\s+\d+%(\s+Extra)?$/i.test(row.text)) continue

      // Check if row starts with a serial number (e.g., "1", "2", "10")
      const firstCell = row.cells[0]
      if (!firstCell || !/^\d{1,3}$/.test(firstCell.str.trim())) {
        // Continuation line of previous item description
        if (items.length && row.cells.length <= 2 && row.cells[0].x < (hsnColX || 260)) {
          items[items.length - 1].description = clean(
            `${items[items.length - 1].description} ${row.text}`,
          )
        }
        continue
      }

      // Parse columns using x-coordinates if available, otherwise fallback to token tail
      const rest = row.cells.slice(1)
      if (!rest.length) continue

      let desc = ''
      let hsn = ''
      let unit = ''
      let rate = 0

      if (hsnColX && unitColX && rateColX) {
        const descCells: string[] = []
        const hsnCells: string[] = []
        const unitCells: string[] = []
        const rateCells: string[] = []
        for (const c of rest) {
          if (c.x < hsnColX - 12) descCells.push(c.str)
          else if (c.x < unitColX - 10) hsnCells.push(c.str)
          else if (c.x < rateColX - 10) unitCells.push(c.str)
          else if (c.x < rateColX + 48) rateCells.push(c.str)
        }
        desc = clean(descCells.join(' '))
        hsn = clean(hsnCells.join(' '))
        unit = clean(unitCells.join(' '))
        rate = parseNum(rateCells.join(''))
      } else {
        desc = clean(rest.map((c) => c.str).join(' '))
      }

      if (desc) {
        items.push({
          lineId: newId('q'),
          productId: null,
          description: desc,
          hsn,
          qty: 1,
          unit,
          rate,
          kind: 'goods',
        })
      }
    }
  }

  if (!items.length) {
    warnings.push('Could not extract line items from the table — please add or verify them below.')
  }

  // Extract terms
  const terms: QuoteMeta['terms'] = []
  const termsIdx = allRows.findIndex((r) => /TERMS\s*&\s*CONDITIONS/i.test(r.text))
  if (termsIdx >= 0) {
    for (let i = termsIdx + 1; i < allRows.length; i++) {
      const t = allRows[i].text
      if (/^(Thanking you|Truly yours|For\s+Naveen)/i.test(t)) break
      const matchedLabel = KNOWN_TERMS.find((lbl) =>
        new RegExp(`^${lbl.replace('&', '\\s*&\\s*')}\\b`, 'i').test(t),
      )
      if (matchedLabel) {
        const val = clean(
          t.replace(new RegExp(`^${matchedLabel.replace('&', '\\s*&\\s*')}\\s*:?\\s*`, 'i'), ''),
        )
        const row = newTermRow(matchedLabel === 'P&F' ? 'P & F' : matchedLabel)
        row.value = val
        terms.push(row)
      }
    }
  }

  return {
    fileName: file.name,
    template,
    buyerName,
    buyerAddress,
    dated,
    slNo,
    ref,
    refDate,
    subject,
    gstRate,
    items,
    terms,
    warnings,
  }
}
