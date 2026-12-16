import { useMemo, useState } from 'react'
import type { Quotation } from '@naveen/shared/quote'
import { money } from '@naveen/shared/format'
import { Button, Card, Empty, Input } from '@naveen/shared/ui'

/**
 * Reuse any past quotation as a starting point for a brand-new one.
 *
 * Picking a quotation here copies its company, items and terms into a fresh
 * draft with a new ID — saving it always creates a new record and leaves the
 * original untouched.
 */
export default function UseAgainPage({
  quotations,
  onUseAgain,
  onNew,
}: {
  quotations: Quotation[]
  onUseAgain: (q: Quotation) => void
  onNew: () => void
}) {
  const [q, setQ] = useState('')

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return quotations
    return quotations.filter((x) =>
      `${x.buyer.name} ${x.meta.slNo} ${x.meta.dated} ${x.meta.ref} ${x.meta.subject} ${x.items
        .map((i) => `${i.description} ${i.hsn}`)
        .join(' ')}`
        .toLowerCase()
        .includes(t),
    )
  }, [quotations, q])

  return (
    <div className="anim-rise mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[30px] font-semibold leading-none tracking-tight text-ink">
            Use again
          </h1>
          <p className="mt-1.5 text-[13px] text-muted">
            Pick any previous quotation to start a new copy — the original stays untouched.
          </p>
        </div>
        <Button size="sm" onClick={onNew}>
          Blank quotation
        </Button>
      </header>

      <div className="relative mb-4">
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
          <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by company, number, date, ref or product…"
          className="pl-10"
        />
      </div>

      {!quotations.length ? (
        <Card>
          <Empty
            title="No saved quotations yet"
            note="Once you save a quotation or import an old PDF in Settings, it will appear here to reuse."
          />
        </Card>
      ) : !shown.length ? (
        <Card>
          <Empty title="Nothing matches that" note="Try the company name, quotation number or product." />
        </Card>
      ) : (
        <div className="space-y-2.5">
          {shown.map((x) => (
            <Card key={x.id}>
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-4 py-3.5 sm:px-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold text-ink">{x.buyer.name}</span>
                    <span className="rounded-full bg-bone-2 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-muted">
                      {x.meta.template === 'machine' ? 'Machine' : 'Spares'}
                    </span>
                  </div>
                  <p className="mt-1 text-[12.5px] text-muted">
                    {x.meta.slNo ? `No ${x.meta.slNo} · ` : ''}
                    {x.meta.dated}
                    {x.items.length ? ` · ${x.items.length} line${x.items.length > 1 ? 's' : ''}` : ''}
                    {x.total ? ` · ${money(x.total)}` : ''}
                    {x.meta.template === 'machine' && x.total ? ' + GST' : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => onUseAgain(x)}>
                    Use again
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
