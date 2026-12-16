import { useRef, useState } from 'react'
import {
  calcQuote,
  emptyQuoteMeta,
  type QuoteItem,
  type QuoteTemplate,
  type Quotation,
} from '@naveen/shared/quote'
import type { Company } from '@naveen/shared/types'
import { HOME_STATE } from '@naveen/shared/seller'
import { newId, saveQuotation } from '@naveen/shared/store'
import { money } from '@naveen/shared/format'
import { Button, Card, CardHead, Field, Input, Modal, SearchSelect, Select, TextArea } from '@naveen/shared/ui'
import { parseQuotationPdf, type ParsedQuotationPdf } from './lib/parseQuotationPdf'

export default function PdfImportCard({
  existing,
  companies,
  onRestored,
}: {
  existing: Quotation[]
  companies: Company[]
  onRestored: () => Promise<void> | void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [queue, setQueue] = useState<ParsedQuotationPdf[]>([])
  const [status, setStatus] = useState('')

  const handleFiles = async (files: FileList | null) => {
    if (!files || !files.length) return
    setError('')
    setStatus('')
    setBusy(true)
    try {
      const parsed: ParsedQuotationPdf[] = []
      for (const file of Array.from(files)) {
        parsed.push(await parseQuotationPdf(file))
      }
      setQueue(parsed)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read that PDF file.')
    } finally {
      setBusy(false)
    }
  }

  const current = queue[0] ?? null

  return (
    <>
      <Card className="mt-5">
        <CardHead
          title="Restore from quotation PDF"
          subtitle="Upload previously downloaded quotation PDFs to extract and restore them into Saved quotations."
        />
        <div className="px-4 py-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <input
              ref={picker}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files)
                e.target.value = ''
              }}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => picker.current?.click()}
            >
              {busy ? 'Reading PDF…' : 'Upload quotation PDF'}
            </Button>
            <span className="text-[12.5px] text-muted">
              You can review and correct any extracted details before saving.
            </span>
          </div>

          {error ? (
            <p className="mt-3 rounded-xl2 bg-clay/10 px-3.5 py-2.5 text-[12.5px] font-medium text-clay">
              {error}
            </p>
          ) : null}
          {status ? (
            <p className="mt-3 rounded-xl2 bg-sage/12 px-3.5 py-2.5 text-[12.5px] font-semibold text-sage">
              {status}
            </p>
          ) : null}
        </div>
      </Card>

      {current ? (
        <ReviewPdfModal
          key={current.fileName + queue.length}
          parsed={current}
          remaining={queue.length - 1}
          existing={existing}
          companies={companies}
          onCancel={() => setQueue((q) => q.slice(1))}
          onSaved={async (name) => {
            await onRestored()
            setQueue((q) => q.slice(1))
            setStatus(`Restored quotation for ${name} into Saved quotations.`)
          }}
        />
      ) : null}
    </>
  )
}

function ReviewPdfModal({
  parsed,
  remaining,
  existing,
  companies,
  onCancel,
  onSaved,
}: {
  parsed: ParsedQuotationPdf
  remaining: number
  existing: Quotation[]
  companies: Company[]
  onCancel: () => void
  onSaved: (buyerName: string) => Promise<void>
}) {
  const matchedCompany = companies.find(
    (c) =>
      parsed.buyerName &&
      c.name.trim().toLowerCase() === parsed.buyerName.trim().toLowerCase(),
  )

  const [template, setTemplate] = useState<QuoteTemplate>(parsed.template)
  const [companyId, setCompanyId] = useState(matchedCompany?.id ?? '')
  const [buyerName, setBuyerName] = useState(matchedCompany?.name ?? parsed.buyerName)
  const [buyerAddress, setBuyerAddress] = useState(
    (matchedCompany?.addressLines ?? parsed.buyerAddress).join('\n'),
  )
  const [dated, setDated] = useState(parsed.dated)
  const [slNo, setSlNo] = useState(parsed.slNo)
  const [ref, setRef] = useState(parsed.ref)
  const refDate = parsed.refDate
  const [subject, setSubject] = useState(parsed.subject)
  const [gstRate, setGstRate] = useState(String(parsed.gstRate))
  const [items, setItems] = useState<QuoteItem[]>(
    parsed.items.length
      ? parsed.items
      : [
          {
            lineId: newId('q'),
            productId: null,
            description: '',
            hsn: '',
            qty: 1,
            unit: '',
            rate: 0,
            kind: 'goods',
          },
        ],
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const gstNum = Number(gstRate) || 0
  const calc = calcQuote(items, gstNum)
  const computedTotal = template === 'machine' ? calc.subTotal : calc.total

  const duplicate = existing.find((q) => {
    const sameBuyer = q.buyer.name.trim().toLowerCase() === buyerName.trim().toLowerCase()
    const sameDate = q.meta.dated.trim() === dated.trim()
    if (slNo.trim() && q.meta.slNo.trim()) {
      return sameBuyer && sameDate && q.meta.slNo.trim() === slNo.trim()
    }
    return sameBuyer && sameDate && Math.abs(q.total - computedTotal) < 0.5
  })

  const patchItem = (lineId: string, patch: Partial<QuoteItem>) =>
    setItems((list) => list.map((i) => (i.lineId === lineId ? { ...i, ...patch } : i)))

  const restore = async () => {
    const cleanName = buyerName.trim()
    if (!cleanName) {
      setError('Company name is required.')
      return
    }
    const validItems = items.filter((i) => i.description.trim())
    if (!validItems.length) {
      setError('Add at least one item line with a description.')
      return
    }
    if (duplicate) {
      setError(
        `A quotation for "${duplicate.buyer.name}" on ${duplicate.meta.dated}${
          duplicate.meta.slNo ? ` (No ${duplicate.meta.slNo})` : ''
        } is already saved. Change the number/date if this is a different quotation.`,
      )
      return
    }

    setSaving(true)
    setError('')
    try {
      const defaults = emptyQuoteMeta(template, dated)
      const picked = companies.find((c) => c.id === companyId)
      const buyer: Company = picked
        ? {
            ...picked,
            name: cleanName,
            addressLines: buyerAddress
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean),
          }
        : {
            id: newId('c'),
            name: cleanName,
            addressLines: buyerAddress
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean),
            gstin: '',
            state: HOME_STATE,
            active: true,
          }

      const record: Quotation = {
        id: newId('q'),
        meta: {
          ...defaults,
          template,
          dated: dated.trim(),
          slNo: slNo.trim(),
          ref: ref.trim(),
          refDate: refDate.trim(),
          subject: subject.trim(),
          gstRate: gstNum,
          terms: parsed.terms.length ? parsed.terms : defaults.terms,
        },
        buyer,
        items: validItems,
        total: computedTotal,
        createdAt: new Date().toISOString(),
      }
      await saveQuotation(record)
      await onSaved(cleanName)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not restore quotation.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onCancel}
      title={`Review restored PDF: ${parsed.fileName}`}
      subtitle={
        remaining > 0
          ? `${remaining} more PDF${remaining > 1 ? 's' : ''} queued after this one.`
          : 'Verify the extracted details before saving into Saved quotations.'
      }
      width="max-w-3xl"
    >
      <div className="space-y-4">
        {parsed.warnings.length ? (
          <div className="rounded-xl2 border border-copper/40 bg-copper/8 px-3.5 py-2.5 text-[12.5px] text-ink-2">
            {parsed.warnings.map((w, idx) => (
              <div key={idx}>• {w}</div>
            ))}
          </div>
        ) : null}

        {duplicate ? (
          <div className="rounded-xl2 border border-clay/30 bg-clay/10 px-3.5 py-2.5 text-[12.5px] font-medium text-clay">
            Duplicate detected: a quotation for <b>{duplicate.buyer.name}</b> dated{' '}
            <b>{duplicate.meta.dated}</b> already exists in Saved quotations.
          </div>
        ) : null}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <Field label="Match existing company (optional)" className="sm:col-span-2">
            <SearchSelect
              value={companyId}
              onChange={(id) => {
                setCompanyId(id)
                const c = companies.find((x) => x.id === id)
                if (c) {
                  setBuyerName(c.name)
                  setBuyerAddress(c.addressLines.join('\n'))
                }
              }}
              options={companies.map((c) => ({ value: c.id, label: `${c.name} — ${c.state}` }))}
              placeholder="Pick an existing company or edit below…"
              searchPlaceholder="Search company…"
            />
          </Field>

          <Field label="Company name">
            <Input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} />
          </Field>

          <Field label="Template">
            <Select
              value={template}
              onChange={(e) => setTemplate(e.target.value as QuoteTemplate)}
            >
              <option value="spares">Spares (prices &amp; totals)</option>
              <option value="machine">Machine (GST extra)</option>
            </Select>
          </Field>

          <Field label="Address" className="sm:col-span-2">
            <TextArea
              rows={2}
              value={buyerAddress}
              onChange={(e) => setBuyerAddress(e.target.value)}
            />
          </Field>

          <Field label="Dated">
            <Input value={dated} onChange={(e) => setDated(e.target.value)} />
          </Field>
          <Field label="SI No">
            <Input value={slNo} onChange={(e) => setSlNo(e.target.value)} />
          </Field>
          <Field label="Ref">
            <Input value={ref} onChange={(e) => setRef(e.target.value)} />
          </Field>
          <Field label="GST %">
            <Input value={gstRate} onChange={(e) => setGstRate(e.target.value)} />
          </Field>
          {template === 'machine' ? (
            <Field label="Subject" className="sm:col-span-2">
              <Input value={subject} onChange={(e) => setSubject(e.target.value)} />
            </Field>
          ) : null}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.09em] text-muted">
              Extracted items ({items.length}) · Total {money(computedTotal)}
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setItems((list) => [
                  ...list,
                  {
                    lineId: newId('q'),
                    productId: null,
                    description: '',
                    hsn: '',
                    qty: 1,
                    unit: '',
                    rate: 0,
                    kind: 'goods',
                  },
                ])
              }
            >
              + Add line
            </Button>
          </div>
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {items.map((it) => (
              <div key={it.lineId} className="rounded-xl2 border border-line bg-bone/50 p-2.5">
                <Input
                  value={it.description}
                  placeholder="Description"
                  onChange={(e) => patchItem(it.lineId, { description: e.target.value })}
                />
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <Input
                    value={it.hsn}
                    placeholder="HSN"
                    onChange={(e) => patchItem(it.lineId, { hsn: e.target.value })}
                  />
                  <Input
                    value={it.unit}
                    placeholder="Unit"
                    onChange={(e) => patchItem(it.lineId, { unit: e.target.value })}
                  />
                  <Input
                    value={String(it.rate)}
                    placeholder="Rate"
                    onChange={(e) => patchItem(it.lineId, { rate: Number(e.target.value) || 0 })}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {error ? <p className="text-[12.5px] font-semibold text-clay">{error}</p> : null}

        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button variant="ghost" onClick={onCancel} disabled={saving}>
            Skip
          </Button>
          <Button onClick={() => void restore()} disabled={saving || Boolean(duplicate)}>
            {saving ? 'Restoring…' : 'Restore & Save'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
