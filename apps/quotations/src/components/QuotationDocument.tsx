import { Fragment, useState } from 'react'
import type { Company, Seller } from '@naveen/shared/types'
import type { QuoteItem, QuoteMeta } from '@naveen/shared/quote'
import {
  calcQuote,
  effectiveItemDiscount,
  quoteLineValue,
} from '@naveen/shared/quote'
import { grouped, rateText } from '@naveen/shared/format'

interface Props {
  meta: QuoteMeta
  seller: Seller
  buyer: Company | null
  items: QuoteItem[]
  className?: string
  /**
   * The authorised signature to print. Left out when they would rather sign
   * the sheet by hand after printing — the space stays the same either way,
   * so the page does not shift when it is turned off.
   */
  signature?: string | null
  /**
   * The company seal to print beneath the signature. Left out when they would
   * rather stamp the sheet by hand after printing.
   */
  seal?: string | null
  /** turns table cells into direct inline inputs on the live preview */
  editable?: boolean
  onPatchItem?: (lineId: string, patch: Partial<QuoteItem>) => void
  onAddInlineItem?: (item: Omit<QuoteItem, 'lineId'>) => void
  onChangeNote?: (note: string) => void
  /** blank rows, so a short quotation still fills the sheet like the sample */
  fillTo?: number

  /*
    Paging. A quotation of twenty lines does not fit one A4, so it is
    printed as several of these, each one a whole sheet with the firm's
    letterhead on it.

    items is this page's lines. Everything that has to reckon with the whole
    quotation — the totals, and the line numbers, which carry on counting
    across pages rather than restarting — is told about the whole of it
    separately.
  */
  /** the lines in full, when items is only this page's share of them */
  allItems?: QuoteItem[]
  /** how many lines came before, so numbering continues */
  startNo?: number
  /*
    The letterhead, the consignee and the covering sentence are printed on
    every page rather than the first. Partly because a continuation sheet
    that does not say who it is for is a loose piece of paper, and partly
    because it keeps every page the same shape — which is what lets the
    split be worked out once, from one measurement, instead of rendering
    each candidate page to see whether it fits.
  */
  /** totals, terms and the sign-off: last page only */
  foot?: boolean
  /** [2, 3] prints "Page 2 of 3"; left out, nothing is printed */
  pageOf?: [number, number] | null
}

/**
 * The printed quotation, in whichever of the firm's two layouts was chosen.
 *
 * They are genuinely two documents, not one with switches: the spares sheet
 * prices the job and totals it, the machine sheet quotes against each line
 * and says "GST 18% Extra" instead of adding anything up. Even the headings
 * differ — Particulars against DESCRIPTION, Unit Price against EACH — so the
 * tables are written out separately rather than driven from a table of
 * labels. It is more lines of code and far easier to hold against the
 * samples.
 *
 * The geometry is in quotation.css, measured off their own PDFs.
 */
export default function QuotationDocument({
  meta,
  seller,
  buyer,
  items,
  className = '',
  signature = null,
  seal = null,
  editable = false,
  onPatchItem,
  onAddInlineItem,
  onChangeNote,
  fillTo = 0,
  allItems,
  startNo = 0,
  foot = true,
  pageOf = null,
}: Props) {
  const machine = meta.template === 'machine'
  const discEnabled = Boolean(meta.discountEnabled)
  const discOpts = { enabled: discEnabled, percent: meta.discountPercent ?? 0 }
  // the totals are of the whole quotation, not of the lines on this page
  const calc = calcQuote(allItems ?? items, meta.gstRate, discOpts)
  /*
    Blank rows pad a short quotation out so it looks like the firm's sample.
    A quotation long enough to need a second page does not need padding on
    any of them — the pages are already full, and padding the last one just
    pushes the totals down a sheet that is mostly empty space.
  */
  const blanks = foot && !pageOf ? Math.max(0, fillTo - items.length) : 0
  const fillCount = editable && foot && onAddInlineItem ? Math.max(0, blanks - 1) : blanks
  const noteBlock =
    foot && (editable || meta.note?.trim()) ? (
      <div className="q-desc-note">
        {editable ? (
          <textarea
            rows={2}
            value={meta.note ?? ''}
            onChange={(e) => onChangeNote?.(e.target.value)}
            placeholder="Type any instructions or notes…"
            className="quo-in quo-note"
          />
        ) : (
          <div className="q-desc-note-text">{meta.note}</div>
        )}
      </div>
    ) : null

  return (
    <div
      className={`quo ${machine ? 'quo-machine' : 'quo-spares'} ${discEnabled ? 'quo-disc' : ''} ${className}`}
    >
      <div className="quo-box">
        <div className="quo-inner">
          <div className="quo-seller">
            <div className="name">{seller.name}</div>
            {seller.addressLines.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
            <div>{seller.cell}</div>
            {/* the spares sheet leaves the email off; the machine one carries it */}
            {machine ? <div>{seller.email}</div> : null}
            <div>{seller.gstin}</div>
          </div>

          <div className="quo-title">QUOTATION</div>

          {machine ? (
            <>
              <div className="quo-date-line">Date : {meta.dated}</div>
              <div className="quo-to">To</div>
              <div className="quo-to-address">
                {buyer ? (
                  <>
                    <div>{buyer.name},</div>
                    {buyer.addressLines.map((l, i) => (
                      <div key={i}>{l}</div>
                    ))}
                  </>
                ) : (
                  <div>&nbsp;</div>
                )}
              </div>
              {meta.subject ? <div className="quo-subject">Sub: {meta.subject}</div> : null}
            </>
          ) : (
            <div className="quo-head">
              <div className="quo-head-left">
                <div>Consignee</div>
                {buyer ? (
                  <>
                    <div>{buyer.name},</div>
                    {buyer.addressLines.map((l, i) => (
                      <div key={i}>{l}</div>
                    ))}
                  </>
                ) : null}
              </div>
              <div className="quo-head-right">
                <div className="quo-ref">
                  <span>SI No</span>
                  <span>:</span>
                  <span>{meta.slNo}</span>
                  <span>Date</span>
                  <span>:</span>
                  <span>{meta.dated}</span>
                  <span>Ref</span>
                  <span>:</span>
                  <span>{meta.ref}</span>
                  <span>Date</span>
                  <span>:</span>
                  <span>{meta.refDate}</span>
                </div>
              </div>
            </div>
          )}

          <div className="quo-greeting">
            <div>Dear Sir,</div>
            <div className="lead">
              We thank you for the enquiry and interest shown in our{' '}
              {machine ? 'products' : 'Products'} and have pleasure in quoting the following :
            </div>
          </div>

          {machine ? (
            <table className="quo-items">
              <thead>
                <tr>
                  <th className="c-sl">SL NO.</th>
                  <th className="c-desc">DESCRIPTION</th>
                  <th className="c-hsn">HSN/SAC</th>
                  <th className="c-unit">QTY</th>
                  <th className="c-rate">EACH</th>
                  {discEnabled ? <th className="c-disc">Disc %</th> : null}
                  <th className="c-value">AMOUNT (R.S)</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <ItemRow
                    key={item.lineId}
                    no={startNo + i + 1}
                    item={item}
                    discEnabled={discEnabled}
                    discOpts={discOpts}
                    editable={editable}
                    onPatch={onPatchItem}
                  />
                ))}
                {foot ? (
                  <tr className="q-extra">
                    <td className="c-sl">&nbsp;</td>
                    <td className="c-desc">GST {meta.gstRate}% Extra</td>
                    <td className="c-hsn" />
                    <td className="c-unit" />
                    <td className="c-rate" />
                    {discEnabled ? <td className="c-disc" /> : null}
                    <td className="c-value" />
                  </tr>
                ) : null}
                {editable && foot && onAddInlineItem ? (
                  <InlineNewRow discEnabled={discEnabled} onAdd={onAddInlineItem} />
                ) : null}
                {fillCount > 0 ? (
                  Array.from({ length: fillCount }, (_, i) => (
                    <tr className="q-fill" key={`b${i}`}>
                      <td className="c-sl">&nbsp;</td>
                      <td className="c-desc">{i === 0 ? noteBlock : null}</td>
                      <td className="c-hsn" />
                      <td className="c-unit" />
                      <td className="c-rate" />
                      {discEnabled ? <td className="c-disc" /> : null}
                      <td className="c-value" />
                    </tr>
                  ))
                ) : noteBlock ? (
                  <tr className="q-fill">
                    <td className="c-sl">&nbsp;</td>
                    <td className="c-desc">{noteBlock}</td>
                    <td className="c-hsn" />
                    <td className="c-unit" />
                    <td className="c-rate" />
                    {discEnabled ? <td className="c-disc" /> : null}
                    <td className="c-value" />
                  </tr>
                ) : null}
                {foot ? (
                  <tr className="q-band">
                    <td className="c-sl">&nbsp;</td>
                    <td className="c-desc" />
                    <td className="c-hsn" />
                    <td className="c-unit" />
                    <td className="c-rate" />
                    {discEnabled ? <td className="c-disc" /> : null}
                    <td className="c-value" />
                  </tr>
                ) : null}
              </tbody>
            </table>
          ) : (
            <table className="quo-items">
              <thead>
                <tr>
                  <th className="c-sl">S.No.</th>
                  <th className="c-desc">Particulars</th>
                  <th className="c-hsn">HSN/SAC</th>
                  <th className="c-unit">Unit</th>
                  <th className="c-rate">Unit Price</th>
                  {discEnabled ? <th className="c-disc">Disc %</th> : null}
                  <th className="c-value">Value</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <ItemRow
                    key={item.lineId}
                    no={startNo + i + 1}
                    item={item}
                    discEnabled={discEnabled}
                    discOpts={discOpts}
                    editable={editable}
                    onPatch={onPatchItem}
                  />
                ))}
                {editable && foot && onAddInlineItem ? (
                  <InlineNewRow discEnabled={discEnabled} onAdd={onAddInlineItem} />
                ) : null}
                {fillCount > 0 ? (
                  Array.from({ length: fillCount }, (_, i) => (
                    <tr className="q-fill" key={`b${i}`}>
                      <td className="c-sl">&nbsp;</td>
                      <td className="c-desc">{i === 0 ? noteBlock : null}</td>
                      <td className="c-hsn" />
                      <td className="c-unit" />
                      <td className="c-rate" />
                      {discEnabled ? <td className="c-disc" /> : null}
                      <td className="c-value" />
                    </tr>
                  ))
                ) : noteBlock ? (
                  <tr className="q-fill">
                    <td className="c-sl">&nbsp;</td>
                    <td className="c-desc">{noteBlock}</td>
                    <td className="c-hsn" />
                    <td className="c-unit" />
                    <td className="c-rate" />
                    {discEnabled ? <td className="c-disc" /> : null}
                    <td className="c-value" />
                  </tr>
                ) : null}
                {foot ? (
                  <>
                    <tr className="q-sub">
                      <td className="c-sl" />
                      <td className="c-desc" />
                      <td className="c-hsn" />
                      <td className="c-unit" />
                      <td className="c-rate" />
                      {discEnabled ? <td className="c-disc" /> : null}
                      <td className="c-value">{grouped(calc.subTotal)}</td>
                    </tr>
                    <tr className="q-gst">
                      <td className="c-sl" />
                      <td className="c-desc">GST {meta.gstRate}%</td>
                      <td className="c-hsn" />
                      <td className="c-unit" />
                      <td className="c-rate" />
                      {discEnabled ? <td className="c-disc" /> : null}
                      <td className="c-value">{grouped(calc.gst)}</td>
                    </tr>
                    <tr className="q-total">
                      <td className="c-sl" />
                      <td className="c-desc" />
                      <td className="c-hsn" />
                      <td className="c-unit" />
                      <td className="c-rate">Total</td>
                      {discEnabled ? <td className="c-disc" /> : null}
                      <td className="c-value">{grouped(calc.total)}</td>
                    </tr>
                  </>
                ) : null}
              </tbody>
            </table>
          )}

          {pageOf ? (
            <div className="quo-page">
              Page {pageOf[0]} of {pageOf[1]}
              {pageOf[0] < pageOf[1] ? ' — continued overleaf' : ''}
            </div>
          ) : null}

          {/* no terms, no heading — an empty TERMS block would look like a mistake */}
          <div
            className="quo-terms"
            style={foot && meta.terms.length ? undefined : { display: 'none' }}
          >
            {machine ? (
              <div className="t-head-band">TERMS &amp; CONDITIONS</div>
            ) : (
              <div>
                <span className="t-head-left">TERMS &amp; CONDITIONS</span>
              </div>
            )}

            {/*
              Whatever rows this quotation was given, in the order they were
              added. A job with nothing to say about warranty has no Warranty
              line at all, rather than an empty one.
            */}
            <dl>
              {meta.terms.map((t) => (
                <Fragment key={t.id}>
                  <dt>{t.label}</dt>
                  <dd>{t.value}</dd>
                </Fragment>
              ))}
            </dl>
          </div>

          <div className="quo-close" style={foot ? undefined : { display: 'none' }}>
            <div>Thanking you,</div>
            <div>Truly yours,</div>
            <div style={{ marginTop: '2mm' }}>For {seller.name.replace(/^NAVEEN/, 'Naveen')},</div>

              <div className="quo-sign">
              <div className="quo-sign-slot">
                {seal ? <img className="seal-img" src={seal} alt="" /> : null}
                {signature ? <img className="signature-img" src={signature} alt="" /> : null}
              </div>
              <div className="rule" />
              <div>{meta.signatory}</div>
              <div>{meta.signatoryTitle}</div>
              <div>{meta.signatoryCell}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function ItemRow({
  no,
  item,
  discEnabled,
  discOpts,
  editable,
  onPatch,
}: {
  no: number
  item: QuoteItem
  discEnabled: boolean
  discOpts: { enabled: boolean; percent: number }
  editable: boolean
  onPatch?: (lineId: string, patch: Partial<QuoteItem>) => void
}) {
  const [editingRate, setEditingRate] = useState<string | null>(null)
  const pct = effectiveItemDiscount(item, discOpts)
  const val = quoteLineValue(item, discOpts)

  if (!editable) {
    return (
      <tr className="q-item">
        <td className="c-sl">{no}</td>
        <td className="c-desc">{item.description}</td>
        <td className="c-hsn">{item.hsn}</td>
        <td className="c-unit">{item.unit}</td>
        <td className="c-rate">{rateText(item.rate)}</td>
        {discEnabled ? <td className="c-disc">{pct ? `${pct}%` : '—'}</td> : null}
        <td className="c-value">{grouped(val)}</td>
      </tr>
    )
  }

  return (
    <tr className="q-item">
      <td className="c-sl">{no}</td>
      <td className="c-desc">
        <input
          type="text"
          value={item.description}
          placeholder="Description…"
          onChange={(e) => onPatch?.(item.lineId, { description: e.target.value })}
          className="quo-in"
        />
      </td>
      <td className="c-hsn">
        <input
          type="text"
          value={item.hsn}
          placeholder="HSN"
          onChange={(e) => onPatch?.(item.lineId, { hsn: e.target.value })}
          className="quo-in"
        />
      </td>
      <td className="c-unit">
        <input
          type="text"
          value={item.unit}
          placeholder="Unit"
          onChange={(e) => onPatch?.(item.lineId, { unit: e.target.value })}
          className="quo-in"
        />
      </td>
      <td className="c-rate">
        <input
          type="text"
          inputMode="decimal"
          value={editingRate !== null ? editingRate : item.rate ? rateText(item.rate) : ''}
          placeholder="0"
          onFocus={() => setEditingRate(item.rate ? String(item.rate) : '')}
          onChange={(e) => setEditingRate(e.target.value)}
          onBlur={() => {
            if (editingRate !== null) {
              const n = Number(editingRate.replace(/,/g, ''))
              if (!Number.isNaN(n)) onPatch?.(item.lineId, { rate: n })
              setEditingRate(null)
            }
          }}
          className="quo-in"
        />
      </td>
      {discEnabled ? (
        <td className="c-disc">
          <input
            type="text"
            inputMode="decimal"
            value={pct ? String(pct) : ''}
            placeholder="0"
            onChange={(e) => {
              const v = Math.max(0, Math.min(100, Number(e.target.value) || 0))
              onPatch?.(item.lineId, { discountPercent: v })
            }}
            className="quo-in"
          />
        </td>
      ) : null}
      <td className="c-value">{grouped(val)}</td>
    </tr>
  )
}

function InlineNewRow({
  discEnabled,
  onAdd,
}: {
  discEnabled: boolean
  onAdd: (item: Omit<QuoteItem, 'lineId'>) => void
}) {
  const [desc, setDesc] = useState('')
  const [hsn, setHsn] = useState('')
  const [unit, setUnit] = useState('')
  const [rate, setRate] = useState('')

  const commit = () => {
    const clean = desc.trim()
    if (!clean && !hsn.trim() && !unit.trim() && !rate.trim()) return
    onAdd({
      productId: null,
      description: clean,
      hsn: hsn.trim(),
      qty: 1,
      unit: unit.trim(),
      rate: Number(rate.replace(/,/g, '')) || 0,
      kind: 'goods',
    })
    setDesc('')
    setHsn('')
    setUnit('')
    setRate('')
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    }
  }

  return (
    <tr className="q-fill">
      <td className="c-sl">+</td>
      <td className="c-desc">
        <input
          type="text"
          value={desc}
          placeholder="Type item here to add…"
          onChange={(e) => setDesc(e.target.value)}
          onBlur={commit}
          onKeyDown={onKey}
          className="quo-in"
        />
      </td>
      <td className="c-hsn">
        <input
          type="text"
          value={hsn}
          placeholder="HSN"
          onChange={(e) => setHsn(e.target.value)}
          onKeyDown={onKey}
          className="quo-in"
        />
      </td>
      <td className="c-unit">
        <input
          type="text"
          value={unit}
          placeholder="Unit"
          onChange={(e) => setUnit(e.target.value)}
          onKeyDown={onKey}
          className="quo-in"
        />
      </td>
      <td className="c-rate">
        <input
          type="text"
          inputMode="decimal"
          value={rate}
          placeholder="Rate"
          onChange={(e) => setRate(e.target.value)}
          onBlur={commit}
          onKeyDown={onKey}
          className="quo-in"
        />
      </td>
      {discEnabled ? <td className="c-disc" /> : null}
      <td className="c-value" />
    </tr>
  )
}
