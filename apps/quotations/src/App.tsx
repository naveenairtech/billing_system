import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  authEnabled,
  currentAccount,
  onAuthChange,
  signOut,
  type Account,
} from '@naveen/shared/auth'
import {
  deleteQuotation,
  ensureSeeded,
  listCompanies,
  listProducts,
  listQuotations,
  newId,
  saveCompany,
  saveProduct,
  saveQuotation,
} from '@naveen/shared/store'
import { getSeller } from '@naveen/shared/store'
import { HOME_STATE, INDIAN_STATES, SELLER } from '@naveen/shared/seller'
import type { Company, Product, Seller } from '@naveen/shared/types'
import {
  calcQuote,
  effectiveItemDiscount,
  emptyQuoteMeta,
  newTermRow,
  nextQuoteNo,
  quoteLineValue,
  TERM_LABELS,
  type QuoteItem,
  type QuoteMeta,
  type QuoteTemplate,
  planPages,
  type Quotation,
  type SheetMetrics,
} from '@naveen/shared/quote'
import { documentsToPdfBlob } from '@naveen/shared/billPdf'
import { downloadBlob, sharePdf } from '@naveen/shared/pdf'
import { money, plain, todayDotted } from '@naveen/shared/format'
import SignIn from '@naveen/shared/SignIn'
import { Button, Card, CardHead, Field, Input, Modal, SearchSelect, Select, TextArea } from '@naveen/shared/ui'
import { UNITS } from '@naveen/shared/units'
import QuotationDocument from './components/QuotationDocument'
import LineForm from './components/LineForm'
import MaintenancePage from './MaintenancePage'
import SavedPage from './SavedPage'
import UseAgainPage from './UseAgainPage'
import PdfImportCard from './PdfImportCard'
import { amcFromQuote, type Amc } from '@naveen/shared/amc'
import BackupCard from '@naveen/shared/BackupCard'
import './styles/quotation.css'

/**
 * The quotations desk.
 *
 * The firm sends two different sheets and keeps both, so the template is the
 * first choice on the screen rather than something buried in a menu: the two
 * buttons at the top switch the whole document, headings and totals and
 * terms together.
 *
 * Everything else — the companies, the parts, the firm's own block — is read
 * from the billing counter's database through the shared store. There is no
 * second catalogue to keep up to date.
 */
export default function App() {
  const [checked, setChecked] = useState(!authEnabled)
  const [account, setAccount] = useState<Account | null>(null)

  useEffect(() => {
    if (!authEnabled) return
    void currentAccount().then((a) => {
      setAccount(a)
      setChecked(true)
    })
    return onAuthChange(setAccount)
  }, [])

  const signedIn = !authEnabled || account !== null

  if (!checked) {
    return (
      <div className="grid min-h-full place-items-center text-[13px] text-muted">
        Checking the session…
      </div>
    )
  }
  if (!signedIn) return <SignIn />
  return <Shell />
}

type View = 'quotations' | 'saved' | 'use-again' | 'maintenance' | 'settings'
type DraftMode = 'new' | 'edit' | 'repeat'

/**
 * Three screens behind three tabs, sharing one load of the companies and the
 * catalogue. Both come from the billing counter's database — the same rows
 * the other site reads and writes, so a company added at the counter is here
 * on the next load, and one imported here is at the counter.
 */
function Shell() {
  const [view, setView] = useState<View>('quotations')
  const [menuOpen, setMenuOpen] = useState(false)
  const [seller, setSeller] = useState<Seller>(SELLER)
  const [companies, setCompanies] = useState<Company[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [quotations, setQuotations] = useState<Quotation[]>([])
  const [ready, setReady] = useState(false)

  /*
    Which quotation the desk is working on. null is a blank one. It is passed
    as the desk's key as well as its starting point, so opening a saved
    quotation rebuilds the desk around it rather than trying to patch a
    half-edited one into shape.
  */
  const [editing, setEditing] = useState<Quotation | null>(null)
  const [draftMode, setDraftMode] = useState<DraftMode>('new')
  const [deskKey, setDeskKey] = useState(0)
  /** a maintenance contract begun from a quotation, waiting to be checked */
  const [amcDraft, setAmcDraft] = useState<Amc | null>(null)

  const load = async () => {
    setCompanies(await listCompanies())
    setProducts(await listProducts())
    setSeller(await getSeller())
    setQuotations(await listQuotations())
    setReady(true)
  }

  const open = (q: Quotation) => {
    setEditing(q)
    setDraftMode('edit')
    setDeskKey((k) => k + 1)
    setView('quotations')
  }

  const useAgain = (q: Quotation) => {
    const copy: Quotation = {
      ...q,
      id: newId('q'),
      createdAt: new Date().toISOString(),
      meta: {
        ...q.meta,
        dated: todayDotted(),
        slNo: q.meta.template === 'spares' ? nextQuoteNo(quotations) : q.meta.slNo,
        terms: q.meta.terms.map((t) => ({ ...t, id: newId('t') })),
      },
      items: q.items.map((i) => ({ ...i, lineId: newId('q') })),
    }
    setEditing(copy)
    setDraftMode('repeat')
    setDeskKey((k) => k + 1)
    setView('quotations')
  }

  const startNew = () => {
    setEditing(null)
    setDraftMode('new')
    setDeskKey((k) => k + 1)
    setView('quotations')
  }

  const remove = async (q: Quotation) => {
    await deleteQuotation(q.id)
    if (editing?.id === q.id && draftMode === 'edit') {
      setEditing(null)
      setDraftMode('new')
      setDeskKey((k) => k + 1)
    }
    setQuotations(await listQuotations())
  }

  useEffect(() => {
    void (async () => {
      await ensureSeeded()
      await load()
    })()
  }, [])

  const selectView = (next: View) => {
    setView(next)
    setMenuOpen(false)
  }

  const navItems: { id: View; label: string }[] = [
    { id: 'quotations', label: draftMode === 'edit' ? 'Editing' : 'New' },
    { id: 'saved', label: `Saved${quotations.length ? ` (${quotations.length})` : ''}` },
    { id: 'use-again', label: 'Use Again' },
    { id: 'maintenance', label: 'Maintenance' },
    { id: 'settings', label: 'Settings' },
  ]
  const activeLabel = navItems.find((item) => item.id === view)?.label ?? 'New'

  return (
    <>
      <nav className="sticky top-0 z-30 border-b border-line bg-card/90 backdrop-blur">
        {/* Desktop navigation */}
        <div className="mx-auto hidden max-w-[1400px] flex-wrap items-center gap-1.5 px-4 py-2.5 sm:flex sm:px-6">
          {navItems.map((item) => (
            <Tab key={item.id} on={view === item.id} onClick={() => selectView(item.id)}>
              {item.label}
            </Tab>
          ))}
          {authEnabled ? (
            <Button
              className="ml-auto"
              variant="ghost"
              size="sm"
              onClick={() => void signOut()}
            >
              Sign out
            </Button>
          ) : null}
        </div>

        {/* Mobile navigation bar with 3-bar menu */}
        <div className="flex items-center justify-between px-4 py-2.5 sm:hidden">
          <span className="rounded-full bg-espresso px-3 py-1 text-[13.5px] font-bold text-bone">
            {activeLabel}
          </span>
          <button
            type="button"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink transition-colors hover:bg-bone-2"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <line x1="3" y1="5" x2="17" y2="5" />
              <line x1="3" y1="10" x2="17" y2="10" />
              <line x1="3" y1="15" x2="17" y2="15" />
            </svg>
          </button>
        </div>

        {menuOpen ? (
          <div className="border-t border-line bg-card px-4 py-2.5 sm:hidden">
            <div className="flex flex-col gap-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectView(item.id)}
                  className={`w-full rounded-xl px-3.5 py-2 text-left text-[14px] font-bold transition-colors ${
                    view === item.id
                      ? 'bg-espresso text-bone'
                      : 'text-ink-2 hover:bg-bone-2 hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              {authEnabled ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false)
                    void signOut()
                  }}
                  className="mt-1 w-full rounded-xl border-t border-line px-3.5 pt-2.5 pb-1.5 text-left text-[14px] font-bold text-ink-2 transition-colors hover:bg-bone-2 hover:text-ink"
                >
                  Sign out
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </nav>

      {view === 'quotations' ? (
        <Desk
          key={deskKey}
          mode={draftMode}
          seller={seller}
          companies={companies}
          products={products}
          quotations={quotations}
          ready={ready}
          initial={editing}
          onSaved={async () => {
            setQuotations(await listQuotations())
          }}
          onCompaniesChanged={async () => setCompanies(await listCompanies())}
          onProductsChanged={async () => setProducts(await listProducts())}
          onNew={startNew}
        />
      ) : view === 'saved' ? (
        <SavedPage
          quotations={quotations}
          onOpen={open}
          onDelete={(q) => void remove(q)}
          onNew={startNew}
          onStartMaintenance={(q) => {
            setAmcDraft(amcFromQuote(q, newId('amc')))
            setView('maintenance')
          }}
        />
      ) : view === 'use-again' ? (
        <UseAgainPage quotations={quotations} onUseAgain={useAgain} onNew={startNew} />
      ) : view === 'maintenance' ? (
        <MaintenancePage
          companies={companies}
          products={products}
          draft={amcDraft}
          onDraftUsed={() => setAmcDraft(null)}
        />
      ) : (
        <SettingsView
          quotations={quotations}
          companies={companies}
          onChanged={() => void load()}
        />
      )}
    </>
  )
}

/**
 * The spreadsheets, and nothing else yet.
 *
 * There is no second copy of the backup screen: it is the same card the
 * billing site shows, reading and writing the same tables. The ledger is not
 * offered here, because bills are the counter's business and a download of
 * them on this site would only raise the question of why.
 */
function SettingsView({
  quotations,
  companies,
  onChanged,
}: {
  quotations: Quotation[]
  companies: Company[]
  onChanged: () => void | Promise<void>
}) {
  return (
    <div className="anim-rise mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-[30px] font-semibold leading-none tracking-tight text-ink">
          Settings
        </h1>
        <p className="mt-1.5 text-[13px] text-muted">
          The companies and the catalogue are shared with the billing site, so a change made in
          either one shows in both.
        </p>
      </header>
      <BackupCard onChanged={() => void onChanged()} bills={false} />
      <PdfImportCard existing={quotations} companies={companies} onRestored={onChanged} />
    </div>
  )
}

function Tab({
  on,
  onClick,
  children,
}: {
  on: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-[13.5px] font-bold transition-colors sm:px-4 ${
        on ? 'bg-espresso text-bone' : 'text-ink-2 hover:bg-bone-2 hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

function Desk({
  mode,
  seller,
  companies,
  products,
  quotations,
  ready,
  initial,
  onSaved,
  onCompaniesChanged,
  onProductsChanged,
  onNew,
}: {
  mode: DraftMode
  seller: Seller
  companies: Company[]
  products: Product[]
  quotations: Quotation[]
  /** false until the saved list has been read, so an empty one means empty */
  ready: boolean
  /** the saved quotation being edited/repeated, or null for a blank one */
  initial: Quotation | null
  onSaved: (q: Quotation) => void | Promise<void>
  onCompaniesChanged: () => void | Promise<void>
  onProductsChanged: () => void | Promise<void>
  onNew: () => void
}) {
  const [quoteId] = useState<string>(() => initial?.id ?? newId('q'))
  const createdAtRef = useRef<string>(
    mode === 'edit' && initial ? initial.createdAt : new Date().toISOString(),
  )
  const [template, setTemplate] = useState<QuoteTemplate>(initial?.meta.template ?? 'spares')
  const [meta, setMeta] = useState<QuoteMeta>(
    () => initial?.meta ?? emptyQuoteMeta('spares', todayDotted()),
  )
  const [buyerId, setBuyerId] = useState(initial?.buyer.id ?? '')
  const [items, setItems] = useState<QuoteItem[]>(initial?.items ?? [])
  /*
    The pages to print, while a PDF is being built. Rendered off-screen at
    full size — the preview on the page is scaled, and a scaled node is not
    what you want to hand a printer — then drawn one per A4 and thrown away.
  */
  const [printing, setPrinting] = useState<number[] | null>(null)
  const [printPages, setPrintPages] = useState<number[] | null>(null)
  const printArea = useRef<HTMLDivElement>(null)

  const [savedId, setSavedId] = useState<string | null>(mode === 'edit' ? (initial?.id ?? null) : null)
  const [confirmRefresh, setConfirmRefresh] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  /*
    What was last written, to compare against. Asking "is this different
    from the stored copy" is steadier than counting changes: an effect that
    watches for edits also fires on mount, and React mounts twice in
    development, so the button claimed unsaved work the moment a saved
    quotation was opened.
  */
  const [savedAt, setSavedAt] = useState<string>(() =>
    mode === 'edit' && initial
      ? JSON.stringify({ t: initial.meta.template, m: initial.meta, b: initial.buyer.id, i: initial.items })
      : '',
  )

  /*
    The spares series is a plain running number, so a blank one starts at the
    next free one rather than at nothing. Suggested, not enforced: it is an
    ordinary field and typing over it is the point. Done once, the first time
    the saved list arrives, so clearing the field on purpose stays cleared.
  */
  const numbered = useRef(false)
  useEffect(() => {
    if (numbered.current || !ready || initial || template !== 'spares') return
    numbered.current = true
    setMeta((m) => (m.slNo.trim() ? m : { ...m, slNo: nextQuoteNo(quotations) }))
  }, [quotations, ready, initial, template])
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')

  const sheet = useRef<HTMLDivElement>(null)
  const sheetWidthMm = template === 'machine' ? 178 : 164.7
  const [showSignature, setShowSignature] = useState(true)
  const [showSeal, setShowSeal] = useState(true)
  const [addingProduct, setAddingProduct] = useState(false)
  const [addingCompany, setAddingCompany] = useState(false)
  const [picking, setPicking] = useState<Product | null>(null)
  const { box, scale } = useFitToWidth(sheet, sheetWidthMm)

  /*
    Switching template keeps the buyer and the lines — they are the same
    either way — and takes the headings, the terms and the signatory from
    the new template's own defaults. Anything typed into those fields is
    deliberately not carried across: the two sheets word them differently.
  */
  const switchTemplate = (next: QuoteTemplate) => {
    if (next === template) return
    setTemplate(next)
    setMeta((m) => ({ ...emptyQuoteMeta(next, m.dated), slNo: m.slNo, ref: m.ref }))
  }

  const buyer = companies.find((c) => c.id === buyerId) ?? null
  const discEnabled = Boolean(meta.discountEnabled)
  const discOpts = { enabled: discEnabled, percent: meta.discountPercent ?? 0 }
  const calc = calcQuote(items, meta.gstRate, discOpts)

  /*
    Anything typed after a save means the stored copy is behind. Watched
    rather than compared field by field: the point is only to tell the
    counter that Save has something to do, not to be clever about it.
  */
  const shape = JSON.stringify({ t: template, m: meta, b: buyerId, i: items })
  const dirty = shape !== savedAt

  /**
   * Saving. The whole document is kept, not a reference to the catalogue:
   * a quotation reprinted next year has to say what it said when it was
   * sent, whatever the price list does in between.
   */
  const save = async (opts?: { silent?: boolean }): Promise<boolean> => {
    if (!buyer) {
      if (!opts?.silent) say('Choose the company this quotation is for.')
      return false
    }
    if (!items.length) {
      if (!opts?.silent) say('Add at least one line.')
      return false
    }
    setSaving(true)
    try {
      const record: Quotation = {
        id: quoteId,
        meta,
        buyer,
        items,
        // the machine sheet prints no total, so the bare sum is what it has
        total: template === 'machine' ? calc.subTotal : calc.total,
        createdAt: createdAtRef.current,
      }
      await saveQuotation(record)
      setSavedId(record.id)
      setSavedAt(JSON.stringify({ t: template, m: meta, b: buyer.id, i: items }))
      await onSaved(record)
      if (!opts?.silent) say(savedId ? 'Saved over the earlier copy.' : 'Saved.')
      return true
    } catch (e) {
      if (!opts?.silent) say(e instanceof Error ? e.message : 'Could not save it.')
      return false
    } finally {
      setSaving(false)
    }
  }

  // Automatic background save once a company and at least one item are present
  useEffect(() => {
    if (!buyer || !items.length || !dirty || saving || busy) return
    const timer = window.setTimeout(() => {
      void save({ silent: true })
    }, 1500)
    return () => window.clearTimeout(timer)
  }, [shape, buyer, items.length, dirty, saving, busy])

  const addProduct = (p: Product, values?: { qty: number; unit: string; rate: number }) => {
    const qty = values?.qty ?? 1
    const unitName = values?.unit ?? (p.unit || 'No')
    const rate = values?.rate ?? p.rate
    const unitText = p.kind === 'service' ? '' : `${qty} ${unitName}`
    setItems((list) => {
      const existing = list.find((i) => i.productId === p.id)
      if (existing && values) {
        return list.map((i) =>
          i.lineId === existing.lineId ? { ...i, qty, unit: unitText, rate } : i,
        )
      }
      return [
        ...list,
        {
          lineId: newId('q'),
          productId: p.id,
          description: p.name,
          hsn: p.hsn,
          qty,
          unit: unitText,
          rate,
          kind: p.kind,
        },
      ]
    })
  }

  /*
    Most of a quotation is typed, not picked. The catalogue is there for the
    parts that are in it; this is for everything else, which is most of what
    they quote for.
  */
  const addBlankLine = () =>
    setItems((list) => [
      ...list,
      { lineId: newId('q'), productId: null, description: '', hsn: '', qty: 1, unit: '', rate: 0, kind: 'goods' },
    ])

  const patch = (lineId: string, p: Partial<QuoteItem>) =>
    setItems((list) => list.map((i) => (i.lineId === lineId ? { ...i, ...p } : i)))

  const addTerm = (label: string) =>
    setMeta((m) => ({ ...m, terms: [...m.terms, newTermRow(label)] }))

  const patchTerm = (id: string, p: Partial<{ label: string; value: string }>) =>
    setMeta((m) => ({ ...m, terms: m.terms.map((t) => (t.id === id ? { ...t, ...p } : t)) }))

  const removeTerm = (id: string) =>
    setMeta((m) => ({ ...m, terms: m.terms.filter((t) => t.id !== id) }))

  const remove = (lineId: string) => setItems((list) => list.filter((i) => i.lineId !== lineId))

  const say = (t: string) => {
    setNote(t)
    window.setTimeout(() => setNote(''), 3500)
  }

  /**
   * Measures the sheet on screen so the lines can be shared out between
   * pages.
   *
   * Everything is read from the preview, which is the same markup under the
   * same stylesheet, and converted to millimetres through the sheet's own
   * known printed width. Nothing here is a constant anybody has to keep in
   * step with the CSS.
   */
  const measureSheet = (): SheetMetrics | null => {
    const quo = sheet.current?.querySelector<HTMLElement>('.quo')
    const body = quo?.querySelector('tbody')
    const row = quo?.querySelector<HTMLElement>('tr.q-item')
    if (!quo || !body || !row) return null

    const mm = sheetWidthMm / quo.getBoundingClientRect().width
    const q = quo.getBoundingClientRect()
    const r = row.getBoundingClientRect()
    const b = body.getBoundingClientRect()

    const totals = [...body.querySelectorAll<HTMLElement>('tr.q-sub, tr.q-gst, tr.q-total, tr.q-extra, tr.q-band')]
      .reduce((s, el) => s + el.getBoundingClientRect().height, 0)
    const fills = [...body.querySelectorAll<HTMLElement>('tr.q-fill')]
      .reduce((s, el) => s + el.getBoundingClientRect().height, 0)

    return {
      // the top of the first line is where the lines begin
      headMm: (r.top - q.top) * mm,
      rowMm: r.height * mm,
      totalsMm: totals * mm,
      // blank filler rows are not printed on a continuation sheet
      tailMm: (q.bottom - b.bottom) * mm + fills * mm,
    }
  }

  const quoteFileName = () => {
    const who = (buyer?.name ?? 'draft').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')
    return `Quotation-${meta.slNo || meta.dated}-${who}.pdf`
  }

  const buildPdf = async (): Promise<{ blob: Blob; pageCount: number } | null> => {
    if (!buyer) {
      say('Choose the company this quotation is for.')
      return null
    }
    if (!items.length) {
      say('Add at least one line.')
      return null
    }
    const metrics = measureSheet()
    if (!metrics || !metrics.rowMm) {
      say('Could not measure the sheet.')
      return null
    }
    const plan = planPages(items.length, metrics)

    setPrinting(plan)
    try {
      // two frames: one for React to render the pages, one for layout to settle
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      const pages = [...(printArea.current?.querySelectorAll<HTMLElement>('.quo') ?? [])]
      if (pages.length !== plan.length) throw new Error('the pages did not render')
      const blob = await documentsToPdfBlob(pages, sheetWidthMm)
      return { blob, pageCount: plan.length }
    } finally {
      setPrinting(null)
    }
  }

  const savePdf = async () => {
    setBusy(true)
    try {
      if (!(await save())) return
      const res = await buildPdf()
      if (!res) return
      downloadBlob(res.blob, quoteFileName())
      say(res.pageCount > 1 ? `Saved, ${res.pageCount} pages.` : 'Saved.')
    } catch {
      say('Could not build the PDF.')
    } finally {
      setBusy(false)
    }
  }

  const shareOnWhatsapp = async () => {
    setBusy(true)
    try {
      if (!(await save())) return
      const res = await buildPdf()
      if (!res) return
      const fileName = quoteFileName()
      const totalLine =
        template === 'spares' ? `Total ${money(calc.total)}` : `Sub-total ${money(calc.subTotal)} + GST`
      const message = [
        `Quotation ${meta.slNo || ''}`.trim(),
        `from ${seller.name}`,
        totalLine,
      ].join(' — ')
      const how = await sharePdf(res.blob, fileName, message, buyer?.phone)
      if (how === 'downloaded-and-opened') {
        say(`${fileName} downloaded — attach it in the WhatsApp tab that just opened.`)
      } else if (how === 'shared') {
        say('Shared, and saved to Saved quotations.')
      }
    } catch {
      say('Could not build the PDF to share.')
    } finally {
      setBusy(false)
    }
  }

  const saveAndPrint = async () => {
    if (!(await save())) return
    const metrics = measureSheet()
    if (!metrics || !metrics.rowMm) return say('Could not measure the sheet.')
    setPrintPages(planPages(items.length, metrics))
  }

  useEffect(() => {
    if (!printPages) return
    const id = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        window.print()
        setPrintPages(null)
      }),
    )
    return () => cancelAnimationFrame(id)
  }, [printPages])

  const [q, setQ] = useState('')
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    const list = products.filter((p) => p.active)
    if (!t) return list
    return list.filter((p) => `${p.name} ${p.hsn}`.toLowerCase().includes(t))
  }, [products, q])
  const onQuote = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) {
      if (item.productId) counts.set(item.productId, (counts.get(item.productId) ?? 0) + 1)
    }
    return counts
  }, [items])

  return (
    <div className="anim-rise mx-auto max-w-[1400px] px-4 py-8 sm:px-6">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[30px] font-semibold leading-none tracking-tight text-ink">
            Quotations
          </h1>
          <p className="mt-1.5 text-[13px] text-muted">
            {savedId
              ? `Saved quotation${meta.slNo ? ` No ${meta.slNo}` : ''} · ${meta.dated}`
              : `${seller.name} · the same companies and parts as the billing counter`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={busy || saving}
            title="Start a fresh quotation"
            onClick={() => {
              if (dirty && (buyerId || items.length > 0)) {
                setConfirmRefresh(true)
              } else {
                onNew()
              }
            }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 12a8 8 0 0113.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 01-13.7 5.6L4 15.5M4 20v-4.5h4.5"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Refresh
          </Button>
          <Button variant="ghost" size="sm" disabled={busy || saving} onClick={savePdf}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 3v11m0 0l-4-4m4 4l4-4M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {busy ? 'Building…' : 'Save PDF'}
          </Button>
          <Button variant="ghost" size="sm" disabled={busy || saving} onClick={shareOnWhatsapp}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
              <path
                d="M20.5 11.5a8.5 8.5 0 01-12.6 7.4L3.5 20.5l1.7-4.3A8.5 8.5 0 1120.5 11.5z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path
                d="M8.8 8.4c.3-.7.6-.7.9-.7.3 0 .5 0 .7.4l.6 1.3c.1.3 0 .5-.1.7l-.4.5c-.1.2-.2.4 0 .7.5.8 1.3 1.5 2.2 1.9.3.1.5.1.7-.1l.5-.5c.2-.2.4-.2.6-.1l1.3.7c.3.2.4.4.4.6 0 .4-.2.9-.9 1.2-.6.3-1.4.3-2.3 0a8 8 0 01-4.4-4.1c-.4-.9-.4-1.8-.1-2.4z"
                fill="currentColor"
              />
            </svg>
            WhatsApp
          </Button>
          <Button variant="outline" size="sm" disabled={busy || saving} onClick={() => void save()}>
            {saving ? 'Saving…' : savedId && !dirty ? 'Saved' : 'Save'}
          </Button>
          <Button variant="outline" size="sm" disabled={busy || saving} onClick={() => setPreviewOpen(true)}>
            Preview
          </Button>
          <Button size="sm" disabled={busy || saving} onClick={() => void saveAndPrint()}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
              <path
                d="M6 9V3h12v6M6 18H4v-6h16v6h-2M8 14h8v7H8v-7z"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Save &amp; Print
          </Button>
        </div>
      </header>

      {/* the choice that changes the whole document, first thing on the page */}
      <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-xl2 border border-line bg-bone px-4 py-3">
        <span className="mr-1 text-[11px] font-bold uppercase tracking-[0.09em] text-muted">
          Template
        </span>
        <TemplateButton
          active={template === 'spares'}
          onClick={() => switchTemplate('spares')}
          title="Spares"
          note="prices and totals"
        />
        <TemplateButton
          active={template === 'machine'}
          onClick={() => switchTemplate('machine')}
          title="Machine"
          note="GST extra, no total"
        />
        {note ? (
          <span className="ml-auto text-[12.5px] font-semibold text-sage">{note}</span>
        ) : null}
      </div>

      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1 space-y-5">
          {/* ------------------------------------------------ buyer + meta */}
          <Card>
            <CardHead title="Quotation details" />
            <div className="grid grid-cols-1 gap-5 p-6 lg:grid-cols-2">
              <div className="space-y-4">
                <Field label="For company">
                  <div className="flex gap-2">
                    <SearchSelect
                      value={buyerId}
                      onChange={setBuyerId}
                      options={companies
                        .filter((c) => c.active)
                        .map((c) => ({
                          value: c.id,
                          label: `${c.name} — ${c.state}`,
                        }))}
                      placeholder="Select a company…"
                      searchPlaceholder="Search company…"
                      emptyText="No matching company"
                    />
                    <Button variant="outline" size="md" onClick={() => setAddingCompany(true)}>
                      + New
                    </Button>
                  </div>
                </Field>

                {buyer ? (
                  <div className="rounded-xl2 border border-line bg-bone px-4 py-3 text-[12.5px] leading-relaxed text-ink-2">
                    <div className="font-bold text-ink">{buyer.name}</div>
                    {buyer.addressLines.map((l, i) => (
                      <div key={i}>{l}</div>
                    ))}
                    {buyer.gstin ? (
                      <div className="mt-1 font-mono text-[12px]">GST: {buyer.gstin}</div>
                    ) : null}
                  </div>
                ) : null}

                {/* Discount option — right above the print checkboxes */}
                <div className="rounded-xl2 border border-line bg-bone px-4 py-3">
                  <label className="flex cursor-pointer items-center justify-between gap-3">
                    <span className="flex items-center gap-2.5 text-[12.5px] font-semibold text-ink">
                      <input
                        type="checkbox"
                        checked={discEnabled}
                        onChange={(e) => {
                          const on = e.target.checked
                          setMeta((m) => ({
                            ...m,
                            discountEnabled: on,
                            discountPercent: on ? m.discountPercent ?? 0 : 0,
                          }))
                          if (!on) {
                            setItems((list) =>
                              list.map(({ discountPercent: _d, ...rest }) => rest),
                            )
                          }
                        }}
                        className="h-4 w-4 shrink-0 accent-[#b4713a]"
                      />
                      Apply discount
                    </span>
                    <span className="text-[11.5px] text-muted">
                      {discEnabled ? `${meta.discountPercent ?? 0}%` : 'No discount'}
                    </span>
                  </label>
                  {discEnabled ? (
                    <div className="mt-2.5 flex items-center gap-2 border-t border-line pt-2.5">
                      <span className="text-[12px] font-semibold text-ink-2">Discount %</span>
                      <div className="w-28">
                        <Input
                          type="text"
                          inputMode="decimal"
                          value={meta.discountPercent ? String(meta.discountPercent) : ''}
                          placeholder="e.g. 10"
                          onChange={(e) => {
                            const v = Math.max(0, Math.min(100, Number(e.target.value) || 0))
                            setMeta((m) => ({ ...m, discountPercent: v }))
                            setItems((list) =>
                              list.map(({ discountPercent: _d, ...rest }) => rest),
                            )
                          }}
                          className="h-9 py-1.5 text-right"
                        />
                      </div>
                      {calc.discountTotal > 0 ? (
                        <span className="ml-auto text-[12px] font-semibold text-sage">
                          −{money(calc.discountTotal)}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {seller.seal || seller.signature ? (
                  <div className="flex flex-wrap gap-2.5">
                    {seller.seal ? (
                      <label className="flex flex-1 cursor-pointer items-center gap-2.5 rounded-xl2 border border-line bg-bone px-3.5 py-2.5 text-[12.5px] font-semibold text-ink">
                        <input
                          type="checkbox"
                          checked={showSeal}
                          onChange={(e) => setShowSeal(e.target.checked)}
                          className="h-4 w-4 shrink-0 accent-[#b4713a]"
                        />
                        Print the seal
                      </label>
                    ) : null}
                    {seller.signature ? (
                      <label className="flex flex-1 cursor-pointer items-center gap-2.5 rounded-xl2 border border-line bg-bone px-3.5 py-2.5 text-[12.5px] font-semibold text-ink">
                        <input
                          type="checkbox"
                          checked={showSignature}
                          onChange={(e) => setShowSignature(e.target.checked)}
                          className="h-4 w-4 shrink-0 accent-[#b4713a]"
                        />
                        Print the signature
                      </label>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="grid grid-cols-2 content-start gap-x-4 gap-y-3.5">
                <Field label="Dated">
                  <Input
                    value={meta.dated}
                    onChange={(e) => setMeta({ ...meta, dated: e.target.value })}
                  />
                </Field>

                <Field label="GST %">
                  <Input
                    value={String(meta.gstRate)}
                    onChange={(e) =>
                      setMeta({ ...meta, gstRate: Math.max(0, Number(e.target.value) || 0) })
                    }
                  />
                </Field>

                {template === 'spares' ? (
                  <>
                    <Field label="SI No">
                      <Input
                        value={meta.slNo}
                        onChange={(e) => setMeta({ ...meta, slNo: e.target.value })}
                      />
                    </Field>
                    <Field label="Ref">
                      <Input
                        value={meta.ref}
                        onChange={(e) => setMeta({ ...meta, ref: e.target.value })}
                      />
                    </Field>
                    <Field label="Ref date" className="col-span-2">
                      <Input
                        value={meta.refDate}
                        onChange={(e) => setMeta({ ...meta, refDate: e.target.value })}
                      />
                    </Field>
                  </>
                ) : (
                  <Field label="Subject" className="col-span-2">
                    <Input
                      value={meta.subject}
                      onChange={(e) => setMeta({ ...meta, subject: e.target.value })}
                    />
                  </Field>
                )}
              </div>
            </div>
          </Card>

          {/* ---------------------------------------------- product catalogue */}
          <Card>
            <CardHead
              title="Catalogue"
              subtitle={`${shown.length} item${shown.length === 1 ? '' : 's'} — tap to add to the quotation`}
              right={
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <div className="min-w-0 flex-1 sm:w-52 sm:flex-none">
                    <Input
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                      placeholder="Search name or HSN…"
                      className="h-10 py-2"
                    />
                  </div>
                  <Button variant="ghost" size="sm" className="h-10 shrink-0" onClick={addBlankLine}>
                    + Blank line
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-10 shrink-0"
                    onClick={() => setAddingProduct(true)}
                  >
                    + New product
                  </Button>
                </div>
              }
            />
            <div className="scroll-thin max-h-[52vh] overflow-y-auto p-3 sm:max-h-[290px] sm:p-4">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {shown.map((p) => {
                  const added = onQuote.get(p.id) ?? 0
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPicking(p)}
                      className={`group rounded-xl2 border px-3.5 py-3 text-left transition-all duration-200 ease-out hover:-translate-y-0.5 hover:scale-[1.02] hover:border-copper hover:shadow-[0_14px_28px_-18px_rgba(180,113,58,0.9)] active:scale-[0.99] ${
                        added > 0 ? 'border-copper/70 bg-copper/[0.06]' : 'border-line bg-card'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="line-clamp-2 text-[13px] font-bold leading-snug text-ink">
                          {p.name}
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {added > 0 ? (
                            <span className="rounded-full bg-copper px-2 py-0.5 text-[10.5px] font-bold text-bone">
                              Added {added}
                            </span>
                          ) : null}
                          {p.hsn ? (
                            <span className="rounded-full bg-bone-2 px-2 py-0.5 font-mono text-[10.5px] text-ink-2">
                              {p.hsn}
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="text-[13px] font-bold text-copper">{money(p.rate)}</span>
                        <span className="text-[11px] text-muted">
                          {p.kind === 'service' ? 'Service' : `per ${p.per}`} · {p.gstRate}%
                        </span>
                      </div>
                    </button>
                  )
                })}
                {shown.length === 0 ? (
                  <p className="col-span-full py-8 text-center text-[13px] text-muted">
                    No matching products in the catalogue.
                  </p>
                ) : null}
              </div>
            </div>
          </Card>

          {/* ---------------------------------------------- items on quotation */}
          <Card>
            <CardHead
              title="Items on this quotation"
              subtitle={
                template === 'spares'
                  ? `${items.length} line${items.length === 1 ? '' : 's'} · Total ${money(calc.total)}`
                  : `${items.length} line${items.length === 1 ? '' : 's'} · Sub-total ${money(calc.subTotal)} + GST`
              }
              right={
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={addBlankLine}>
                    + Blank line
                  </Button>
                  {items.length > 0 ? (
                    <Button variant="outline" size="sm" onClick={() => setPreviewOpen(true)}>
                      Open preview
                    </Button>
                  ) : null}
                </div>
              }
            />
            {items.length === 0 ? (
              <p className="px-6 py-12 text-center text-[13.5px] text-muted">
                No items yet — tap something from the catalogue above or click + Blank line.
              </p>
            ) : (
              <>
                {/* mobile cards */}
                <div className="divide-y divide-line/70 lg:hidden">
                  {items.map((i, idx) => {
                    const pct = effectiveItemDiscount(i, discOpts)
                    const val = quoteLineValue(i, discOpts)
                    const cell =
                      'w-full rounded-lg border border-line bg-card px-2 py-1.5 text-[13px] tabular-nums text-ink outline-none transition-colors focus:border-copper'
                    return (
                      <div key={i.lineId} className="px-4 py-3.5">
                        <div className="flex items-start gap-2">
                          <span className="mt-2.5 w-4 shrink-0 text-[12px] font-bold text-muted">
                            {idx + 1}
                          </span>
                          <input
                            value={i.description}
                            placeholder="Product / description"
                            onChange={(e) => patch(i.lineId, { description: e.target.value })}
                            className="min-w-0 flex-1 rounded-lg bg-transparent px-1 py-1.5 text-[13.5px] font-bold leading-snug text-ink outline-none transition-colors focus:bg-bone-2"
                          />
                          <button
                            type="button"
                            onClick={() => remove(i.lineId)}
                            aria-label="Remove line"
                            className="mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-clay/12 hover:text-clay"
                          >
                            ×
                          </button>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2 pl-6 sm:grid-cols-4">
                          <label className="block">
                            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                              HSN / SAC
                            </span>
                            <input
                              value={i.hsn}
                              placeholder="8414"
                              onChange={(e) => patch(i.lineId, { hsn: e.target.value })}
                              className={`${cell} font-mono text-[12px]`}
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                              Unit
                            </span>
                            <input
                              value={i.unit}
                              placeholder="1 No"
                              onChange={(e) => patch(i.lineId, { unit: e.target.value })}
                              className={cell}
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                              Qty
                            </span>
                            <input
                              value={String(i.qty)}
                              onChange={(e) => patch(i.lineId, { qty: Number(e.target.value) || 0 })}
                              className={cell}
                            />
                          </label>
                          <label className="block">
                            <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                              Rate
                            </span>
                            <input
                              value={String(i.rate)}
                              onChange={(e) => patch(i.lineId, { rate: Number(e.target.value) || 0 })}
                              className={cell}
                            />
                          </label>
                          {discEnabled ? (
                            <label className="block">
                              <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                                Disc %
                              </span>
                              <input
                                value={pct ? String(pct) : ''}
                                placeholder="0"
                                onChange={(e) =>
                                  patch(i.lineId, {
                                    discountPercent: Math.max(
                                      0,
                                      Math.min(100, Number(e.target.value) || 0),
                                    ),
                                  })
                                }
                                className={cell}
                              />
                            </label>
                          ) : null}
                        </div>
                        <div className="mt-2 flex justify-end pl-6 text-[13px] font-bold tabular-nums text-ink">
                          {plain(val)}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* desktop vertical lines table */}
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="border-b border-line bg-bone/60 text-left text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted">
                        <th className="w-10 px-3 py-2.5 text-center">#</th>
                        <th className="px-3 py-2.5">Particulars</th>
                        <th className="w-24 px-2 py-2.5">HSN</th>
                        <th className="w-24 px-2 py-2.5">Unit</th>
                        <th className="w-20 px-2 py-2.5 text-right">Qty</th>
                        <th className="w-28 px-2 py-2.5 text-right">Rate</th>
                        {discEnabled ? <th className="w-20 px-2 py-2.5 text-right">Disc %</th> : null}
                        <th className="w-28 px-3 py-2.5 text-right">Amount</th>
                        <th className="w-10 px-2 py-2.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/60">
                      {items.map((i, idx) => {
                        const pct = effectiveItemDiscount(i, discOpts)
                        const val = quoteLineValue(i, discOpts)
                        const cell =
                          'w-full rounded-lg border border-transparent bg-transparent px-2 py-1 text-[13px] tabular-nums text-ink outline-none transition-colors hover:border-line focus:border-copper focus:bg-card'
                        return (
                          <tr key={i.lineId} className="hover:bg-bone/40">
                            <td className="px-3 py-2 text-center text-[12px] font-bold text-muted">
                              {idx + 1}
                            </td>
                            <td className="px-3 py-2">
                              <input
                                value={i.description}
                                placeholder="Product / description"
                                onChange={(e) => patch(i.lineId, { description: e.target.value })}
                                className={`${cell} font-semibold`}
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={i.hsn}
                                placeholder="8414"
                                onChange={(e) => patch(i.lineId, { hsn: e.target.value })}
                                className={`${cell} font-mono text-[12px]`}
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={i.unit}
                                placeholder="1 No"
                                onChange={(e) => patch(i.lineId, { unit: e.target.value })}
                                className={cell}
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={String(i.qty)}
                                onChange={(e) => patch(i.lineId, { qty: Number(e.target.value) || 0 })}
                                className={`${cell} text-right`}
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                value={String(i.rate)}
                                onChange={(e) => patch(i.lineId, { rate: Number(e.target.value) || 0 })}
                                className={`${cell} text-right`}
                              />
                            </td>
                            {discEnabled ? (
                              <td className="px-2 py-2">
                                <input
                                  value={pct ? String(pct) : ''}
                                  placeholder="0"
                                  onChange={(e) =>
                                    patch(i.lineId, {
                                      discountPercent: Math.max(
                                        0,
                                        Math.min(100, Number(e.target.value) || 0),
                                      ),
                                    })
                                  }
                                  className={`${cell} text-right`}
                                />
                              </td>
                            ) : null}
                            <td className="px-3 py-2 text-right font-bold tabular-nums text-ink">
                              {plain(val)}
                            </td>
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => remove(i.lineId)}
                                aria-label="Remove line"
                                className="grid h-7 w-7 place-items-center rounded-full text-muted transition-colors hover:bg-clay/12 hover:text-clay"
                              >
                                ×
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>

          {/* ------------------------------------------------------- terms */}
          <Card>
            <CardHead
              title="Terms"
              subtitle="Only the lines added here are printed."
            />
            <div className="space-y-2.5 px-4 py-4 sm:px-5">
              {meta.terms.length === 0 ? (
                <p className="text-[12.5px] text-muted">
                  No terms on this quotation. TERMS &amp; CONDITIONS will not be printed at all.
                </p>
              ) : null}
              {meta.terms.map((t) => (
                <div key={t.id} className="flex items-center gap-2">
                  <div className="w-[96px] shrink-0">
                    <Input
                      value={t.label}
                      onChange={(e) => patchTerm(t.id, { label: e.target.value })}
                      placeholder="Term"
                      aria-label="Terms line name"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <Input
                      value={t.value}
                      onChange={(e) => patchTerm(t.id, { value: e.target.value })}
                      placeholder="Condition / details"
                      aria-label={t.label}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeTerm(t.id)}
                    aria-label={`Remove ${t.label}`}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-clay/12 hover:text-clay"
                  >
                    ×
                  </button>
                </div>
              ))}

              <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                <span className="mr-1 text-[11px] font-bold uppercase tracking-[0.09em] text-muted">
                  Add a terms line
                </span>
                {TERM_LABELS[template]
                  .filter((l) => !meta.terms.some((t) => t.label === l))
                  .map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => addTerm(l)}
                      className="rounded-full border border-line-2 bg-card px-3 py-1 text-[12px] font-semibold text-ink transition-colors hover:border-copper hover:text-copper"
                    >
                      + {l}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => addTerm('')}
                  className="rounded-full border border-dashed border-line-2 bg-card px-3 py-1 text-[12px] font-semibold text-muted transition-colors hover:border-copper hover:text-copper"
                >
                  + Something else
                </button>
              </div>
            </div>
          </Card>

          {/* ----------------------------------------------- totals card */}
          {items.length > 0 ? (
            <Card className="overflow-hidden">
              <div className="space-y-2 px-6 py-4 text-[13.5px]">
                {calc.discountTotal > 0 ? (
                  <>
                    <div className="flex justify-between text-ink-2">
                      <span>Gross Total</span>
                      <span className="tabular-nums">{plain(calc.grossTotal)}</span>
                    </div>
                    <div className="flex justify-between text-sage font-semibold">
                      <span>Discount</span>
                      <span className="tabular-nums">−{plain(calc.discountTotal)}</span>
                    </div>
                  </>
                ) : null}
                <div className="flex justify-between text-ink-2">
                  <span>Sub Total</span>
                  <span className="tabular-nums font-semibold text-ink">{plain(calc.subTotal)}</span>
                </div>
                {template === 'spares' ? (
                  <div className="flex justify-between text-ink-2">
                    <span>GST ({meta.gstRate}%)</span>
                    <span className="tabular-nums">{plain(calc.gst)}</span>
                  </div>
                ) : null}
              </div>
              <div className="flex items-end justify-between bg-espresso px-6 py-5 text-bone">
                <div>
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-bone/45">
                    {template === 'spares' ? 'Total quoted' : 'Sub-total (GST extra)'}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-bone/50">
                    {template === 'spares'
                      ? `incl. ${plain(calc.gst)} GST`
                      : `GST ${meta.gstRate}% extra`}
                  </div>
                </div>
                <div className="font-display text-[28px] font-semibold leading-none text-copper-2">
                  {money(template === 'spares' ? calc.total : calc.subTotal)}
                </div>
              </div>
            </Card>
          ) : null}
        </div>

        {/* --------------------------------------------- mini side preview */}
        <aside className="sticky top-20 hidden w-[404px] shrink-0 xl:block">
          <Card className="overflow-hidden">
            <CardHead
              title="Print preview"
              subtitle="Click to open full-screen & edit"
              right={
                <Button size="sm" variant="dark" onClick={() => setPreviewOpen(true)}>
                  Open
                </Button>
              }
            />
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="block w-full cursor-pointer bg-bone-2/70 p-4 text-left transition-colors hover:bg-bone-2"
            >
              <div
                ref={box}
                className="h-[520px] overflow-hidden rounded-lg"
              >
                <div
                  ref={sheet}
                  style={{
                    transform: `scale(${scale})`,
                    transformOrigin: 'top left',
                    width: `${sheetWidthMm}mm`,
                    minHeight: '174mm',
                  }}
                >
                  <QuotationDocument
                    meta={meta}
                    seller={seller}
                    buyer={buyer}
                    items={items}
                    fillTo={template === 'machine' ? 6 : 8}
                    signature={showSignature ? seller.signature ?? null : null}
                    seal={showSeal ? seller.seal ?? null : null}
                    className="quo-screen"
                  />
                </div>
              </div>
            </button>
          </Card>
        </aside>
      </div>

      {/* full-screen preview overlay (like Billing's Settle the price) */}
      {previewOpen ? (
        createPortal(
          <div className="anim-fade fixed inset-0 z-50 flex flex-col bg-bone">
            <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-card px-4 py-3 sm:px-6 sm:py-3.5">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] font-bold text-ink-2 transition-colors hover:bg-bone-2 hover:text-ink"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M15 5l-7 7 7 7"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                Back to quotation
              </button>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-[19px] font-semibold leading-tight text-ink">
                  Preview quotation
                </h2>
                <p className="hidden truncate text-[12.5px] text-muted sm:block">
                  You can also click any line directly on the sheet to edit or add a row.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button variant="ghost" size="sm" disabled={busy || saving} onClick={savePdf}>
                  {busy ? 'Building…' : 'Save PDF'}
                </Button>
                <Button variant="ghost" size="sm" disabled={busy || saving} onClick={shareOnWhatsapp}>
                  WhatsApp
                </Button>
                <Button variant="outline" size="sm" disabled={busy || saving} onClick={() => void save()}>
                  {saving ? 'Saving…' : savedId && !dirty ? 'Saved' : 'Save'}
                </Button>
                <Button size="sm" disabled={busy || saving} onClick={() => void saveAndPrint()}>
                  Save &amp; Print
                </Button>
              </div>
            </header>

            <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto xl:flex-row xl:overflow-hidden">
              <div className="scroll-thin bg-bone-2/60 px-3 py-4 sm:px-6 sm:py-8 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
                <div className="mx-auto" style={{ width: `${sheetWidthMm}mm` }}>
                  <QuotationDocument
                    meta={meta}
                    seller={seller}
                    buyer={buyer}
                    items={items}
                    fillTo={template === 'machine' ? 6 : 8}
                    signature={showSignature ? seller.signature ?? null : null}
                    seal={showSeal ? seller.seal ?? null : null}
                    editable
                    onPatchItem={patch}
                    onAddInlineItem={(item) =>
                      setItems((list) => [...list, { ...item, lineId: newId('q') }])
                    }
                    onChangeNote={(n) => setMeta((m) => ({ ...m, note: n }))}
                    className="quo-screen anim-rise"
                  />
                </div>
              </div>

              <aside className="scroll-thin w-full shrink-0 border-t border-line bg-card px-5 py-6 xl:w-[340px] xl:min-h-0 xl:overflow-y-auto xl:border-l xl:border-t-0">
                <div className="space-y-2 text-[13.5px]">
                  {calc.discountTotal > 0 ? (
                    <>
                      <div className="flex justify-between text-ink-2">
                        <span>Gross Total</span>
                        <span className="tabular-nums">{plain(calc.grossTotal)}</span>
                      </div>
                      <div className="flex justify-between font-semibold text-sage">
                        <span>Discount</span>
                        <span className="tabular-nums">−{plain(calc.discountTotal)}</span>
                      </div>
                    </>
                  ) : null}
                  <div className="flex justify-between text-ink-2">
                    <span>Sub Total</span>
                    <span className="tabular-nums">{plain(calc.subTotal)}</span>
                  </div>
                  {template === 'spares' ? (
                    <div className="flex justify-between text-ink-2">
                      <span>GST ({meta.gstRate}%)</span>
                      <span className="tabular-nums">{plain(calc.gst)}</span>
                    </div>
                  ) : null}
                </div>

                <div className="mt-5 rounded-[18px] bg-espresso px-5 py-5 text-bone">
                  <div className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-bone/45">
                    {template === 'spares' ? 'Total quoted' : 'Sub-total (GST extra)'}
                  </div>
                  <div className="mt-1 font-display text-[30px] font-semibold leading-none text-copper-2">
                    {money(template === 'spares' ? calc.total : calc.subTotal)}
                  </div>
                </div>

                <div className="mt-5 rounded-xl2 border border-line bg-bone px-4 py-3">
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-[12.5px] font-semibold text-ink">
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={discEnabled}
                        onChange={(e) => {
                          const on = e.target.checked
                          setMeta((m) => ({
                            ...m,
                            discountEnabled: on,
                            discountPercent: on ? m.discountPercent ?? 0 : 0,
                          }))
                          if (!on) {
                            setItems((list) =>
                              list.map(({ discountPercent: _d, ...rest }) => rest),
                            )
                          }
                        }}
                        className="h-4 w-4 shrink-0 accent-[#b4713a]"
                      />
                      Apply discount
                    </span>
                    <span className="text-[11.5px] text-muted">
                      {discEnabled ? `${meta.discountPercent ?? 0}%` : 'No discount'}
                    </span>
                  </label>
                  {discEnabled ? (
                    <div className="mt-2.5 flex items-center gap-2 border-t border-line pt-2.5">
                      <span className="text-[12px] text-ink-2">Discount %</span>
                      <Input
                        type="text"
                        inputMode="decimal"
                        value={meta.discountPercent ? String(meta.discountPercent) : ''}
                        placeholder="0"
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(100, Number(e.target.value) || 0))
                          setMeta((m) => ({ ...m, discountPercent: v }))
                          setItems((list) =>
                            list.map(({ discountPercent: _d, ...rest }) => rest),
                          )
                        }}
                        className="h-9 py-1.5 text-right"
                      />
                    </div>
                  ) : null}
                </div>

                {seller.seal ? (
                  <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl2 border border-line bg-bone px-4 py-3">
                    <input
                      type="checkbox"
                      checked={showSeal}
                      onChange={(e) => setShowSeal(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#b4713a]"
                    />
                    <span className="text-[12.5px] leading-snug text-ink-2">
                      <b className="font-semibold text-ink">Print the seal</b>
                    </span>
                  </label>
                ) : null}

                {seller.signature ? (
                  <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-xl2 border border-line bg-bone px-4 py-3">
                    <input
                      type="checkbox"
                      checked={showSignature}
                      onChange={(e) => setShowSignature(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#b4713a]"
                    />
                    <span className="text-[12.5px] leading-snug text-ink-2">
                      <b className="font-semibold text-ink">Print the signature</b>
                    </span>
                  </label>
                ) : null}
              </aside>
            </div>
          </div>,
          document.body,
        )
      ) : null}

      {/*
        The pages being printed, at their real size and out of sight.

        Off to the left rather than display:none, because a hidden element
        has no layout and the PDF is traced from the layout. Only present
        while a file is being built.
      */}
      {printing ? (
        <div
          ref={printArea}
          aria-hidden
          style={{ position: 'fixed', left: '-10000px', top: 0, width: `${sheetWidthMm}mm` }}
        >
          {printing.map((count, i) => {
            const from = printing.slice(0, i).reduce((s, n) => s + n, 0)
            return (
              <div key={i} style={{ width: `${sheetWidthMm}mm` }}>
                <QuotationDocument
                  meta={meta}
                  seller={seller}
                  buyer={buyer}
                  items={items.slice(from, from + count)}
                  allItems={items}
                  startNo={from}
                  foot={i === printing.length - 1}
                  pageOf={printing.length > 1 ? [i + 1, printing.length] : null}
                  fillTo={template === 'machine' ? 6 : 8}
                  signature={showSignature ? seller.signature ?? null : null}
                  seal={showSeal ? seller.seal ?? null : null}
                />
              </div>
            )
          })}
        </div>
      ) : null}

      {confirmRefresh ? (
        <Modal
          open
          onClose={() => setConfirmRefresh(false)}
          title="Start a fresh quotation?"
          subtitle="This quotation has unsaved changes. Save them before clearing, or discard and start fresh."
          width="max-w-md"
        >
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setConfirmRefresh(false)}>
              Cancel
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setConfirmRefresh(false)
                onNew()
              }}
            >
              Discard &amp; refresh
            </Button>
            <Button
              onClick={async () => {
                const ok = await save()
                if (ok) {
                  setConfirmRefresh(false)
                  onNew()
                }
              }}
            >
              Save &amp; refresh
            </Button>
          </div>
        </Modal>
      ) : null}

      {picking ? (
        <LineForm
          product={picking}
          existing={items.find((i) => i.productId === picking.id) ?? null}
          onAdd={(values) => {
            addProduct(picking, values)
            setPicking(null)
          }}
          onClose={() => setPicking(null)}
        />
      ) : null}

      {addingProduct ? (
        <NewProductModal
          existing={products}
          onClose={() => setAddingProduct(false)}
          onCreated={async (p) => {
            await onProductsChanged()
            addProduct(p)
            setAddingProduct(false)
          }}
        />
      ) : null}

      {addingCompany ? (
        <NewCompanyModal
          existing={companies}
          onClose={() => setAddingCompany(false)}
          onCreated={async (c) => {
            await onCompaniesChanged()
            setBuyerId(c.id)
            setAddingCompany(false)
          }}
        />
      ) : null}
      {createPortal(
        <div id="print-root">
          {printPages
            ? printPages.map((count, i) => {
                const from = printPages.slice(0, i).reduce((s, n) => s + n, 0)
                return (
                  <div key={i} style={{ width: `${sheetWidthMm}mm` }}>
                    <QuotationDocument
                      meta={meta}
                      seller={seller}
                      buyer={buyer}
                      items={items.slice(from, from + count)}
                      allItems={items}
                      startNo={from}
                      foot={i === printPages.length - 1}
                      pageOf={printPages.length > 1 ? [i + 1, printPages.length] : null}
                      fillTo={template === 'machine' ? 6 : 8}
                      signature={showSignature ? seller.signature ?? null : null}
                      seal={showSeal ? seller.seal ?? null : null}
                    />
                  </div>
                )
              })
            : null}
        </div>,
        document.body,
      )}
    </div>
  )
}

function NewCompanyModal({
  existing,
  onClose,
  onCreated,
}: {
  existing: Company[]
  onClose: () => void
  onCreated: (c: Company) => void | Promise<void>
}) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [gstin, setGstin] = useState('')
  const [state, setState] = useState(HOME_STATE)
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    const clean = name.trim()
    if (!clean) {
      setError('Company name is required.')
      return
    }
    if (!address.trim()) {
      setError('Address is required.')
      return
    }
    const dup = existing.find((c) => c.name.trim().toLowerCase() === clean.toLowerCase())
    if (dup) {
      setError(`"${dup.name}" already exists in the companies list.`)
      return
    }
    setSaving(true)
    setError('')
    try {
      const company: Company = {
        id: newId('c'),
        name: clean,
        addressLines: address
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        gstin: gstin.trim().toUpperCase(),
        state,
        phone: phone.trim(),
        email: email.trim(),
        active: true,
      }
      await saveCompany(company)
      await onCreated(company)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save company.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="New company"
      subtitle="Saves to the shared database so it appears on both Quotations and Billing."
      width="max-w-lg"
    >
      <div className="space-y-4">
        <Field label="Company name">
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
            placeholder="e.g. Primetec Industries"
          />
        </Field>
        <Field label="Address" hint="One line per row — printed on the quotation and bill.">
          <TextArea
            rows={3}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder={'No.164/39, Tiny Sector,\nSIDCO Industrial Estate,\nChennai - 600098.'}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="GSTIN">
            <Input
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              placeholder="33AFRPV0173R1ZL"
              className="font-mono tracking-tight"
            />
          </Field>
          <Field label="State">
            <Select value={state} onChange={(e) => setState(e.target.value)}>
              {INDIAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Phone">
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="044 2625 4411"
            />
          </Field>
          <Field label="Email">
            <Input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="accounts@company.in"
            />
          </Field>
        </div>
        {error ? <p className="text-[12.5px] font-semibold text-clay">{error}</p> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? 'Saving…' : 'Save & select'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function NewProductModal({
  existing,
  onClose,
  onCreated,
}: {
  existing: Product[]
  onClose: () => void
  onCreated: (p: Product) => void | Promise<void>
}) {
  const [name, setName] = useState('')
  const [hsn, setHsn] = useState('')
  const [unit, setUnit] = useState('Nos')
  const [rate, setRate] = useState('')
  const [gstRate, setGstRate] = useState('18')
  const [kind, setKind] = useState<'goods' | 'service'>('goods')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    const clean = name.trim()
    if (!clean) {
      setError('Enter the product name.')
      return
    }
    const dup = existing.find((p) => p.name.trim().toLowerCase() === clean.toLowerCase())
    if (dup) {
      setError(`"${dup.name}" already exists in the catalogue.`)
      return
    }
    setSaving(true)
    setError('')
    try {
      const product: Product = {
        id: newId('p'),
        name: clean,
        hsn: hsn.trim(),
        unit,
        per: unit === 'Ltrs' ? 'Ltr' : unit === 'Set' ? 'Set' : 'Each',
        rate: Number(rate) || 0,
        gstRate: Number(gstRate) || 0,
        kind,
        active: true,
      }
      await saveProduct(product)
      await onCreated(product)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save product.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="New product"
      subtitle="Saves to the shared catalogue so it appears on both Quotations and Billing."
      width="max-w-lg"
    >
      <div className="space-y-4">
        <Field label="Product name">
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setError('')
            }}
            placeholder="e.g. Air / Oil Separator"
          />
        </Field>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="HSN / SAC">
            <Input
              value={hsn}
              onChange={(e) => setHsn(e.target.value)}
              placeholder="e.g. 8414"
            />
          </Field>
          <Field label="Unit">
            <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Default rate (Rs.)">
            <Input
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              placeholder="0"
              inputMode="decimal"
            />
          </Field>
          <Field label="GST %">
            <Select value={gstRate} onChange={(e) => setGstRate(e.target.value)}>
              <option value="18">18%</option>
              <option value="12">12%</option>
              <option value="5">5%</option>
              <option value="28">28%</option>
              <option value="0">0%</option>
            </Select>
          </Field>
          <Field label="Type" className="col-span-2">
            <Select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'goods' | 'service')}
            >
              <option value="goods">Goods</option>
              <option value="service">Service</option>
            </Select>
          </Field>
        </div>
        {error ? <p className="text-[12.5px] font-semibold text-clay">{error}</p> : null}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? 'Saving…' : 'Save & add line'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * The quotation sheet is drawn at its real printed width — 164.7mm or
 * 178mm — and then scaled down to sit on screen. A fixed scale works on a
 * laptop and fails on a phone, where the sheet ends up wider than the box
 * and half the quotation is behind a sideways drag nobody discovers.
 *
 * So the box is measured and the sheet scaled to fit it, never past 0.62,
 * which is the size it has always been on a wide screen.
 *
 * The height has to be measured too, and that is the part that was wrong.
 * A CSS transform shrinks what you see and not what the layout reserves, so
 * the box cannot simply wrap the sheet — it would leave a page of white
 * space under every quotation. Giving it the height of one A4 page instead
 * looked right until a quotation ran longer than a page: the sheet kept
 * growing, the box did not, and the last few lines were cut off with
 * nothing to scroll. So the real height is read off the sheet and scaled by
 * the same factor, and the box is exactly as tall as what it is showing,
 * however many lines that is.
 */
function useFitToWidth(sheet: React.RefObject<HTMLDivElement>, widthMm: number) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.62)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const el = box.current
    if (!el) return

    const measure = () => {
      const padding = 32 // p-4 on both sides
      const sheetPx = (widthMm * 96) / 25.4
      const room = el.clientWidth - padding
      const next = Math.min(0.62, Math.max(0.25, room / sheetPx))
      setScale(next)
      // offsetHeight is the laid-out height, which the transform does not touch
      const tall = sheet.current?.offsetHeight ?? 0
      // the +2 keeps rounding from shaving the hairline border off the foot
      if (tall) setHeight(Math.ceil(tall * next) + padding + 2)
    }

    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (sheet.current) ro.observe(sheet.current)
    return () => ro.disconnect()
  }, [sheet, widthMm])

  return { box, scale, height }
}

function TemplateButton({
  active,
  onClick,
  title,
  note,
}: {
  active: boolean
  onClick: () => void
  title: string
  note: string
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-4 py-2 text-left transition-all duration-200 ${
        active
          ? 'border-copper bg-copper text-bone shadow-[0_6px_18px_-6px_rgba(180,113,58,0.7)]'
          : 'border-line-2 bg-card text-ink hover:border-copper hover:text-copper'
      }`}
    >
      <span className="block text-[13px] font-bold leading-none">{title}</span>
      <span className={`block text-[11px] ${active ? 'text-bone/80' : 'text-muted'}`}>{note}</span>
    </button>
  )
}


