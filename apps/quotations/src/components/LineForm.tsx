import { useState } from 'react'
import type { Product } from '@naveen/shared/types'
import type { QuoteItem } from '@naveen/shared/quote'
import { unitChoices } from '@naveen/shared/units'
import { Button, Field, Input, Modal, Select } from '@naveen/shared/ui'

const stripQtyPrefix = (unitText: string, fallback: string) => {
  const cleaned = unitText.replace(/^\s*\d+(?:\.\d+)?\s+/, '').trim()
  return cleaned || fallback
}

/**
 * Asks for quantity, unit and rate when a product is tapped in the Quotations
 * catalogue (mirroring Billing's LineForm). If the product is already on the
 * quotation, pre-fills its current values and updates in place.
 */
export default function LineForm({
  product,
  existing,
  onAdd,
  onClose,
}: {
  product: Product
  existing: QuoteItem | null
  onAdd: (values: { qty: number; unit: string; rate: number }) => void
  onClose: () => void
}) {
  const isService = product.kind === 'service'
  const baseUnit = existing
    ? stripQtyPrefix(existing.unit, product.unit || 'No')
    : product.unit || 'No'

  const [qty, setQty] = useState(String(existing?.qty ?? 1))
  const [unit, setUnit] = useState(baseUnit)
  const [rate, setRate] = useState(String(existing?.rate ?? product.rate ?? 0))

  const submit = () => {
    const n = Number(qty)
    const r = Number(rate)
    onAdd({
      qty: isService ? 1 : Number.isFinite(n) && n > 0 ? n : 1,
      unit: unit.trim() || 'No',
      rate: Number.isFinite(r) && r >= 0 ? r : 0,
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={product.name}
      subtitle={
        existing
          ? 'Already on this quotation — change it here, or close and leave it as it is.'
          : `HSN ${product.hsn || '—'} · GST ${product.gstRate}%`
      }
      width="max-w-md"
    >
      <div className="space-y-4">
        {isService ? (
          <Field label="Amount" hint="A service is one line, with no quantity.">
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              autoFocus
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
            />
          </Field>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity">
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                autoFocus
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
              />
            </Field>
            <Field label="Unit">
              <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
                {unitChoices(baseUnit).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="col-span-2">
              <Field label="Rate" hint="Per unit, before GST.">
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={rate}
                  onChange={(e) => setRate(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                />
              </Field>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit}>
            {existing ? 'Update line' : 'Add to quotation'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
