import { useEffect, useRef, useState } from 'react'
import axios from 'axios'
import type { OrderResponse } from '../../api/orders'
import { ORDER_STATUS_HE, deleteOrder } from '../../api/orders'
import { createCalendarEvent } from '../../api/calendar'
import { type MeasurerResponse, fetchMeasurers, createMeasurer } from '../../api/measurers'
import { type InstallerResponse, fetchInstallers, createInstaller } from '../../api/installers'
import { PHONE_PATTERN, PHONE_TITLE_HE, sanitizePhoneInput, CRANE_DISCLAIMER_HE, ESTIMATED_QUOTE_NOTICE_HE } from '../../lib/constants'

/* ── Types ──────────────────────────────────────────────────────────── */
interface Photo      { id: string; fileUrl: string }
interface MatSpec    { id: string; marbleType: string; marbleCompany?: string; marbleModelCode: string; finishType: string; squareMeters: number; counterEdgeDetailing: string; waterEdgeRequired: boolean; cooktopBaseFee: number; notes?: string }
interface SinkSpec   { id: string; brand: string; modelName: string; widthMm: number; heightMm: number; depthMm: number; color: string; mountingStyle: string; quantity: number; sinkType?: string; cabinetOpeningCm?: number; notes?: string }
interface Sig        { category: string; signedAt: string }
interface LedgerEntry{ id: string; amountAllocated: number; milestoneTier: number; cleared: boolean }

type Tab = 'workflow' | 'specs' | 'photos'
interface WorkflowDraft {
  notes?: string
  amountDraft?: string
  measPmtTotal?: string
  measPmtConsultant?: string
  measPmtMeasurer?: string
  pricePerSqmDraft?: string
  measureSchedule?: { date: string; time: string }
  selectedMeasurerId?: string
  newMeasurerForm?: { firstName: string; lastName: string; phoneNumber: string }
  measureNote?: string
  layoutArrived?: boolean
  logForm?: { installerId: string; date: string; notes: string }
  newInstallerForm?: { firstName: string; lastName: string; phoneNumber: string }
  finalPmtAmount?: string
  finalPmtNote?: string
}

/* ── Status ordering ────────────────────────────────────────────────── */
const STATUS_STEPS = [
  { status: 'QUOTATION',                   label: 'הצעת מחיר' },
  { status: 'CLOSED_AWAITING_MEASUREMENT', label: 'ממתין למדידה' },
  { status: 'REVIEWING_LAYOUT',            label: 'בדיקת תוכנית' },
  { status: 'PRODUCTION',                  label: 'ייצור' },
  { status: 'AWAITING_INSTALLATION',       label: 'התקנה' },
  { status: 'AWAITING_CUSTOMER_APPROVAL',  label: 'אישור לקוח' },
  { status: 'COMPLETED',                   label: 'הושלם' },
]
function getStepIndex(status: string) {
  if (status === 'PENDING_REPAIR') return 4
  if (status === 'ARCHIVED') return 6
  return Math.max(0, STATUS_STEPS.findIndex(step => step.status === status))
}
function readWorkflowDraft(raw: string | null | undefined, orderId?: string): WorkflowDraft {
  try {
    const localDraft = orderId ? localStorage.getItem(`order-workflow-draft:${orderId}`) : null
    if (localDraft) return JSON.parse(localDraft) as WorkflowDraft
    return raw ? JSON.parse(raw) as WorkflowDraft : {}
  } catch { return {} }
}
const STATUS_COLOR: Record<string, string> = {
  QUOTATION:                   'bg-slate-700 text-slate-300',
  CLOSED_AWAITING_MEASUREMENT: 'bg-blue-900/60 text-blue-300',
  REVIEWING_LAYOUT:            'bg-amber-900/60 text-amber-300',
  PRODUCTION:                  'bg-purple-900/60 text-purple-300',
  AWAITING_INSTALLATION:       'bg-cyan-900/60 text-cyan-300',
  PENDING_REPAIR:              'bg-red-900/60 text-red-300',
  COMPLETED:                   'bg-emerald-900/60 text-emerald-300',
  ARCHIVED:                    'bg-slate-800 text-slate-500',
}
const FINISH_TYPES = ['מבריק', 'מלוטש', 'מט', 'חלק', 'מוברש']

const SINK_BRANDS: Record<string, { models: string[]; colors: string[] }> = {
  'אקוואטופ': {
    models: ['קריסטדור גלקסי','קריסטלייט גרניט','סטרייק','וגאס','פרימוס','הורייזן','נבדה','מונטנה','ורמונט','כרמל','אטלס','קירונה','סוהו','אטלנטיס'],
    colors: ['פולריס','קזבלנקה','סטון','סילבר סטון','פורו','קרבוניום','ברונזה','בטון','אברסט','אלסקה','אלפקה','אינקה','רוקה','בזלת','קרמה','כרומה','מגנוליה'],
  },
  'BLANCO': {
    models: ['נאיה 45','נאיה 5','נאיה 6','נאיה 9','פלאון 5','פלאון 6','פלאון 8','פלאון 9','זיה 9','הוריזן 210','ויזן 210','דיאמונד 210','קלארון','אנדאנו','סבליין','זירוקס','דלאגו 8','אטגון 6','אטגון 8','אטגון U700'],
    colors: ['לבן','יסמין','טרטופו','אלומטליק','פרל גריי','רוק גריי','אנטרציט','נירוסטה','סופט וויט','וולקנו גריי','שחור','קפה'],
  },
}
const CABINET_OPENINGS = [50, 60, 70, 80, 100, 120]
const selCls = 'w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500'

/** 4-hour arrival windows from 07:00 to 22:00 (12 slots, 1-hour steps) */
const MEASURE_TIME_SLOTS = Array.from({ length: 12 }, (_, i) => {
  const start = 7 + i
  const end = start + 4
  const fmt = (h: number) => `${String(h).padStart(2, '0')}:00`
  return { value: fmt(start), label: `${fmt(start)}–${fmt(end)}` }
})

/** Adds whole hours to an "HH:mm" string, wrapping past midnight. */
function addHours(time: string, hours: number): string {
  const [h, m] = time.split(':').map(Number)
  const total = (h + hours) % 24
  return `${String(total).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/* ── Props ──────────────────────────────────────────────────────────── */
interface Props { order: OrderResponse; onBack: () => void; onUpdated: () => void }

export default function OrderDetailView({ order, onBack, onUpdated }: Props) {
  const savedWorkflowDraft = readWorkflowDraft(order.workflowDraft, order.id)
  const orderStepIndex = getStepIndex(order.status)
  const [tab, setTab] = useState<Tab>('workflow')
  const [selectedStepIndex, setSelectedStepIndex] = useState(orderStepIndex)
  const [tabHistory, setTabHistory] = useState<Tab[]>([])
  const [photos, setPhotos]   = useState<Photo[]>([])
  const [specs, setSpecs]     = useState<MatSpec[]>([])
  const [sinks, setSinks]     = useState<SinkSpec[]>([])
  const [sigs, setSigs]       = useState<Sig[]>([])
  const [ledger, setLedger]   = useState<LedgerEntry[]>([])
  const [notes, setNotes]     = useState(savedWorkflowDraft.notes ?? order.notes ?? '')
  const [notesStatus, setNotesStatus] = useState<'' | 'saving' | 'saved'>('')
  const notesSavedRef = useRef(order.notes ?? '')
  const [amountDraft, setAmountDraft] = useState(savedWorkflowDraft.amountDraft ?? (order.totalGrossAmount != null ? String(order.totalGrossAmount) : ''))
  /** Editable agreed deposit; new orders default to ₪5,000. */
  const [depositDraft, setDepositDraft] = useState(order.agreedDepositAmount != null ? String(order.agreedDepositAmount) : '5000')
  const [pricePerSqmDraft, setPricePerSqmDraft] = useState(savedWorkflowDraft.pricePerSqmDraft ?? '')

  /* measurement payment breakdown — all optional */
  const [measPmtTotal, setMeasPmtTotal]           = useState(savedWorkflowDraft.measPmtTotal ?? (order.measurementPaymentTotal != null ? String(order.measurementPaymentTotal) : ''))
  const [measPmtConsultant, setMeasPmtConsultant] = useState(savedWorkflowDraft.measPmtConsultant ?? (order.measurementPaymentToConsultant != null ? String(order.measurementPaymentToConsultant) : ''))
  const [measPmtMeasurer, setMeasPmtMeasurer]     = useState(savedWorkflowDraft.measPmtMeasurer ?? (order.measurementPaymentToMeasurer != null ? String(order.measurementPaymentToMeasurer) : ''))
  const [msg, setMsg]         = useState<{ text: string; ok: boolean }>({ text: '', ok: true })
  const [busy, setBusy]       = useState('')
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleteReason, setDeleteReason] = useState('')
  /* step-4 final payment */
  const [finalPmtAmount, setFinalPmtAmount] = useState(savedWorkflowDraft.finalPmtAmount ?? '')
  const [finalPmtNote, setFinalPmtNote]     = useState(savedWorkflowDraft.finalPmtNote ?? '')

  /* step-2 checkboxes */
  const [measurerPaid, setMeasurerPaid]     = useState(false)
  const [layoutArrived, setLayoutArrived]   = useState(savedWorkflowDraft.layoutArrived ?? false)
  const workflowSaveQueue = useRef<Promise<void>>(Promise.resolve())

  /* measurement upload */
  const [measureNote, setMeasureNote]       = useState(savedWorkflowDraft.measureNote ?? '')
  const [localMeasureUrl, setLocalMeasureUrl] = useState(order.measurementsDocumentUrl ?? '')

  /* send to customer */
  const sendChannel = 'EMAIL' as const
  const [portalLink, setPortalLink]   = useState('')
  const [portalLinkLoading, setPortalLinkLoading] = useState(false)
  const [portalLinkError, setPortalLinkError] = useState(false)
  const [copied, setCopied]           = useState(false)
  const [showPreview, setShowPreview] = useState(false)

  /* measurement scheduling — picked when closing the deal so the measurer's visit lands on the calendar */
  const [measureSchedule, setMeasureSchedule] = useState(savedWorkflowDraft.measureSchedule ?? { date: '', time: '' })

  /* measurer roster — selected (or newly added) when booking the measurement appointment */
  const [measurers, setMeasurers] = useState<MeasurerResponse[]>([])
  const [selectedMeasurerId, setSelectedMeasurerId] = useState(savedWorkflowDraft.selectedMeasurerId ?? '')
  const [showNewMeasurer, setShowNewMeasurer] = useState(false)
  const [newMeasurerForm, setNewMeasurerForm] = useState(savedWorkflowDraft.newMeasurerForm ?? { firstName: '', lastName: '', phoneNumber: '' })

  /* logistics */
  const [installers, setInstallers] = useState<InstallerResponse[]>([])
  const [logForm, setLogForm] = useState(savedWorkflowDraft.logForm ?? { installerId: '', date: '', notes: '' })
  const [showNewInstaller, setShowNewInstaller] = useState(false)
  const [newInstallerForm, setNewInstallerForm] = useState(savedWorkflowDraft.newInstallerForm ?? { firstName: '', lastName: '', phoneNumber: '' })

  /* specs form */
  const [specForm, setSpecForm] = useState({ marbleType: 'קוורץ', marbleCompany: '', marbleModelCode: '', finishType: 'מבריק', squareMeters: '', counterEdgeDetailing: '', waterEdgeRequired: false, cooktopBaseFee: '200', notes: '' })
  const [sinkForm, setSinkForm] = useState({ brand: '', modelName: '', widthMm: '', heightMm: '', depthMm: '', color: '', mountingStyle: 'UNDERMOUNT', quantity: '2', sinkType: 'SINGLE', cabinetOpeningCm: '', notes: '' })

  /* editing an existing marble/sink spec */
  const [editingSpecId, setEditingSpecId] = useState<string | null>(null)
  const [editSpecForm, setEditSpecForm] = useState({ marbleType: 'קוורץ', marbleCompany: '', marbleModelCode: '', finishType: 'מבריק', squareMeters: '', counterEdgeDetailing: '', waterEdgeRequired: false, cooktopBaseFee: '200', notes: '' })
  const [editingSinkId, setEditingSinkId] = useState<string | null>(null)
  const [editSinkForm, setEditSinkForm] = useState({ brand: '', modelName: '', widthMm: '', heightMm: '', depthMm: '', color: '', mountingStyle: 'UNDERMOUNT', quantity: '2', sinkType: 'SINGLE', cabinetOpeningCm: '', notes: '' })
  const [sinkBrandSel, setSinkBrandSel] = useState('')
  const [sinkModelSel, setSinkModelSel] = useState('')
  const [sinkColorSel, setSinkColorSel] = useState('')
  const [editSinkBrandSel, setEditSinkBrandSel] = useState('')
  const [editSinkModelSel, setEditSinkModelSel] = useState('')
  const [editSinkColorSel, setEditSinkColorSel] = useState('')
  const [specsTab, setSpecsTab] = useState<'marble' | 'sinks'>('marble')
  const [showSpecForm, setShowSpecForm] = useState(false)
  const [showSinkForm, setShowSinkForm] = useState(false)

  const photoRef   = useRef<HTMLInputElement>(null)
  const measureRef = useRef<HTMLInputElement>(null)
  const layoutRef  = useRef<HTMLInputElement>(null)
  const savedDepositRef = useRef<number | null>(order.agreedDepositAmount)

  function flash(text: string, ok = true) { setMsg({ text, ok }); setTimeout(() => setMsg({ text: '', ok: true }), 4000) }

  function navigateTab(nextTab: Tab) {
    if (nextTab === tab) return
    setTabHistory(history => [...history, tab])
    setTab(nextTab)
  }

  function handleBack() {
    if (tabHistory.length > 0) {
      const previousTab = tabHistory[tabHistory.length - 1]
      setTabHistory(history => history.slice(0, -1))
      setTab(previousTab)
      return
    }
    onBack()
  }

  function reloadOrderData() {
    axios.get(`/api/v1/orders/${order.id}/photos`).then(r => setPhotos(r.data)).catch(() => {})
    axios.get(`/api/v1/orders/${order.id}/materials`).then(r => setSpecs(r.data)).catch(() => {})
    axios.get(`/api/v1/orders/${order.id}/sinks`).then(r => setSinks(r.data)).catch(() => {})
    axios.get(`/api/v1/orders/${order.id}/signatures`).then(r => setSigs(r.data)).catch(() => {})
    axios.get(`/api/v1/orders/${order.id}/payments`).then(r => setLedger(r.data)).catch(() => {})
    fetchInstallers().then(setInstallers).catch(() => {})
    fetchMeasurers().then(setMeasurers).catch(() => {})
    axios.get<Array<{ installerUserId: string; deliveryScheduledDate: string; installerNotes?: string | null; primary: boolean }>>(`/api/v1/orders/${order.id}/logistics`)
      .then(r => {
        const assignment = r.data.find(item => item.primary) ?? r.data[0]
        if (!assignment) return
        const localDate = new Date(assignment.deliveryScheduledDate)
        localDate.setMinutes(localDate.getMinutes() - localDate.getTimezoneOffset())
        setLogForm(current => current.installerId || current.date || current.notes ? current : {
          installerId: assignment.installerUserId,
          date: localDate.toISOString().slice(0, 16),
          notes: assignment.installerNotes ?? '',
        })
      }).catch(() => {})
  }

  /** Adds a new measurer to the roster and selects it immediately for the appointment being booked. */
  async function addMeasurer() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    if (!newMeasurerForm.firstName || !newMeasurerForm.phoneNumber) {
      flash('מלא שם פרטי וטלפון', false); return
    }
    setBusy('measurer-add')
    try {
      const m = await createMeasurer(newMeasurerForm)
      setMeasurers(ms => [...ms, m])
      setSelectedMeasurerId(m.id)
      setNewMeasurerForm({ firstName: '', lastName: '', phoneNumber: '' })
      setShowNewMeasurer(false)
      flash('המודד נוסף לרשימה ונבחר')
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בהוספת מודד', false) }
    finally { setBusy('') }
  }

  /** Adds a new installer to the roster and selects it immediately for this assignment. */
  async function addInstaller() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    if (!newInstallerForm.firstName || !newInstallerForm.phoneNumber) {
      flash('מלא שם פרטי וטלפון', false); return
    }
    setBusy('installer-add')
    try {
      const i = await createInstaller(newInstallerForm)
      setInstallers(is => [...is, i])
      setLogForm(f => ({ ...f, installerId: i.id }))
      setNewInstallerForm({ firstName: '', lastName: '', phoneNumber: '' })
      setShowNewInstaller(false)
      flash('המתקין נוסף לרשימה ונבחר')
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בהוספת מתקין', false) }
    finally { setBusy('') }
  }

  // Reload when order changes (catches status changes after upload)
  useEffect(() => { reloadOrderData() }, [order.id, order.status])

  useEffect(() => {
    const saved = readWorkflowDraft(order.workflowDraft, order.id)
    savedDepositRef.current = order.agreedDepositAmount
    setSelectedStepIndex(getStepIndex(order.status))
    setAmountDraft(saved.amountDraft ?? (order.totalGrossAmount != null ? String(order.totalGrossAmount) : ''))
    setDepositDraft(order.agreedDepositAmount != null ? String(order.agreedDepositAmount) : '5000')
    setNotes(saved.notes ?? order.notes ?? '')
    notesSavedRef.current = order.notes ?? ''
    setMeasPmtTotal(saved.measPmtTotal ?? (order.measurementPaymentTotal != null ? String(order.measurementPaymentTotal) : ''))
    setMeasPmtConsultant(saved.measPmtConsultant ?? (order.measurementPaymentToConsultant != null ? String(order.measurementPaymentToConsultant) : ''))
    setMeasPmtMeasurer(saved.measPmtMeasurer ?? (order.measurementPaymentToMeasurer != null ? String(order.measurementPaymentToMeasurer) : ''))
    setPricePerSqmDraft(saved.pricePerSqmDraft ?? '')
    setMeasureSchedule(saved.measureSchedule ?? { date: '', time: '' })
    setSelectedMeasurerId(saved.selectedMeasurerId ?? '')
    setNewMeasurerForm(saved.newMeasurerForm ?? { firstName: '', lastName: '', phoneNumber: '' })
    setMeasureNote(saved.measureNote ?? '')
    setLayoutArrived(saved.layoutArrived ?? false)
    setLogForm(saved.logForm ?? { installerId: '', date: '', notes: '' })
    setNewInstallerForm(saved.newInstallerForm ?? { firstName: '', lastName: '', phoneNumber: '' })
    setFinalPmtAmount(saved.finalPmtAmount ?? '')
    setFinalPmtNote(saved.finalPmtNote ?? '')
  }, [order.id])

  useEffect(() => {
    setSelectedStepIndex(getStepIndex(order.status))
  }, [order.status])

  useEffect(() => {
    const workflowDraft: WorkflowDraft = {
      notes,
      amountDraft,
      measPmtTotal,
      measPmtConsultant,
      measPmtMeasurer,
      pricePerSqmDraft,
      measureSchedule,
      selectedMeasurerId,
      newMeasurerForm,
      measureNote,
      layoutArrived,
      logForm,
      newInstallerForm,
      finalPmtAmount,
      finalPmtNote,
    }
    const serializedDraft = JSON.stringify(workflowDraft)
    try { localStorage.setItem(`order-workflow-draft:${order.id}`, serializedDraft) } catch { /* browser storage may be unavailable */ }
    const timeout = setTimeout(() => {
      workflowSaveQueue.current = workflowSaveQueue.current
        .catch(() => {})
        .then(async () => {
          await axios.put(`/api/v1/orders/${order.id}`, { workflowDraft: serializedDraft })
          if (localStorage.getItem(`order-workflow-draft:${order.id}`) === serializedDraft) {
            localStorage.removeItem(`order-workflow-draft:${order.id}`)
          }
        })
        .catch(() => {})
    }, 350)
    return () => clearTimeout(timeout)
  }, [order.id, notes, amountDraft, measPmtTotal, measPmtConsultant, measPmtMeasurer, pricePerSqmDraft, measureSchedule, selectedMeasurerId, newMeasurerForm, measureNote, layoutArrived, logForm, newInstallerForm, finalPmtAmount, finalPmtNote])

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (!amountDraft || !(Number(amountDraft) > 0)) return
      if (Number(amountDraft) === Number(order.totalGrossAmount ?? 0)) return
      axios.put(`/api/v1/orders/${order.id}`, { totalGrossAmount: amountDraft }).catch(() => {})
    }, 500)
    return () => clearTimeout(timeout)
  }, [order.id, order.totalGrossAmount, amountDraft])

  useEffect(() => {
    const values: Array<[string, string, number | null]> = [
      ['measurementPaymentTotal', measPmtTotal, order.measurementPaymentTotal],
      ['measurementPaymentToConsultant', measPmtConsultant, order.measurementPaymentToConsultant],
      ['measurementPaymentToMeasurer', measPmtMeasurer, order.measurementPaymentToMeasurer],
    ]
    const timeout = setTimeout(() => {
      const changed = values.filter(([, value, saved]) => value.trim() !== (saved == null ? '' : String(saved)))
      if (!changed.length) return
      const fields = Object.fromEntries(changed.map(([key, value]) => [key, value || null]))
      axios.put(`/api/v1/orders/${order.id}`, fields).catch(() => {})
    }, 500)
    return () => clearTimeout(timeout)
  }, [order.id, order.measurementPaymentTotal, order.measurementPaymentToConsultant, order.measurementPaymentToMeasurer, measPmtTotal, measPmtConsultant, measPmtMeasurer])

  useEffect(() => {
    const nextDeposit = depositDraft.trim() === '' ? 5000 : Number(depositDraft)
    const savedDeposit = savedDepositRef.current
    if (!Number.isFinite(nextDeposit) || nextDeposit < 0) return
    if (savedDeposit != null && Math.abs(nextDeposit - savedDeposit) < 0.01) return
    const timeout = setTimeout(() => {
      axios.put(`/api/v1/orders/${order.id}`, { agreedDepositAmount: nextDeposit })
        .then(() => { savedDepositRef.current = nextDeposit })
        .catch(() => {})
    }, 350)
    return () => clearTimeout(timeout)
  }, [order.id, order.agreedDepositAmount, depositDraft])

  // Ensure there is always a valid link ready for manual sharing, without sending a notification.
  useEffect(() => { void ensurePortalLink() }, [order.id])

  // Keep local measurement URL in sync with refreshed order prop
  useEffect(() => {
    if (order.measurementsDocumentUrl) setLocalMeasureUrl(order.measurementsDocumentUrl)
  }, [order.measurementsDocumentUrl])

  const layoutSigned = sigs.some(s => s.category === 'SLAB_LAYOUT_APPROVAL')
  const finalSigned  = sigs.some(s => s.category === 'FINAL_POST_INSTALLATION')

  useEffect(() => {
    if (order.status !== 'REVIEWING_LAYOUT' || layoutSigned) return
    const interval = setInterval(() => {
      axios.get(`/api/v1/orders/${order.id}/signatures`).then(r => setSigs(r.data)).catch(() => {})
    }, 10000)
    return () => clearInterval(interval)
  }, [order.id, order.status, layoutSigned])

  // Poll for the post-installation signature during AWAITING_INSTALLATION (installer signs)
  // and AWAITING_CUSTOMER_APPROVAL (customer signs via portal to confirm work is done).
  useEffect(() => {
    if ((order.status !== 'AWAITING_INSTALLATION' && order.status !== 'AWAITING_CUSTOMER_APPROVAL') || finalSigned) return
    const interval = setInterval(() => {
      axios.get(`/api/v1/orders/${order.id}/signatures`).then(r => setSigs(r.data)).catch(() => {})
    }, 10000)
    return () => clearInterval(interval)
  }, [order.id, order.status, finalSigned])
  const depositCleared = ledger.some(l => l.milestoneTier === 1 && l.cleared)
  const stepIndex = orderStepIndex
  const activeStepIndex = selectedStepIndex
  const editingPastStep = activeStepIndex < stepIndex

  /** A clear, complete proposal — marble specs filled in AND a known total amount — is required before the customer can be asked to approve and sign. */
  const quoteComplete = specs.length > 0 && order.totalGrossAmount != null

  // Calculate an initial proposal estimate from square meters and a consultant-entered price per square meter.
  const totalSquareMeters = specs.reduce((sum, spec) => sum + (Number(spec.squareMeters) || 0), 0)
  const initialQuoteEstimate = pricePerSqmDraft && totalSquareMeters > 0
    ? parseFloat(pricePerSqmDraft) * totalSquareMeters
    : null

  /* ── Actions ──────────────────────────────────────────────────────── */
  const defaultDepositAmount = 5000
  /** Agreed deposit: the saved/custom amount, or ₪5,000 for a new order. */
  const agreedDeposit        = depositDraft ? parseFloat(depositDraft) : defaultDepositAmount
  const agreedBalance        = order.totalGrossAmount != null ? Number(order.totalGrossAmount) - agreedDeposit : null
  const depositIsCustom      = Math.abs(agreedDeposit - defaultDepositAmount) > 0.01
  /** In STEP 2: manual "למודד" field overrides the agreed deposit. */
  const effectiveMeasurerFee = measPmtMeasurer ? parseFloat(measPmtMeasurer) : agreedDeposit
  // Smart auto-fill: whenever two of the three measurement-payment fields are known, compute the third.
  const onMeasTotalChange = (val: string) => {
    setMeasPmtTotal(val)
    const t = parseFloat(val), c = parseFloat(measPmtConsultant), m = parseFloat(measPmtMeasurer)
    if (!isNaN(t) && !isNaN(c)) setMeasPmtMeasurer(String(+(t - c).toFixed(2)))
    else if (!isNaN(t) && !isNaN(m)) setMeasPmtConsultant(String(+(t - m).toFixed(2)))
  }
  const onMeasConsultantChange = (val: string) => {
    setMeasPmtConsultant(val)
    const t = parseFloat(measPmtTotal), c = parseFloat(val), m = parseFloat(measPmtMeasurer)
    if (!isNaN(t) && !isNaN(c)) setMeasPmtMeasurer(String(+(t - c).toFixed(2)))
    else if (!isNaN(c) && !isNaN(m)) setMeasPmtTotal(String(+(c + m).toFixed(2)))
  }
  const onMeasMeasurerChange = (val: string) => {
    setMeasPmtMeasurer(val)
    const t = parseFloat(measPmtTotal), c = parseFloat(measPmtConsultant), m = parseFloat(val)
    if (!isNaN(t) && !isNaN(m)) setMeasPmtConsultant(String(+(t - m).toFixed(2)))
    else if (!isNaN(c) && !isNaN(m)) setMeasPmtTotal(String(+(c + m).toFixed(2)))
  }

  /** How much of the total is still outstanding (total minus all cleared ledger entries). */
  const totalCleared  = ledger.filter(l => l.cleared).reduce((s, l) => s + Number(l.amountAllocated), 0)
  // Consultant's measurement fee is stored on the order (not in the ledger) — must add it separately
  const consultantMeasurementFee = measPmtConsultant ? parseFloat(measPmtConsultant) : 0
  const measurerFee              = measPmtMeasurer   ? parseFloat(measPmtMeasurer)   : 0
  const totalPaidSoFar  = totalCleared + consultantMeasurementFee + measurerFee
  const amountRemaining = order.totalGrossAmount != null ? Number(order.totalGrossAmount) - totalPaidSoFar : null

  /* Auto-save notes on debounce — no save button needed */
  useEffect(() => {
    if (notes === notesSavedRef.current) return
    setNotesStatus('saving')
    const t = setTimeout(async () => {
      try {
        await axios.put(`/api/v1/orders/${order.id}`, { notes: notes || null })
        notesSavedRef.current = notes
        setNotesStatus('saved')
        setTimeout(() => setNotesStatus(''), 2000)
      } catch { setNotesStatus('') }
    }, 1200)
    return () => clearTimeout(t)
  }, [notes, order.id])

  async function saveMeasurementPayment(field: string, value: string) {
    await axios.put(`/api/v1/orders/${order.id}`, { [field]: value || null }).catch(() => {})
  }

  /** Saves the total amount automatically once the consultant moves away from the field — no extra click needed. */
  async function saveAmount() {
    const current = order.totalGrossAmount != null ? String(order.totalGrossAmount) : ''
    if (amountDraft === current) return
    if (amountDraft && !(parseFloat(amountDraft) > 0)) { flash('סכום כולל חייב להיות גדול מ-0', false); return }
    setBusy('amount')
    try {
      await axios.put(`/api/v1/orders/${order.id}`, { totalGrossAmount: amountDraft || null })
      flash('הסכום עודכן')
      onUpdated()
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בעדכון הסכום', false) }
    finally { setBusy('') }
  }

  async function recordMeasurerPayment() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    if (!measurerPaid) { flash('יש לסמן אישור תשלום למודד', false); return }
    setBusy('measurer')
    try {
      const entry = await axios.post(`/api/v1/orders/${order.id}/payments`, {
        amountAllocated: effectiveMeasurerFee.toFixed(2),
        milestoneTier: 1,
      })
      await axios.put(`/api/v1/orders/${order.id}/payments/${entry.data.id}/clear`)
      flash('תשלום למודד נרשם')
      setLedger(l => [...l, { ...entry.data, cleared: true }])
      setMeasurerPaid(false)
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה', false) }
    finally { setBusy('') }
  }

  async function confirmFinalPaymentAndAdvance() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    const effectiveAmount = finalPmtAmount ? parseFloat(finalPmtAmount) : (amountRemaining ?? 0)
    if (!(effectiveAmount > 0)) { flash('יש להזין סכום גדול מ-0', false); return }
    setBusy('final-pmt')
    try {
      const entry = await axios.post(`/api/v1/orders/${order.id}/payments`, {
        amountAllocated: effectiveAmount.toFixed(2),
        milestoneTier: 2,
      })
      await axios.put(`/api/v1/orders/${order.id}/payments/${entry.data.id}/clear`)
      await axios.put(`/api/v1/orders/${order.id}/status`, { targetStatus: 'AWAITING_CUSTOMER_APPROVAL' })
      flash('✓ תשלום אושר — ממתין לאישור לקוח')
      onUpdated()
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה', false) }
    finally { setBusy('') }
  }

  async function advanceTo(target: string) {
    if (editingPastStep) { flash('לא ניתן לשנות סטטוס מתוך עריכת שלב קודם', false); return }
    setBusy('advance')
    try {
      await axios.put(`/api/v1/orders/${order.id}/status`, { targetStatus: target })
      flash('סטטוס עודכן')
      onUpdated()
    } catch (e: any) { flash(e?.response?.data?.detail || 'לא ניתן להתקדם — בדוק שהתנאים מולאו', false) }
    finally { setBusy('') }
  }

  /** Closes the deal and books a 4-hour arrival window for the measurer's site visit on the shared calendar (visible to Hotman too). */
  async function closeDealAndScheduleMeasurement() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    if (!selectedMeasurerId) { flash('בחר מודד מהרשימה (או הוסף מודד חדש) לפני קביעת התור', false); return }
    if (!measureSchedule.date || !measureSchedule.time) { flash('בחר תאריך ושעת התחלה להגעת המודד', false); return }
    setBusy('advance')
    try {
      const endTime = addHours(measureSchedule.time, 4)
      await axios.put(`/api/v1/orders/${order.id}/status`, { targetStatus: 'CLOSED_AWAITING_MEASUREMENT' })
      await createCalendarEvent({
        title: `מדידה — ${order.customerFullName}`,
        eventType: 'MEASUREMENT',
        relatedOrderId: order.id,
        measurerId: selectedMeasurerId,
        eventDate: measureSchedule.date,
        startTime: measureSchedule.time,
        endTime,
      })
      flash(`העסקה נסגרה ונקבע תור למודד ביומן — בין ${measureSchedule.time} ל-${endTime}`)
      onUpdated()
    } catch (e: any) { flash(e?.response?.data?.detail || 'לא ניתן להתקדם — בדוק שהתנאים מולאו', false) }
    finally { setBusy('') }
  }

  async function uploadMeasurement(file: File) {
    setBusy('measure')
    try {
      const fd = new FormData(); fd.append('file', file)
      if (measureNote) fd.append('notes', measureNote)
      const res = await axios.post(`/api/v1/orders/${order.id}/measurements`, fd)
      // Save URL immediately so it shows before the order refresh completes
      const url = res.data?.measurementsDocumentUrl ?? ''
      if (url) setLocalMeasureUrl(url)
      flash('מדידות הועלו בהצלחה ✓')
      onUpdated()
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בהעלאה', false) }
    finally { setBusy('') }
  }

  async function uploadLayout(file: File) {
    setBusy('layout')
    try {
      const fd = new FormData(); fd.append('file', file)
      const res = await axios.post<{ layoutDocumentUrl: string; portalUrl: string }>(`/api/v1/orders/${order.id}/layout`, fd)
      setPortalLink(res.data?.portalUrl ?? '')
      flash('תוכנית הפריסה הועלתה — הלקוח קיבל הודעה עם קישור לחתימה (ניתן גם להעתיק ולשלוח ידנית)')
      onUpdated()
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בהעלאה', false) }
    finally { setBusy('') }
  }

  async function sendToCustomer() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    if (!quoteComplete) {
      const missing: string[] = []
      if (specs.length === 0) missing.push('מפרט שיש/אבן (להבדיל מכיור) — "סוג / קוד שיש" ו"שטח (מ"ר)" בתת-הלשונית "שיש ואבן"')
      if (order.totalGrossAmount == null) missing.push('סכום כולל ברור להזמנה')
      flash(`יש להשלים לפני שליחה ללקוח לאישור — חסר: ${missing.join(' וגם ')}`, false)
      return
    }
    setBusy('send')
    try {
      const res = await axios.post('/api/v1/portal/auth/request', { customerId: order.customerId, channel: sendChannel })
      const url = res.data?.portalUrl ?? ''
      setPortalLink(url)
      if (res.data?.delivered) {
        flash(`✓ קישור נשלח ל-${order.customerEmail} — ניתן גם להעתיק ידנית`)
      } else {
        flash(`⚠ הקישור נוצר אך השליחה ל-${order.customerEmail} נכשלה — יש להעתיק ולשלוח ידנית`, false)
      }
    } catch (e: any) { flash(e?.response?.data?.detail || 'השליחה האוטומטית נכשלה. הקישור מופיע למעלה ואפשר להעתיק ולשלוח אותו ידנית.', false) }
    finally { setBusy('') }
  }

  async function sendPreviewLink() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    setBusy('send-preview')
    try {
      const res = await axios.post('/api/v1/portal/auth/request', { customerId: order.customerId, channel: sendChannel })
      const url = res.data?.portalUrl ?? ''
      setPortalLink(url)
      if (res.data?.delivered) {
        flash(`✓ קישור נשלח ל-${order.customerEmail}`)
      } else {
        flash(`⚠ הקישור נוצר אך השליחה ל-${order.customerEmail} נכשלה — העתיקי ושלחי ידנית`, false)
      }
    } catch (e: any) { flash(e?.response?.data?.detail || 'השליחה האוטומטית נכשלה. הקישור מופיע למעלה ואפשר להעתיק ולשלוח אותו ידנית.', false) }
    finally { setBusy('') }
  }

  async function copyPortalLink() {
    if (!portalLink) { flash('הקישור עדיין נטען', false); return }
    try {
      await navigator.clipboard.writeText(portalLink)
      setCopied(true)
      setTimeout(() => setCopied(false), 3000)
    } catch { flash('לא ניתן להעתיק — העתיקי ידנית', false) }
  }

  async function ensurePortalLink() {
    setPortalLinkLoading(true)
    setPortalLinkError(false)
    try {
      const current = await axios.get<{ portalUrl: string }>(`/api/v1/portal/auth/current-link?customerId=${order.customerId}`)
      if (current.data?.portalUrl) {
        setPortalLink(current.data.portalUrl)
        return
      }
      const created = await axios.post<{ portalUrl: string }>('/api/v1/portal/auth/link', null, { params: { customerId: order.customerId } })
      setPortalLink(created.data.portalUrl)
    } catch {
      setPortalLinkError(true)
    } finally {
      setPortalLinkLoading(false)
    }
  }

  async function sendPortalLink(channel: 'EMAIL' | 'WHATSAPP') {
    setBusy(`send-${channel.toLowerCase()}`)
    try {
      const response = await axios.post<{ portalUrl: string; delivered: boolean }>(
        '/api/v1/portal/auth/request',
        { customerId: order.customerId, channel },
      )
      if (response.data?.portalUrl) setPortalLink(response.data.portalUrl)
      const channelName = channel === 'WHATSAPP' ? 'WhatsApp' : 'אימייל'
      if (response.data?.delivered) {
        flash(`הקישור נשלח ללקוח ב${channelName}. אפשר לשלוח אותו שוב בכל שלב.`)
      } else {
        flash(`השליחה ב${channelName} לא הצליחה. הקישור עדיין זמין למעלה להעתקה ולשליחה ידנית.`, false)
      }
    } catch (e: any) {
      flash(e?.response?.data?.detail || 'השליחה נכשלה. הקישור נשאר זמין למעלה לשיתוף ידני.', false)
    } finally {
      setBusy('')
    }
  }

  async function uploadPhoto(file: File) {
    setBusy('photo')
    try {
      const fd = new FormData()
      fd.append('file', file)
      await axios.post(`/api/v1/orders/${order.id}/photos`, fd)
      flash('תמונה הועלתה')
      // Reload from server to ensure consistent state
      const r = await axios.get(`/api/v1/orders/${order.id}/photos`)
      setPhotos(r.data)
    } catch (e: any) {
      flash(e?.response?.data?.detail || `שגיאה: ${e?.response?.status ?? 'לא ידוע'}`, false)
    } finally { setBusy('') }
  }

  async function addSink() {
    const missing: string[] = []
    if (!sinkForm.brand)     missing.push('מותג')
    if (!sinkForm.modelName) missing.push('דגם')
    if (missing.length > 0) { flash(`יש למלא ${missing.join(' ו')} לפני הוספת הכיור`, false); return }
    setBusy('sink')
    try {
      const cabinetCm = parseInt(sinkForm.cabinetOpeningCm) || null
      const r = await axios.post(`/api/v1/orders/${order.id}/sinks`, {
        ...sinkForm,
        widthMm:  parseInt(sinkForm.widthMm)  || 0,
        heightMm: parseInt(sinkForm.heightMm) || 0,
        depthMm:  parseInt(sinkForm.depthMm)  || 0,
        quantity: parseInt(sinkForm.quantity) || 1,
        cabinetOpeningCm: cabinetCm,
      })
      setSinks(s => [...s, {
        ...sinkForm, id: r.data.id,
        widthMm: 0, heightMm: 0, depthMm: 0,
        quantity: parseInt(sinkForm.quantity)||1,
        cabinetOpeningCm: cabinetCm ?? undefined,
      }])
      setSinkForm({ brand:'', modelName:'', widthMm:'', heightMm:'', depthMm:'', color:'', mountingStyle:'UNDERMOUNT', quantity:'2', sinkType:'SINGLE', cabinetOpeningCm:'', notes:'' })
      setSinkBrandSel(''); setSinkModelSel(''); setSinkColorSel('')
      setShowSinkForm(false)
      flash('כיור נוסף')
    } catch { flash('שגיאה', false) }
    finally { setBusy('') }
  }

  async function addSpec() {
    const missing: string[] = []
    if (!specForm.marbleModelCode.trim()) missing.push('קוד / דגם שיש')
    if (!(parseFloat(specForm.squareMeters) > 0)) missing.push('שטח (מ"ר) — מספר גדול מ-0')
    if (missing.length > 0) { flash(`יש למלא ${missing.join(' ו')} לפני הוספת המפרט`, false); return }
    setBusy('spec')
    const isQuartz = specForm.marbleType === 'קוורץ'
    const cooktopFee = isQuartz ? parseFloat(specForm.cooktopBaseFee || '200') : 0
    const waterEdge  = isQuartz ? specForm.waterEdgeRequired : false
    try {
      const r = await axios.post(`/api/v1/orders/${order.id}/materials`, {
        ...specForm, squareMeters: parseFloat(specForm.squareMeters),
        cooktopBaseFee: cooktopFee, waterEdgeRequired: waterEdge,
      })
      setSpecs(s => [...s, { ...specForm, id: r.data.id, squareMeters: parseFloat(specForm.squareMeters), cooktopBaseFee: cooktopFee, waterEdgeRequired: waterEdge }])
      setSpecForm({ marbleType: 'קוורץ', marbleCompany: '', marbleModelCode: '', finishType: 'מבריק', squareMeters: '', counterEdgeDetailing: '', waterEdgeRequired: false, cooktopBaseFee: '200', notes: '' })
      setShowSpecForm(false)
      flash('מפרט נוסף')
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בשמירת המפרט', false) }
    finally { setBusy('') }
  }

  // Save a new marble spec when the consultant leaves the add-form (onBlur on
  // the container). A debounce-timer approach fired mid-typing if the user
  // paused while writing notes — this is safer: save on focus-leave only.
  function tryAddSpecOnBlur(e: React.FocusEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    if (specForm.marbleModelCode.trim() && parseFloat(specForm.squareMeters) > 0 && busy !== 'spec') {
      addSpec()
    }
  }

  function tryAddSinkOnBlur(e: React.FocusEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
    if (sinkForm.brand.trim() && sinkForm.modelName.trim() && busy !== 'sink') {
      addSink()
    }
  }

  // Switching between marble/sink sub-tabs while an add-form has pending data:
  // onMouseDown fires before blur, so we save + switch atomically here and call
  // e.preventDefault() to suppress the subsequent blur-triggered save (which
  // would otherwise double-save or, worse, swallow the tab click entirely).
  function handleSpecsTabSwitch(e: React.MouseEvent, newTab: 'marble' | 'sinks') {
    e.preventDefault()
    if (newTab === 'sinks' && specForm.marbleModelCode.trim() && parseFloat(specForm.squareMeters) > 0 && busy !== 'spec') {
      addSpec()
    } else if (newTab === 'sinks') {
      setShowSpecForm(false)
    }
    if (newTab === 'marble' && sinkForm.brand.trim() && sinkForm.modelName.trim() && busy !== 'sink') {
      addSink()
    } else if (newTab === 'marble') {
      setShowSinkForm(false)
    }
    setSpecsTab(newTab)
  }

  function startEditSpec(s: MatSpec) {
    setEditingSpecId(s.id)
    setEditSpecForm({
      marbleType: s.marbleType || 'קוורץ',
      marbleCompany: s.marbleCompany ?? '',
      marbleModelCode: s.marbleModelCode,
      finishType: s.finishType,
      squareMeters: String(s.squareMeters),
      counterEdgeDetailing: s.counterEdgeDetailing,
      waterEdgeRequired: s.waterEdgeRequired,
      cooktopBaseFee: String(s.cooktopBaseFee),
      notes: s.notes ?? '',
    })
  }

  async function saveEditSpec(specId: string) {
    const missing: string[] = []
    if (!editSpecForm.marbleModelCode.trim()) missing.push('קוד / דגם שיש')
    if (!(parseFloat(editSpecForm.squareMeters) > 0)) missing.push('שטח (מ"ר) — מספר גדול מ-0')
    if (missing.length > 0) { flash(`יש למלא ${missing.join(' ו')}`, false); return }
    setBusy('spec-edit')
    const isQuartz = editSpecForm.marbleType === 'קוורץ'
    const cooktopFee = isQuartz ? parseFloat(editSpecForm.cooktopBaseFee || '200') : 0
    const waterEdge  = isQuartz ? editSpecForm.waterEdgeRequired : false
    try {
      await axios.put(`/api/v1/orders/${order.id}/materials/${specId}`, {
        ...editSpecForm,
        squareMeters: parseFloat(editSpecForm.squareMeters),
        cooktopBaseFee: cooktopFee,
        waterEdgeRequired: waterEdge,
      })
      setSpecs(list => list.map(s => s.id === specId
        ? { ...editSpecForm, id: specId, squareMeters: parseFloat(editSpecForm.squareMeters), cooktopBaseFee: cooktopFee, waterEdgeRequired: waterEdge }
        : s))
      setEditingSpecId(null)
      flash('המפרט עודכן')
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בעדכון המפרט', false) }
    finally { setBusy('') }
  }

  function startEditSink(s: SinkSpec) {
    setEditingSinkId(s.id)
    const knownBrand = s.brand in SINK_BRANDS
    setEditSinkBrandSel(knownBrand ? s.brand : (s.brand ? 'אחר' : ''))
    const models = knownBrand ? SINK_BRANDS[s.brand].models : []
    setEditSinkModelSel(knownBrand ? (models.includes(s.modelName) ? s.modelName : (s.modelName ? 'אחר' : '')) : '')
    const colors = knownBrand ? SINK_BRANDS[s.brand].colors : []
    setEditSinkColorSel(knownBrand ? (colors.includes(s.color) ? s.color : (s.color ? 'אחר' : '')) : '')
    setEditSinkForm({
      brand: s.brand,
      modelName: s.modelName,
      widthMm: String(s.widthMm),
      heightMm: String(s.heightMm),
      depthMm: String(s.depthMm),
      color: s.color,
      mountingStyle: s.mountingStyle,
      quantity: String(s.quantity),
      sinkType: s.sinkType || 'SINGLE',
      cabinetOpeningCm: s.cabinetOpeningCm ? String(s.cabinetOpeningCm) : '',
      notes: s.notes ?? '',
    })
  }

  async function saveEditSink(sinkId: string) {
    const missing: string[] = []
    if (!editSinkForm.brand.trim()) missing.push('מותג')
    if (!editSinkForm.modelName.trim()) missing.push('דגם')
    if (missing.length > 0) { flash(`יש למלא ${missing.join(' ו')}`, false); return }
    setBusy('sink-edit')
    try {
      const cabinetCm = parseInt(editSinkForm.cabinetOpeningCm) || null
      await axios.put(`/api/v1/orders/${order.id}/sinks/${sinkId}`, {
        ...editSinkForm,
        widthMm: parseInt(editSinkForm.widthMm) || 0,
        heightMm: parseInt(editSinkForm.heightMm) || 0,
        depthMm: parseInt(editSinkForm.depthMm) || 0,
        quantity: parseInt(editSinkForm.quantity) || 1,
        cabinetOpeningCm: cabinetCm,
      })
      setSinks(list => list.map(s => s.id === sinkId
        ? { ...editSinkForm, id: sinkId, widthMm: parseInt(editSinkForm.widthMm)||0, heightMm: parseInt(editSinkForm.heightMm)||0, depthMm: parseInt(editSinkForm.depthMm)||0, quantity: parseInt(editSinkForm.quantity)||1, cabinetOpeningCm: cabinetCm ?? undefined }
        : s))
      setEditingSinkId(null)
      flash('הכיור עודכן')
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה בעדכון הכיור', false) }
    finally { setBusy('') }
  }

  /** Soft-deletes the order — available until the customer digitally approves the slab layout. */
  async function handleDeleteOrder() {
    setBusy('delete')
    try {
      await deleteOrder(order.id, deleteReason)
      onBack()
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה במחיקת ההזמנה', false); setShowDeleteConfirm(false) }
    finally { setBusy('') }
  }

  async function assignInstaller() {
    if (editingPastStep) { flash('בשלב קודם ניתן לערוך נתונים בלבד', false); return }
    const missing: string[] = []
    if (!logForm.installerId) missing.push('מתקין')
    if (!logForm.date)        missing.push('תאריך התקנה')
    if (missing.length > 0) { flash(`יש לבחור ${missing.join(' ו')} לפני שיבוץ המתקין`, false); return }
    setBusy('logistics')
    try {
      await axios.post(`/api/v1/orders/${order.id}/logistics`, { installerUserId: logForm.installerId, deliveryScheduledDate: new Date(logForm.date).toISOString(), primary: true, installerNotes: logForm.notes || null })
      flash('המתקין שובץ — אירוע נוסף ללוח השנה')
      onUpdated()
    } catch (e: any) { flash(e?.response?.data?.detail || 'שגיאה', false) }
    finally { setBusy('') }
  }

  /* ── Render ──────────────────────────────────────────────────────── */
  return (
    <div className="p-4 space-y-4 max-w-2xl mx-auto" dir="rtl">

      {/* Header */}
      <div className="sticky top-[calc(3.75rem+env(safe-area-inset-top))] z-20 -mx-4 px-4 py-2 bg-slate-950/95 backdrop-blur-md border-b border-slate-800/60 flex items-center gap-3 flex-wrap md:static md:mx-0 md:px-0 md:py-0 md:bg-transparent md:border-0">
        <button onClick={handleBack} aria-label="חזרה לדף הקודם" className="text-slate-400 hover:text-slate-200 text-sm shrink-0 min-h-11 px-2 rounded-lg">→ חזרה</button>
        <div className="flex-1 min-w-0">
          <p className="text-slate-100 font-semibold truncate">{order.customerFullName}</p>
          <p className="text-slate-500 text-xs truncate">{order.effectiveAddress}, {order.effectiveCity}</p>
        </div>
        <span className={`text-xs px-2.5 py-1 rounded-full font-medium shrink-0 ${STATUS_COLOR[order.status] ?? 'bg-slate-700 text-slate-300'}`}>
          {ORDER_STATUS_HE[order.status]}
        </span>
      </div>

      {/* Progress bar */}
      <div className="flex items-center gap-0">
        {STATUS_STEPS.map((s, i) => {
          const done    = i < stepIndex
          const current = i === stepIndex
          return (
            <div key={s.status} className="flex items-center flex-1 min-w-0">
              <div className={`flex flex-col items-center gap-1 ${i === STATUS_STEPS.length - 1 ? 'flex-1' : ''}`}>
                <button type="button" onClick={() => setSelectedStepIndex(i)} disabled={i > stepIndex}
                  aria-label={`עריכת שלב ${i + 1}: ${s.label}`}
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0 disabled:cursor-not-allowed
                    ${done ? 'bg-emerald-600 text-white hover:bg-emerald-500' : current ? 'bg-emerald-500 text-white ring-2 ring-emerald-300' : 'bg-slate-700 text-slate-500'}`}>
                  {done ? '✓' : i + 1}
                </button>
                <span className={`text-center text-xs leading-tight hidden sm:block ${current ? 'text-emerald-400 font-medium' : done ? 'text-slate-400' : 'text-slate-600'}`}>
                  {s.label}
                </span>
              </div>
              {i < STATUS_STEPS.length - 1 && (
                <div className={`h-0.5 flex-1 mx-1 ${i < stepIndex ? 'bg-emerald-600' : 'bg-slate-700'}`} />
              )}
            </div>
          )
        })}
      </div>

      {/* Flash message */}
      {msg.text && (
        <p className={`text-sm rounded-lg px-3 py-2 ${msg.ok ? 'text-emerald-300 bg-emerald-900/30' : 'text-red-300 bg-red-900/30'}`}>
          {msg.text}
        </p>
      )}

      {editingPastStep && (
        <p className="text-xs text-amber-300 bg-amber-900/20 border border-amber-800/40 rounded-lg px-3 py-2">
          מצב עריכה של שלב {activeStepIndex + 1}. הנתונים הקיימים נשמרים, וטיוטות נשמרות אוטומטית.
        </p>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-800">
        {([['workflow','תהליך'],['specs', `מפרט${(specs.length+sinks.length) ? ` (${specs.length+sinks.length})` : ''}`],['photos', `תמונות${photos.length ? ` (${photos.length})` : ''}`]] as const).map(([id, label]) => (
          <button key={id} onClick={() => navigateTab(id)}
            className={`px-3 py-2 text-sm transition-colors ${tab === id ? 'text-emerald-400 border-b-2 border-emerald-400' : 'text-slate-500 hover:text-slate-300'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="bg-slate-900 border border-emerald-800/50 rounded-xl p-3 space-y-2">
        <div>
          <p className="text-slate-200 text-sm font-medium">קישור לפורטל הלקוח</p>
          <p className="text-slate-500 text-xs">הקישור זמין תמיד להעתקה ולשליחה ידנית, למשל בוואטסאפ. תוקף הקישור: 7 ימים.</p>
        </div>
        {portalLink ? (
          <>
            <p className="text-emerald-300 text-xs font-mono break-all bg-slate-950 rounded-lg px-3 py-2 select-all" dir="ltr">
              {portalLink}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button onClick={copyPortalLink}
                className="py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium transition-colors">
                {copied ? '✓ הועתק' : 'העתק קישור'}
              </button>
              <a href={`https://wa.me/?text=${encodeURIComponent(portalLink)}`} target="_blank" rel="noreferrer"
                className="py-2 rounded-lg bg-green-800 hover:bg-green-700 text-white text-xs font-medium text-center transition-colors">
                פתח WhatsApp לשליחה
              </a>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border-t border-slate-800 pt-2">
              <button onClick={() => sendPortalLink('EMAIL')} disabled={busy === 'send-email'}
                className="py-2 rounded-lg bg-blue-800 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                {busy === 'send-email' ? 'שולח...' : 'שלח ללקוח באימייל'}
              </button>
              <button onClick={() => sendPortalLink('WHATSAPP')} disabled={busy === 'send-whatsapp'}
                className="py-2 rounded-lg bg-green-800 hover:bg-green-700 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                {busy === 'send-whatsapp' ? 'שולח...' : 'שלח ללקוח ב-WhatsApp'}
              </button>
            </div>
          </>
        ) : portalLinkLoading ? (
          <p className="text-slate-400 text-xs">מכין קישור לשיתוף...</p>
        ) : portalLinkError ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-amber-300 text-xs">לא ניתן לטעון את הקישור כרגע.</p>
            <button onClick={() => void ensurePortalLink()} className="text-xs px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white">נסה שוב</button>
          </div>
        ) : null}
      </div>

      {/* ══ WORKFLOW TAB ═══════════════════════════════════════════════ */}
      {tab === 'workflow' && (
        <div className="space-y-4">

          {/* Summary row */}
          <div className="bg-slate-900 rounded-xl border border-slate-700 p-3 space-y-3">
            {/* Amount row */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="shrink-0">
                <p className="text-slate-500 text-xs">סכום כולל *</p>
                {order.totalGrossAmount == null ? (
                  <p className="text-amber-400 text-xs">טרם נקבע</p>
                ) : (
                  <p className="text-emerald-300 font-semibold text-sm">₪{Number(order.totalGrossAmount).toLocaleString('he-IL')}</p>
                )}
              </div>
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <input type="number" min="0.01" step="0.01" value={amountDraft} dir="ltr"
                  onChange={e => setAmountDraft(e.target.value)}
                  onBlur={saveAmount}
                  placeholder="הזן/עדכן סכום... *"
                  className="flex-1 min-w-0 bg-slate-800 border border-slate-700 rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                <button onClick={saveAmount} disabled={busy === 'amount'}
                  className="shrink-0 text-xs px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50">
                  {busy === 'amount' ? '...' : 'עדכן'}
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-slate-800 pt-3">
              <div>
                <p className="text-slate-300 text-xs font-medium">מקדמה מוסכמת</p>
                <p className="text-slate-500 text-xs">נשמרת אוטומטית · ברירת מחדל ₪5,000</p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-slate-400 text-sm">₪</span>
                <input type="number" min="0" step="0.01" dir="ltr" value={depositDraft}
                  onChange={e => setDepositDraft(e.target.value)}
                  onBlur={() => { if (!depositDraft.trim()) setDepositDraft('5000') }}
                  className="w-28 bg-slate-800 border border-slate-700 rounded-lg px-2 py-2 text-slate-100 text-sm text-left focus:outline-none focus:border-emerald-500" />
              </div>
            </div>
            {/* Meta badges */}
            <div className="flex flex-wrap gap-3 text-xs">
              <div><span className="text-slate-500">פתיחה: </span><span className="text-slate-300">{new Date(order.createdAt).toLocaleDateString('he-IL')}</span></div>
              {depositCleared && <div><span className="text-emerald-400">✓ מקדמה שולמה</span></div>}
              {layoutSigned && <div><span className="text-emerald-400">✓ תוכנית חתומה</span></div>}
            </div>
          </div>

          {/* Notes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-slate-400 text-xs font-medium">הערות כלליות</label>
              {notesStatus === 'saving' && <span className="text-slate-500 text-xs">שומר...</span>}
              {notesStatus === 'saved'  && <span className="text-emerald-500 text-xs">✓ נשמר</span>}
            </div>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              placeholder="הוסף הערות..."
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600 resize-none" />
          </div>

          {/* ── STEP 1: QUOTATION — initial proposal before measurement ─ */}
          {activeStepIndex === 0 && (
            <StepCard title="שלב 1 — הצעת מחיר ראשונית" color="blue">
              <p className="text-slate-400 text-xs mb-4">
                שלב זה מיועד להצעת מחיר ראשונית לפי מ"ר לפני המדידה. ההצעה אינה דורשת חתימה והיא יכולה להתעדכן לאחר המדידה.
              </p>

              <div className="bg-slate-800/70 border border-slate-700 rounded-xl p-3 mb-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">מחיר למ"ר</label>
                    <input type="number" min="0" step="0.01" dir="ltr" value={pricePerSqmDraft}
                      onChange={e => setPricePerSqmDraft(e.target.value)}
                      placeholder="₪ למ״ר"
                      className="w-full bg-slate-900 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-blue-500" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">שטח משוער</label>
                    <div className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-300 text-sm dir-ltr">
                      {totalSquareMeters.toLocaleString('he-IL')} מ״ר
                    </div>
                  </div>
                </div>
                {initialQuoteEstimate != null && (
                  <div className="flex items-center justify-between rounded-lg bg-blue-950/40 border border-blue-800/50 px-3 py-2">
                    <span className="text-blue-300 text-sm">סכום ראשוני משוער</span>
                    <span className="text-blue-200 font-bold">₪{initialQuoteEstimate.toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
                  </div>
                )}
                {initialQuoteEstimate != null && initialQuoteEstimate > 0 && (
                  <button type="button" onClick={() => { setAmountDraft(initialQuoteEstimate.toFixed(2)); saveAmount() }}
                    disabled={busy === 'amount'}
                    className="w-full py-2 rounded-lg bg-blue-800 hover:bg-blue-700 text-white text-xs font-medium disabled:opacity-50">
                    שמור כסכום ההצעה ההתחלתי
                  </button>
                )}
              </div>

              {/* Measurer selection — pick from the roster, or add a new one inline */}
              <div className="space-y-2 mb-3">
                <label className="text-slate-400 text-xs">מודד *</label>
                <div className="flex gap-2">
                  <select value={selectedMeasurerId} dir="rtl"
                    onChange={e => setSelectedMeasurerId(e.target.value)}
                    className="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500">
                    <option value="">בחר מודד מהרשימה...</option>
                    {measurers.map(m => (
                      <option key={m.id} value={m.id}>{m.lastName ? `${m.firstName} ${m.lastName}` : m.firstName} — {m.phoneNumber}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => setShowNewMeasurer(s => !s)}
                    className="shrink-0 text-xs px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 transition-colors">
                    {showNewMeasurer ? 'ביטול' : '+ הוסף מודד'}
                  </button>
                </div>
                {showNewMeasurer && (
                  <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-3 space-y-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input type="text" value={newMeasurerForm.firstName} required
                        onChange={e => setNewMeasurerForm(f => ({ ...f, firstName: e.target.value }))}
                        placeholder="שם פרטי *"
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                      <input type="text" value={newMeasurerForm.lastName}
                        onChange={e => setNewMeasurerForm(f => ({ ...f, lastName: e.target.value }))}
                        placeholder="שם משפחה"
                        className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                    </div>
                    <input type="tel" value={newMeasurerForm.phoneNumber} dir="ltr" required
                      onChange={e => setNewMeasurerForm(f => ({ ...f, phoneNumber: sanitizePhoneInput(e.target.value) }))}
                      placeholder="טלפון *" inputMode="numeric" maxLength={10} pattern={PHONE_PATTERN} title={PHONE_TITLE_HE}
                      className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                    <button onClick={addMeasurer} disabled={busy === 'measurer-add'}
                      className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                      {busy === 'measurer-add' ? 'מוסיף...' : 'הוסף ובחר מודד'}
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-1">
                <div className="space-y-1">
                  <label className="text-slate-400 text-xs">תאריך הגעת המודד *</label>
                  <input type="date" value={measureSchedule.date} dir="ltr"
                    onChange={e => setMeasureSchedule(f => ({ ...f, date: e.target.value }))}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500" />
                </div>
                <div className="space-y-1">
                  <label className="text-slate-400 text-xs">תווך הגעת המודד *</label>
                  <select value={measureSchedule.time} dir="ltr"
                    onChange={e => setMeasureSchedule(f => ({ ...f, time: e.target.value }))}
                    className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500">
                    <option value="">בחר תווך...</option>
                    {MEASURE_TIME_SLOTS.map(s => (
                      <option key={s.value} value={s.value}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="mb-3" />
              <button onClick={closeDealAndScheduleMeasurement} disabled={busy === 'advance'}
                className="w-full py-3 rounded-xl bg-blue-700 hover:bg-blue-600 text-white text-sm font-semibold disabled:opacity-40 transition-colors">
                {busy === 'advance' ? '...' : '✓ סגור עסקה — קבע תור למודד'}
              </button>

              {/* Optional: send a preview portal link before closing the deal */}
              <div className="mt-4 pt-4 border-t border-slate-700/60 space-y-2">
                <p className="text-slate-500 text-xs">לא חובה — שלחי ללקוח קישור לצפייה בפרטי ההזמנה לפני סגירה</p>
                <button onClick={sendPreviewLink} disabled={busy === 'send-preview'}
                  className="w-full py-2.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-slate-200 text-sm font-medium disabled:opacity-40 transition-colors">
                  {busy === 'send-preview' ? 'שולח...' : '🔗 שלח ללקוח קישור לצפייה'}
                </button>
                <p className="text-slate-600 text-xs text-center">📧 {order.customerEmail}</p>
              </div>
            </StepCard>
          )}

          {/* ── STEP 2: CLOSED_AWAITING_MEASUREMENT ───────────────── */}
          {activeStepIndex === 1 && (
            <StepCard title="שלב 2 — מדידה, תשלום מודד ואישור תוכנית" color="amber">

              {/* 2A: Upload measurements */}
              <div className="space-y-2 mb-4">
                <p className="text-slate-300 text-xs font-medium">א. העלאת מדידות (אופציונלי)</p>
                <textarea value={measureNote} onChange={e => setMeasureNote(e.target.value)} rows={2}
                  placeholder="הערות מדידה..."
                  className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 resize-none placeholder:text-slate-600" />
                <button onClick={() => measureRef.current?.click()} disabled={busy === 'measure'}
                  className="w-full py-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-sm disabled:opacity-50 transition-colors">
                  {busy === 'measure' ? '⏳ מעלה...' : '📐 העלה קובץ מדידות'}
                </button>
                <input ref={measureRef} type="file" accept=".pdf,.dwg,.png,.jpg,.jpeg,.heic" className="hidden"
                  onChange={e => e.target.files?.[0] && uploadMeasurement(e.target.files[0])} />
                {localMeasureUrl && (
                  <div className="flex items-center justify-between bg-emerald-900/30 border border-emerald-700/50 rounded-lg px-3 py-2">
                    <span className="text-emerald-300 text-xs font-medium">✓ מדידות הועלו</span>
                    <a href={localMeasureUrl} target="_blank" rel="noreferrer"
                      className="text-emerald-400 text-xs hover:underline">צפה ↗</a>
                  </div>
                )}
              </div>

              {/* Payment received at measurement — all optional */}
              <div className="space-y-2 mb-4">
                <p className="text-slate-300 text-xs font-medium">ב. תשלום שהתקבל במדידה (אופציונלי)</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">סה"כ שהביא</label>
                    <input type="number" min="0" step="0.01" dir="ltr"
                      value={measPmtTotal}
                      onChange={e => onMeasTotalChange(e.target.value)}
                      onBlur={() => saveMeasurementPayment('measurementPaymentTotal', measPmtTotal)}
                      placeholder="₪"
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">אלייך</label>
                    <input type="number" min="0" step="0.01" dir="ltr"
                      value={measPmtConsultant}
                      onChange={e => onMeasConsultantChange(e.target.value)}
                      onBlur={() => saveMeasurementPayment('measurementPaymentToConsultant', measPmtConsultant)}
                      placeholder="₪"
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">למודד</label>
                    <input type="number" min="0" step="0.01" dir="ltr"
                      value={measPmtMeasurer}
                      onChange={e => onMeasMeasurerChange(e.target.value)}
                      onBlur={() => saveMeasurementPayment('measurementPaymentToMeasurer', measPmtMeasurer)}
                      placeholder="₪"
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-2 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                  </div>
                </div>
              </div>

              <hr className="border-slate-700 mb-4" />

              {/* 2C + 2D: Checkboxes — both required to advance */}
              <p className="text-slate-300 text-xs font-medium mb-3">ג. אישורים לפני המשך</p>

              {/* Checkbox 1: Measurer paid */}
              {depositCleared ? (
                <div className="flex items-center gap-2 mb-3 bg-emerald-900/20 border border-emerald-800/40 rounded-lg px-3 py-2">
                  <span className="text-emerald-400 text-sm">✓</span>
                  <span className="text-emerald-300 text-sm">
                    מקדמה אושרה — ₪{totalPaidSoFar > 0
                      ? totalPaidSoFar.toLocaleString('he-IL')
                      : effectiveMeasurerFee.toLocaleString('he-IL')}
                  </span>
                </div>
              ) : (
                <div className="mb-3 space-y-2">
                  {/* Remind to enter total if missing — informational only, does not block the button */}
                  {order.totalGrossAmount == null && (
                    <div className="bg-amber-900/20 border border-amber-700/40 rounded-lg px-3 py-2">
                      <p className="text-amber-300 text-xs">מומלץ להזין סכום כולל להזמנה (ראו בראש העמוד) לפני אישור התשלום</p>
                    </div>
                  )}
                  {/* Remaining balance summary */}
                  {amountRemaining != null && (
                    <div className="bg-slate-800/60 rounded-lg px-4 py-2.5 space-y-1 border border-slate-700">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">סה"כ להזמנה</span>
                        <span className="text-slate-200">₪{Number(order.totalGrossAmount).toLocaleString('he-IL')}</span>
                      </div>
                      {totalPaidSoFar > 0 && (
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400">שולם עד כה</span>
                          <span className="text-emerald-300">₪{totalPaidSoFar.toLocaleString('he-IL')}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between border-t border-slate-700 pt-1">
                        <span className="text-slate-300 text-sm font-medium">נשאר לתשלום</span>
                        <span className="text-amber-300 font-bold text-sm">₪{amountRemaining.toLocaleString('he-IL')}</span>
                      </div>
                    </div>
                  )}
                  {/* Effective measurer fee */}
                  <div className="bg-slate-800 rounded-lg px-4 py-2 flex items-center justify-between">
                    <span className="text-slate-400 text-sm">
                      תשלום למודד{' '}
                      {measPmtMeasurer
                        ? <span className="text-slate-500 text-xs">(ידני)</span>
                        : depositIsCustom
                        ? <span className="text-slate-500 text-xs">(מקדמה מוסכמת)</span>
                        : <span className="text-slate-500 text-xs">(ברירת מחדל)</span>}
                    </span>
                    <span className="text-amber-300 font-bold">₪{effectiveMeasurerFee.toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}</span>
                  </div>
                  <label className="flex items-start gap-3 cursor-pointer bg-slate-800/50 rounded-xl p-3 border border-slate-700 hover:border-amber-600 transition-colors">
                    <input type="checkbox" checked={measurerPaid} onChange={e => setMeasurerPaid(e.target.checked)}
                      className="mt-0.5 h-5 w-5 rounded border-slate-500 bg-slate-700 cursor-pointer accent-amber-500" />
                    <div>
                      <p className="text-slate-200 text-sm font-medium">שילמתי למודד</p>
                      <p className="text-slate-500 text-xs">אני מאשרת שהתשלום בוצע בפועל</p>
                    </div>
                  </label>
                  <button onClick={recordMeasurerPayment} disabled={busy === 'measurer' || !measurerPaid}
                    className="w-full py-2.5 rounded-xl bg-amber-700 hover:bg-amber-600 text-white text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors">
                    {busy === 'measurer' ? '...' : `אשר תשלום למודד — ₪${effectiveMeasurerFee.toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`}
                  </button>
                </div>
              )}

              {/* Checkbox 2: Layout plan arrived */}
              <label className={`flex items-start gap-3 cursor-pointer rounded-xl p-3 border transition-colors mb-4
                ${layoutArrived ? 'bg-emerald-900/20 border-emerald-700/50' : 'bg-slate-800/50 border-slate-700 hover:border-emerald-600'}`}>
                <input type="checkbox" checked={layoutArrived} onChange={e => setLayoutArrived(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-slate-500 bg-slate-700 cursor-pointer accent-emerald-500" />
                <div>
                  <p className={`text-sm font-medium ${layoutArrived ? 'text-emerald-300' : 'text-slate-200'}`}>
                    {layoutArrived ? '✓ ' : ''}התוכנית הגיעה אלי
                  </p>
                  <p className="text-slate-500 text-xs">קיבלתי את תוכנית הפריסה מהמודד/מהמפעל</p>
                </div>
              </label>

              {/* Checklist items are reminders only; they must never trap the workflow. */}
              {(!depositCleared || !layoutArrived) && (
                <p className="text-slate-500 text-xs text-center mb-2">
                  אפשר להמשיך גם בלי לסמן את האישורים — אפשר להשלים אותם בהמשך.
                </p>
              )}
              <button onClick={() => advanceTo('REVIEWING_LAYOUT')} disabled={busy === 'advance'}
                className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50 transition-colors">
                {busy === 'advance' ? '...' : '✓ המשך לשלב בדיקת תוכנית ←'}
              </button>
            </StepCard>
          )}

          {/* ── STEP 3: REVIEWING_LAYOUT — send quote + wait for sig ── */}
          {activeStepIndex === 2 && (
            <StepCard title="שלב 3 — הצעת מחיר מפורטת ואישור לקוח" color="purple">
              <p className="text-slate-400 text-xs mb-4">
                שלחי ללקוח את הצעת המחיר המפורטת עם התוכנית לאישור. ההזמנה תרד לייצור רק לאחר חתימה דיגיטלית.
              </p>

              {/* Document links */}
              <div className="space-y-2 mb-4">
                {order.measurementsDocumentUrl && (
                  <div className="bg-slate-800 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-slate-300 text-sm">📐 קובץ מדידות</span>
                    <a href={order.measurementsDocumentUrl} target="_blank" rel="noreferrer"
                      className="text-blue-400 text-xs hover:underline">צפה ↗</a>
                  </div>
                )}
                {order.layoutDocumentUrl && (
                  <div className="bg-slate-800 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-slate-300 text-sm">📄 תוכנית הפריסה</span>
                    <a href={order.layoutDocumentUrl} target="_blank" rel="noreferrer"
                      className="text-emerald-400 text-xs hover:underline">צפה ↗</a>
                  </div>
                )}
              </div>

              {/* Upload layout if not yet uploaded */}
              {!order.layoutDocumentUrl && (
                <div className="mb-4">
                  <p className="text-slate-400 text-xs mb-2">יש להעלות תוכנית פריסה לפני שליחה ללקוח:</p>
                  <button onClick={() => layoutRef.current?.click()} disabled={ busy === 'layout'}
                    className="w-full py-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-sm disabled:opacity-50 transition-colors">
                    {busy === 'layout' ? 'מעלה...' : '📄 העלה תוכנית פריסה (PDF)'}
                  </button>
                  <input ref={layoutRef} type="file" accept=".pdf" className="hidden"
                    onChange={e => e.target.files?.[0] && uploadLayout(e.target.files[0])} />
                </div>
              )}

              {/* Completeness gate — the customer may only be asked to approve once the proposal is whole */}
              {!quoteComplete && (
                <div className="mb-3 bg-amber-900/20 border border-amber-700/40 rounded-lg px-3 py-2 space-y-1">
                  <p className="text-amber-300 text-sm font-medium">יש להשלים את ההצעה לפני שליחה ללקוח לאישור:</p>
                  {specs.length === 0 && (
                    <p className="text-amber-400 text-xs">
                      ⬆ חסר מפרט שיש/אבן (להבדיל מכיור!) — יש להוסיף פריט עם "סוג / קוד שיש" ו"שטח (מ"ר)" בתת-הלשונית "שיש ואבן" שבתוך לשונית "מפרט"
                      {specForm.marbleModelCode.trim() && parseFloat(specForm.squareMeters) > 0 &&
                        ' — מילאת את השדות, הפריט יישמר אוטומטית בעוד רגע'}
                    </p>
                  )}
                  {order.totalGrossAmount == null && (
                    <p className="text-amber-400 text-xs">
                      ⬆ יש לקבוע סכום כולל ברור להזמנה (ראו בראש העמוד)
                      {amountDraft && ' — הסכום שהוזן יישמר אוטומטית כשתעברי לשדה אחר'}
                    </p>
                  )}
                </div>
              )}

              {/* Preview toggle — let the Consultant review exactly what the customer will see before sending */}
              <button onClick={() => setShowPreview(s => !s)}
                className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm mb-3 transition-colors">
                {showPreview ? '▲ הסתר תצוגה מקדימה' : '👁 תצוגה מקדימה של ההצעה — בדקי לפני שליחה'}
              </button>

              {showPreview && (
                <div className="mb-4 bg-slate-950 border border-slate-700 rounded-xl p-4 space-y-4">
                  <p className="text-slate-400 text-xs font-medium border-b border-slate-700 pb-2">
                    כך הלקוח יראה את ההצעה — בדקי שהכל נכון ומלא לפני השליחה
                  </p>

                  {/* Address */}
                  <div>
                    <p className="text-slate-500 text-xs mb-1">כתובת האתר</p>
                    <p className="text-slate-200 text-sm">
                      {order.effectiveAddress}, {order.effectiveCity}
                      {order.effectiveFloor != null && ` · קומה ${order.effectiveFloor}`}
                      {order.effectiveApt && ` · דירה ${order.effectiveApt}`}
                    </p>
                  </div>

                  {/* Marble/stone specs */}
                  <div>
                    <p className="text-slate-500 text-xs mb-1">מפרט שיש ואבן</p>
                    {specs.length === 0 ? (
                      <p className="text-amber-400 text-xs">⬆ לא הוזן מפרט שיש/אבן</p>
                    ) : (
                      <div className="space-y-1.5">
                        {specs.map(s => (
                          <div key={s.id} className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm">
                            <p className="text-slate-100">{s.marbleType}{s.marbleCompany ? ` · ${s.marbleCompany}` : ''} <span className="text-slate-400">· {s.marbleModelCode} · {s.finishType}</span></p>
                            <p className="text-slate-400 text-xs">
                              {Number(s.squareMeters)} מ"ר
                              {s.counterEdgeDetailing && ` · קאנט: ${s.counterEdgeDetailing}`}
                              {s.waterEdgeRequired && ' · קאנט מים'}
                              {Number(s.cooktopBaseFee) > 0 && ` · עלות כיריים: ₪${Number(s.cooktopBaseFee).toLocaleString('he-IL')}`}
                            </p>
                            {s.notes && <p className="text-slate-500 text-xs">הערה: {s.notes}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Sinks */}
                  {sinks.length > 0 && (
                    <div>
                      <p className="text-slate-500 text-xs mb-1">כיורים</p>
                      <div className="space-y-1.5">
                        {sinks.map(s => (
                          <div key={s.id} className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-sm">
                            <p className="text-slate-100">
                              {s.brand} <span className="text-slate-400">· {s.modelName}</span>
                              <span className="text-slate-400"> · {s.sinkType === 'DOUBLE' ? 'כפול' : 'יחיד'}</span>
                            </p>
                            <p className="text-slate-400 text-xs">
                              {s.color}{s.cabinetOpeningCm ? ` · פתח ארון עד ${s.cabinetOpeningCm} ס"מ` : ''} · כמות: {s.quantity}
                            </p>
                            {s.notes && <p className="text-slate-500 text-xs">הערה: {s.notes}</p>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Total + payment breakdown */}
                  <div>
                    <p className="text-slate-500 text-xs mb-1">סכום ותשלומים</p>
                    {order.totalGrossAmount == null ? (
                      <p className="text-amber-400 text-xs">⬆ סכום כולל לא נקבע</p>
                    ) : (
                      <div className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2.5 text-sm space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-300">סכום כולל</span>
                          <span className="text-emerald-300 font-semibold">₪{Number(order.totalGrossAmount).toLocaleString('he-IL')}</span>
                        </div>
                        <div className="flex items-start justify-between gap-3 text-xs">
                          <div className="space-y-0.5">
                            <p className="text-slate-400">מקדמה מוסכמת</p>
                            <p className="text-slate-600 text-xs leading-tight">ניתן לשנות לסכום שסוכם עם הלקוח</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-slate-400">₪</span>
                            <input
                              type="number" min="0" step="0.01" dir="ltr"
                              value={depositDraft || String(defaultDepositAmount)}
                              onChange={e => setDepositDraft(e.target.value)}
                              className="w-24 bg-slate-800 border border-slate-700 rounded px-2 py-1 text-slate-100 text-xs text-left focus:outline-none focus:border-emerald-500"
                            />
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-xs border-t border-slate-800 pt-1.5">
                          <span className="text-slate-400">יתרה לתשלום</span>
                          <span className="text-slate-300">
                            ₪{(agreedBalance ?? 0).toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Crane disclaimer */}
                  {order.craneRequired && (
                    <div className="bg-amber-950/30 border border-amber-800/50 rounded-lg px-3 py-2">
                      <p className="text-amber-300 text-xs">{CRANE_DISCLAIMER_HE}</p>
                    </div>
                  )}

                  {/* Layout document */}
                  {order.layoutDocumentUrl ? (
                    <p className="text-slate-400 text-xs">✓ תוכנית פריסה מצורפת</p>
                  ) : (
                    <p className="text-amber-400 text-xs">⬆ לא הועלתה תוכנית פריסה</p>
                  )}
                </div>
              )}

              {/* Estimated quote notice */}
              <div className="bg-amber-950/30 border border-amber-800/50 rounded-lg px-3 py-2">
                <p className="text-amber-300 text-xs leading-relaxed">{ESTIMATED_QUOTE_NOTICE_HE}</p>
              </div>

              <button onClick={sendToCustomer} disabled={busy === 'send' || !quoteComplete}
                className="w-full py-3 rounded-xl bg-purple-700 hover:bg-purple-600 text-white text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors mb-1">
                {busy === 'send' ? 'שולח...' : '📤 שלח הצעה מפורטת לאימייל של הלקוח'}
              </button>
              <p className="text-slate-500 text-xs text-center mb-3">📧 {order.customerEmail}</p>

              <hr className="border-slate-700 mb-4" />

              {/* Signature status */}
              <div className="flex items-center justify-between mb-4 bg-slate-800 rounded-lg px-4 py-3">
                <p className="text-slate-300 text-sm font-medium">חתימה דיגיטלית של הלקוח</p>
                {layoutSigned
                  ? <span className="text-emerald-400 text-sm font-bold">✓ חתום — מאושר לייצור</span>
                  : <span className="text-amber-400 text-sm">ממתין לחתימה...</span>
                }
              </div>

              {layoutSigned ? (
                <button onClick={() => advanceTo('PRODUCTION')} disabled={busy === 'advance'}
                  className="w-full py-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50 transition-colors">
                  {busy === 'advance' ? '...' : '🏭 הורד לייצור'}
                </button>
              ) : (
                <div className="w-full py-3 rounded-xl bg-slate-800 text-slate-500 text-sm text-center border border-dashed border-slate-700">
                  ממתין לחתימה דיגיטלית של הלקוח על ההצעה
                </div>
              )}
            </StepCard>
          )}

          {/* ── STEP 4: PRODUCTION ───────────────────────────────── */}
          {activeStepIndex === 3 && (
            <StepCard title="שלב 4 — בייצור במפעל" color="purple">
              <p className="text-slate-400 text-xs mb-3">הוטמן עובד על התוכנית. תוכלי לעקוב אחר ה-SLA בלוח הוטמן.</p>
              {order.factorySlaDeadline && (
                <p className="text-slate-300 text-sm mb-3">יעד ייצור: {new Date(order.factorySlaDeadline).toLocaleDateString('he-IL', { day:'2-digit', month:'2-digit', year:'numeric' })}</p>
              )}
              <button onClick={() => advanceTo('AWAITING_INSTALLATION')} disabled={busy === 'advance'}
                className="w-full py-2.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-sm font-medium disabled:opacity-50 transition-colors">
                {busy === 'advance' ? '...' : 'ייצור הסתיים — ממתין להתקנה ←'}
              </button>
            </StepCard>
          )}

          {/* ── STEP 5: AWAITING_INSTALLATION ────────────────────── */}
          {activeStepIndex === 4 && (
            <StepCard title={order.status === 'PENDING_REPAIR' ? 'תיקון — שיבוץ מחדש' : 'שלב 5 — שיבוץ מתקין'} color="cyan">
              <div className="space-y-3">
                <div className="space-y-2">
                  <label className="text-slate-400 text-xs">מתקין *</label>
                  <div className="flex gap-2">
                    <select value={logForm.installerId} onChange={e => setLogForm(f => ({ ...f, installerId: e.target.value }))}
                      className="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500">
                      <option value="">בחר מתקין...</option>
                      {installers.map(i => <option key={i.id} value={i.id}>{i.fullName} — {i.phoneNumber}</option>)}
                    </select>
                    <button type="button" onClick={() => setShowNewInstaller(s => !s)}
                      className="shrink-0 text-xs px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 transition-colors">
                      {showNewInstaller ? 'ביטול' : '+ הוסף מתקין'}
                    </button>
                  </div>
                  {installers.length === 0 && <p className="text-slate-600 text-xs">אין מתקינים רשומים עדיין</p>}
                  {showNewInstaller && (
                    <div className="bg-slate-800/60 border border-slate-700 rounded-lg p-3 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input type="text" value={newInstallerForm.firstName} required
                          onChange={e => setNewInstallerForm(f => ({ ...f, firstName: e.target.value }))}
                          placeholder="שם פרטי *"
                          className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                        <input type="text" value={newInstallerForm.lastName}
                          onChange={e => setNewInstallerForm(f => ({ ...f, lastName: e.target.value }))}
                          placeholder="שם משפחה"
                          className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                      </div>
                      <input type="tel" value={newInstallerForm.phoneNumber} dir="ltr" required
                        onChange={e => setNewInstallerForm(f => ({ ...f, phoneNumber: sanitizePhoneInput(e.target.value) }))}
                        placeholder="טלפון *" inputMode="numeric" maxLength={10} pattern={PHONE_PATTERN} title={PHONE_TITLE_HE}
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600" />
                      <button onClick={addInstaller} disabled={busy === 'installer-add'}
                        className="w-full py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                        {busy === 'installer-add' ? 'מוסיף...' : 'הוסף ובחר מתקין'}
                      </button>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">תאריך התקנה *</label>
                    <input type="datetime-local" value={logForm.date} dir="ltr"
                      onChange={e => setLogForm(f => ({ ...f, date: e.target.value }))}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">הערות למתקין</label>
                    <input value={logForm.notes} onChange={e => setLogForm(f => ({ ...f, notes: e.target.value }))}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500" />
                  </div>
                </div>
                <button onClick={assignInstaller} disabled={busy === 'logistics'}
                  className="w-full py-2.5 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white text-sm font-medium disabled:opacity-50 transition-colors">
                  {busy === 'logistics' ? '...' : '📅 שבץ מתקין ותאריך'}
                </button>

                <hr className="border-slate-700" />

                {/* Final payment + advance — single action */}
                <div className="space-y-2">
                  <p className="text-slate-300 text-sm font-medium">ב. קבלת תשלום יתרה</p>
                  {order.totalGrossAmount != null ? (
                    <div className="bg-slate-800/60 border border-slate-700 rounded-xl px-4 py-3 space-y-3">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-400">סה"כ להזמנה</span>
                          <span className="text-slate-200">₪{Number(order.totalGrossAmount).toLocaleString('he-IL')}</span>
                        </div>
                        {totalPaidSoFar > 0 && (
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-400">שולם עד כה (מקדמה)</span>
                            <span className="text-emerald-300">₪{totalPaidSoFar.toLocaleString('he-IL')}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between border-t border-slate-700 pt-1">
                          <span className="text-slate-300 text-sm font-medium">יתרה לגבייה</span>
                          <span className="text-amber-300 font-bold text-sm">₪{(amountRemaining ?? 0).toLocaleString('he-IL')}</span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-slate-400 text-xs">סכום שהתקבל</label>
                        <div className="flex items-center gap-1">
                          <span className="text-slate-400 text-sm">₪</span>
                          <input
                            type="number" min="0" step="0.01" dir="ltr"
                            placeholder={String(Math.round((amountRemaining ?? 0) * 100) / 100)}
                            value={finalPmtAmount}
                            onChange={e => setFinalPmtAmount(e.target.value)}
                            className="flex-1 bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600"
                          />
                        </div>
                      </div>
                      {finalPmtAmount && parseFloat(finalPmtAmount) < (amountRemaining ?? 0) - 0.01 && (
                        <div className="space-y-1">
                          <label className="text-slate-400 text-xs">סיבה לתשלום חלקי</label>
                          <input
                            value={finalPmtNote}
                            onChange={e => setFinalPmtNote(e.target.value)}
                            placeholder="למשל: שאר ישולם בשבוע הבא..."
                            className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-amber-500 placeholder:text-slate-600"
                          />
                        </div>
                      )}
                      <button onClick={confirmFinalPaymentAndAdvance} disabled={busy === 'final-pmt'}
                        className="w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold disabled:opacity-40 transition-colors">
                        {busy === 'final-pmt' ? '...' : `✓ קיבלתי ₪${(finalPmtAmount ? parseFloat(finalPmtAmount) : (amountRemaining ?? 0)).toLocaleString('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} — העבר לאישור לקוח`}
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => advanceTo('AWAITING_CUSTOMER_APPROVAL')} disabled={busy === 'advance'}
                      className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold disabled:opacity-50 transition-colors">
                      {busy === 'advance' ? '...' : '✓ העבר לאישור לקוח'}
                    </button>
                  )}
                </div>
              </div>
            </StepCard>
          )}

          {activeStepIndex === 5 && (
            <StepCard title="שלב 5 — אישור לקוח" color="purple">
              <div className="space-y-4">
                <p className="text-slate-400 text-xs">
                  ההתקנה הושלמה והתשלום התקבל. שלח ללקוח קישור לאישור דיגיטלי, או המתקין יגיש את המכשיר לחתימה.
                </p>

                {/* Send portal link */}
                <div className="space-y-2">
                  <button onClick={sendToCustomer} disabled={busy === 'send'}
                    className="w-full py-2.5 rounded-xl bg-purple-700 hover:bg-purple-600 text-white text-sm font-medium disabled:opacity-50 transition-colors mb-1">
                    {busy === 'send' ? 'שולח...' : '📤 שלח קישור לאישור ההתקנה לאימייל'}
                  </button>
                  <p className="text-slate-500 text-xs text-center">📧 {order.customerEmail}</p>
                </div>

                <hr className="border-slate-700" />

                {/* Final-signature status — required before COMPLETED */}
                {finalSigned ? (
                  <div className="flex items-center gap-2 rounded-lg bg-emerald-900/30 border border-emerald-700/50 px-3 py-2.5">
                    <span className="text-emerald-400 text-sm">✓</span>
                    <p className="text-emerald-300 text-sm">הלקוח חתם על אישור קבלת העבודה</p>
                  </div>
                ) : (
                  <div className="rounded-lg bg-amber-900/20 border border-amber-700/40 px-3 py-2.5 space-y-1">
                    <p className="text-amber-300 text-sm font-medium">ממתין לחתימת הלקוח</p>
                    <p className="text-amber-200/70 text-xs">
                      הלקוח יקבל קישור לאישור דיגיטלי, או המתקין יכול לגבות חתימה ישירות בדשבורד המתקין. הדף יתעדכן אוטומטית.
                    </p>
                  </div>
                )}

                <button onClick={() => advanceTo('COMPLETED')} disabled={busy === 'advance' || !finalSigned}
                  className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-sm disabled:opacity-50 transition-colors">
                  {busy === 'advance' ? '...' : '✓ סמן כהושלם'}
                </button>
              </div>
            </StepCard>
          )}

          {activeStepIndex === 6 && (
            <div className="text-center py-6">
              <p className="text-4xl mb-2">🎉</p>
              <p className="text-emerald-400 font-semibold">ההזמנה הושלמה</p>
              {order.status === 'COMPLETED' && (
                <button onClick={() => advanceTo('ARCHIVED')} disabled={busy === 'advance'}
                  className="mt-3 text-xs px-4 py-2 rounded-lg border border-slate-700 text-slate-400 hover:text-slate-200 disabled:opacity-50">
                  ארכב הזמנה
                </button>
              )}
            </div>
          )}

          {/* Cancel order — available until the customer digitally approves the slab layout */}
          {!layoutSigned && (
            <div className="pt-2 text-center">
              <button onClick={() => setShowDeleteConfirm(true)}
                className="text-red-400 hover:text-red-300 text-xs underline-offset-2 hover:underline transition-colors">
                הלקוח התחרט — מחק הזמנה
              </button>
            </div>
          )}
        </div>
      )}

      {/* ══ SPECS TAB ══════════════════════════════════════════════════ */}
      {tab === 'specs' && (
        <div className="space-y-4">

          {/* Notes row */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-slate-400 text-xs font-medium">הערות הזמנה</label>
              {notesStatus === 'saving' && <span className="text-slate-500 text-xs">שומר...</span>}
              {notesStatus === 'saved'  && <span className="text-emerald-500 text-xs">✓ נשמר</span>}
            </div>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2}
              placeholder="הוסף הערות לגבי ההזמנה..."
              className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 placeholder:text-slate-600 resize-none" />
          </div>

          {/* Sub-tabs: Marble / Sinks */}
          <div className="flex gap-1 border-b border-slate-800">
            <button
              onMouseDown={e => handleSpecsTabSwitch(e, 'marble')}
              className={`px-3 py-2 text-sm transition-colors ${specsTab==='marble' ? 'text-emerald-400 border-b-2 border-emerald-400' : 'text-slate-500 hover:text-slate-300'}`}>
              שיש ואבן {specs.length > 0 && `(${specs.length})`}
            </button>
            <button
              onMouseDown={e => handleSpecsTabSwitch(e, 'sinks')}
              className={`px-3 py-2 text-sm transition-colors ${specsTab==='sinks' ? 'text-emerald-400 border-b-2 border-emerald-400' : 'text-slate-500 hover:text-slate-300'}`}>
              כיורים {sinks.length > 0 && `(${sinks.length})`}
            </button>
          </div>

          {/* ── Marble specs ── */}
          {specsTab === 'marble' && (
            <div className="space-y-3">
              {specs.map(s => editingSpecId === s.id ? (
                <div key={s.id} className="bg-slate-900 border border-emerald-700 rounded-xl p-4 space-y-3">
                  <p className="text-slate-300 text-sm font-medium">עריכת שיש / אבן</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">סוג שיש *</label>
                      <select value={editSpecForm.marbleType} onChange={e => {
                        const t = e.target.value
                        setEditSpecForm(f => ({ ...f, marbleType: t, ...(t !== 'קוורץ' ? { waterEdgeRequired: false, cooktopBaseFee: '0' } : {}) }))
                      }} className={selCls}>
                        <option value="קוורץ">קוורץ</option>
                        <option value="פורצלן">פורצלן</option>
                        <option value="גרניט טבעי">גרניט טבעי</option>
                      </select>
                    </div>
                    <SF label="חברה" value={editSpecForm.marbleCompany} onChange={v => setEditSpecForm(f => ({ ...f, marbleCompany: v }))} />
                    <SF label="קוד / דגם שיש *" value={editSpecForm.marbleModelCode} onChange={v => setEditSpecForm(f => ({ ...f, marbleModelCode: v }))} />
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">גימור</label>
                      <select value={editSpecForm.finishType} onChange={e => setEditSpecForm(f => ({ ...f, finishType: e.target.value }))}
                        className={selCls}>
                        {FINISH_TYPES.map(f => <option key={f}>{f}</option>)}
                      </select>
                    </div>
                    <SF label='שטח (מ"ר) *' value={editSpecForm.squareMeters} type="number" onChange={v => setEditSpecForm(f => ({ ...f, squareMeters: v }))} dir="ltr" />
                    <SF label="קנט (עיבוי קנט)" value={editSpecForm.counterEdgeDetailing} onChange={v => setEditSpecForm(f => ({ ...f, counterEdgeDetailing: v }))} />
                    {editSpecForm.marbleType === 'קוורץ' && (
                      <SF label="עלות כיריים (₪)" value={editSpecForm.cooktopBaseFee} type="number" onChange={v => setEditSpecForm(f => ({ ...f, cooktopBaseFee: v }))} dir="ltr" />
                    )}
                    {editSpecForm.marbleType === 'קוורץ' && (
                      <label className="flex items-center gap-2 cursor-pointer pt-5">
                        <input type="checkbox" checked={editSpecForm.waterEdgeRequired} onChange={e => setEditSpecForm(f => ({ ...f, waterEdgeRequired: e.target.checked }))}
                          className="h-4 w-4 rounded border-slate-500 bg-slate-800 text-emerald-500" />
                        <span className="text-slate-300 text-sm">קאנט מים</span>
                      </label>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">הערה</label>
                    <textarea value={editSpecForm.notes} onChange={e => setEditSpecForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 resize-none" />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => saveEditSpec(s.id)} disabled={busy === 'spec-edit'}
                      className="flex-1 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                      {busy === 'spec-edit' ? 'שומר...' : 'שמור שינויים'}
                    </button>
                    <button onClick={() => setEditingSpecId(null)} disabled={busy === 'spec-edit'}
                      className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium transition-colors">ביטול</button>
                  </div>
                </div>
              ) : (
                <div key={s.id} className="bg-slate-900 border border-slate-700 rounded-xl p-4 flex items-start justify-between">
                  <div className="space-y-1">
                    <p className="text-slate-100 font-medium">{s.marbleType}{s.marbleCompany ? ` · ${s.marbleCompany}` : ''} <span className="text-slate-400 font-normal text-sm">· {s.marbleModelCode} · {s.finishType}</span></p>
                    <p className="text-emerald-300 text-sm">{s.squareMeters} מ"ר</p>
                    {s.counterEdgeDetailing && <p className="text-slate-400 text-xs">קאנט: {s.counterEdgeDetailing}</p>}
                    {(s.waterEdgeRequired || s.cooktopBaseFee > 0) && (
                      <div className="flex gap-3 text-xs mt-1">
                        {s.waterEdgeRequired && <span className="text-amber-400">קאנט מים ✓</span>}
                        {s.cooktopBaseFee > 0 && <span className="text-slate-500">כיריים: ₪{s.cooktopBaseFee}</span>}
                      </div>
                    )}
                    {s.notes && <p className="text-slate-400 text-xs">הערה: {s.notes}</p>}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => startEditSpec(s)}
                      className="text-slate-300 hover:text-white text-xs px-3 py-2 rounded border border-slate-600">ערוך</button>
                    <button onClick={async () => { await axios.delete(`/api/v1/orders/${order.id}/materials/${s.id}`); setSpecs(p => p.filter(x => x.id !== s.id)) }}
                      className="text-red-400 hover:text-red-300 text-xs px-3 py-2 rounded border border-red-900/50">מחק</button>
                  </div>
                </div>
              ))}

              {showSpecForm ? (
                <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 space-y-3" onBlur={tryAddSpecOnBlur}>
                  <p className="text-slate-300 text-sm font-medium">הוספת שיש / אבן</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">סוג שיש *</label>
                      <select value={specForm.marbleType} onChange={e => {
                        const t = e.target.value
                        setSpecForm(f => ({ ...f, marbleType: t, ...(t !== 'קוורץ' ? { waterEdgeRequired: false, cooktopBaseFee: '0' } : {}) }))
                      }} className={selCls}>
                        <option value="קוורץ">קוורץ</option>
                        <option value="פורצלן">פורצלן</option>
                        <option value="גרניט טבעי">גרניט טבעי</option>
                      </select>
                    </div>
                    <SF label="חברה" value={specForm.marbleCompany} onChange={v => setSpecForm(f => ({ ...f, marbleCompany: v }))} />
                    <SF label="קוד / דגם שיש *" value={specForm.marbleModelCode} onChange={v => setSpecForm(f => ({ ...f, marbleModelCode: v }))} />
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">גימור</label>
                      <select value={specForm.finishType} onChange={e => setSpecForm(f => ({ ...f, finishType: e.target.value }))}
                        className={selCls}>
                        {FINISH_TYPES.map(f => <option key={f}>{f}</option>)}
                      </select>
                    </div>
                    <SF label='שטח (מ"ר) *' value={specForm.squareMeters} type="number" onChange={v => setSpecForm(f => ({ ...f, squareMeters: v }))} dir="ltr" />
                    <SF label="קנט (עיבוי קנט)" value={specForm.counterEdgeDetailing} onChange={v => setSpecForm(f => ({ ...f, counterEdgeDetailing: v }))} />
                    {specForm.marbleType === 'קוורץ' && (
                      <SF label="עלות כיריים (₪)" value={specForm.cooktopBaseFee} type="number" onChange={v => setSpecForm(f => ({ ...f, cooktopBaseFee: v }))} dir="ltr" />
                    )}
                    {specForm.marbleType === 'קוורץ' && (
                      <label className="flex items-center gap-2 cursor-pointer pt-5">
                        <input type="checkbox" checked={specForm.waterEdgeRequired} onChange={e => setSpecForm(f => ({ ...f, waterEdgeRequired: e.target.checked }))}
                          className="h-4 w-4 rounded border-slate-600 bg-slate-800 text-emerald-500" />
                        <span className="text-slate-300 text-sm">קאנט מים</span>
                      </label>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">הערה</label>
                    <textarea value={specForm.notes} onChange={e => setSpecForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 resize-none" />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={addSpec} disabled={busy === 'spec'}
                      className="flex-1 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                      {busy === 'spec' ? 'שומר...' : 'הוסף'}
                    </button>
                    <button onClick={() => { setSpecForm({ marbleType: 'קוורץ', marbleCompany: '', marbleModelCode: '', finishType: 'מבריק', squareMeters: '', counterEdgeDetailing: '', waterEdgeRequired: false, cooktopBaseFee: '200', notes: '' }); setShowSpecForm(false) }}
                      disabled={busy === 'spec'}
                      className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium transition-colors">ביטול</button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setShowSpecForm(true)}
                  className="w-full py-2.5 rounded-xl border border-dashed border-slate-700 hover:border-emerald-600 text-slate-500 hover:text-emerald-400 text-sm transition-colors">
                  + הוסף שיש / אבן
                </button>
              )}
            </div>
          )}

          {/* ── Sink specs ── */}
          {specsTab === 'sinks' && (
            <div className="space-y-3">
              {sinks.map(s => editingSinkId === s.id ? (
                <div key={s.id} className="bg-slate-900 border border-emerald-700 rounded-xl p-4 space-y-3">
                  <p className="text-slate-300 text-sm font-medium">עריכת כיור</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Brand */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">מותג *</label>
                      <select value={editSinkBrandSel} onChange={e => {
                        const v = e.target.value; setEditSinkBrandSel(v); setEditSinkModelSel(''); setEditSinkColorSel('')
                        setEditSinkForm(f => ({ ...f, brand: v !== 'אחר' ? v : '', modelName: '', color: '' }))
                      }} className={selCls}>
                        <option value="">— בחר מותג —</option>
                        <option value="אקוואטופ">אקוואטופ</option>
                        <option value="BLANCO">BLANCO</option>
                        <option value="אחר">אחר</option>
                      </select>
                      {editSinkBrandSel === 'אחר' && (
                        <input value={editSinkForm.brand} onChange={e => setEditSinkForm(f => ({ ...f, brand: e.target.value }))}
                          placeholder="הקלד מותג" className={selCls} />
                      )}
                    </div>
                    {/* Model */}
                    {editSinkBrandSel && (
                      <div className="space-y-1">
                        <label className="text-slate-400 text-xs">דגם *</label>
                        {editSinkBrandSel !== 'אחר' ? (
                          <>
                            <select value={editSinkModelSel} onChange={e => {
                              const v = e.target.value; setEditSinkModelSel(v)
                              setEditSinkForm(f => ({ ...f, modelName: v !== 'אחר' ? v : '' }))
                            }} className={selCls}>
                              <option value="">— בחר דגם —</option>
                              {SINK_BRANDS[editSinkBrandSel]?.models.map(m => <option key={m} value={m}>{m}</option>)}
                              <option value="אחר">אחר</option>
                            </select>
                            {editSinkModelSel === 'אחר' && (
                              <input value={editSinkForm.modelName} onChange={e => setEditSinkForm(f => ({ ...f, modelName: e.target.value }))}
                                placeholder="הקלד דגם" className={selCls} />
                            )}
                          </>
                        ) : (
                          <input value={editSinkForm.modelName} onChange={e => setEditSinkForm(f => ({ ...f, modelName: e.target.value }))}
                            placeholder="הקלד דגם" className={selCls} />
                        )}
                      </div>
                    )}
                    {/* Color */}
                    {editSinkBrandSel && (
                      <div className="space-y-1">
                        <label className="text-slate-400 text-xs">צבע</label>
                        {editSinkBrandSel !== 'אחר' ? (
                          <>
                            <select value={editSinkColorSel} onChange={e => {
                              const v = e.target.value; setEditSinkColorSel(v)
                              setEditSinkForm(f => ({ ...f, color: v !== 'אחר' ? v : '' }))
                            }} className={selCls}>
                              <option value="">— בחר צבע —</option>
                              {SINK_BRANDS[editSinkBrandSel]?.colors.map(c => <option key={c} value={c}>{c}</option>)}
                              <option value="אחר">אחר</option>
                            </select>
                            {editSinkColorSel === 'אחר' && (
                              <input value={editSinkForm.color} onChange={e => setEditSinkForm(f => ({ ...f, color: e.target.value }))}
                                placeholder="הקלד צבע" className={selCls} />
                            )}
                          </>
                        ) : (
                          <input value={editSinkForm.color} onChange={e => setEditSinkForm(f => ({ ...f, color: e.target.value }))}
                            placeholder="הקלד צבע" className={selCls} />
                        )}
                      </div>
                    )}
                    {/* Quantity */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">כמות כיורים</label>
                      <select value={editSinkForm.quantity} onChange={e => setEditSinkForm(f => ({ ...f, quantity: e.target.value }))} className={selCls}>
                        {Array.from({ length: 5 }, (_, i) => String(i + 1)).map(value => <option key={value} value={value}>{value}</option>)}
                        {Number(editSinkForm.quantity) > 5 && <option value={editSinkForm.quantity}>{editSinkForm.quantity} (כמות קיימת)</option>}
                      </select>
                    </div>
                    {/* Type */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">סוג</label>
                      <select value={editSinkForm.sinkType} onChange={e => setEditSinkForm(f => ({ ...f, sinkType: e.target.value }))} className={selCls}>
                        <option value="SINGLE">יחיד</option>
                        <option value="DOUBLE">כפול</option>
                      </select>
                    </div>
                    {/* Cabinet opening */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">פתח ארון</label>
                      <select value={editSinkForm.cabinetOpeningCm} onChange={e => setEditSinkForm(f => ({ ...f, cabinetOpeningCm: e.target.value }))} className={selCls}>
                        <option value="">— בחר —</option>
                        {CABINET_OPENINGS.map(v => <option key={v} value={String(v)}>עד {v} ס"מ</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">הערה</label>
                    <textarea value={editSinkForm.notes} onChange={e => setEditSinkForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 resize-none" />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => saveEditSink(s.id)} disabled={busy === 'sink-edit'}
                      className="flex-1 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                      {busy === 'sink-edit' ? 'שומר...' : 'שמור שינויים'}
                    </button>
                    <button onClick={() => setEditingSinkId(null)} disabled={busy === 'sink-edit'}
                      className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium transition-colors">ביטול</button>
                  </div>
                </div>
              ) : (
                <div key={s.id} className="bg-slate-900 border border-slate-700 rounded-xl p-4 flex items-start justify-between">
                  <div className="space-y-1">
                    <p className="text-slate-100 font-medium">
                      {s.brand} <span className="text-slate-400">· {s.modelName}</span>
                      <span className="text-slate-400"> · {s.sinkType === 'DOUBLE' ? 'כפול' : 'יחיד'}</span>
                    </p>
                    <p className="text-slate-400 text-sm">
                      {s.color}{s.cabinetOpeningCm ? ` · פתח ארון עד ${s.cabinetOpeningCm} ס"מ` : ''} · כמות: {s.quantity}
                    </p>
                    {s.notes && <p className="text-slate-400 text-xs">הערה: {s.notes}</p>}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => startEditSink(s)}
                      className="text-slate-300 hover:text-white text-xs px-3 py-2 rounded border border-slate-600">ערוך</button>
                    <button onClick={async () => { await axios.delete(`/api/v1/orders/${order.id}/sinks/${s.id}`); setSinks(p => p.filter(x => x.id !== s.id)) }}
                      className="text-red-400 hover:text-red-300 text-xs px-3 py-2 rounded border border-red-900/50">מחק</button>
                  </div>
                </div>
              ))}

              {showSinkForm ? (
                <div className="bg-slate-900 border border-slate-700 rounded-xl p-4 space-y-3" onBlur={tryAddSinkOnBlur}>
                  <p className="text-slate-300 text-sm font-medium">הוספת כיור</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Brand */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">מותג *</label>
                      <select value={sinkBrandSel} onChange={e => {
                        const v = e.target.value; setSinkBrandSel(v); setSinkModelSel(''); setSinkColorSel('')
                        setSinkForm(f => ({ ...f, brand: v !== 'אחר' ? v : '', modelName: '', color: '' }))
                      }} className={selCls}>
                        <option value="">— בחר מותג —</option>
                        <option value="אקוואטופ">אקוואטופ</option>
                        <option value="BLANCO">BLANCO</option>
                        <option value="אחר">אחר</option>
                      </select>
                      {sinkBrandSel === 'אחר' && (
                        <input value={sinkForm.brand} onChange={e => setSinkForm(f => ({ ...f, brand: e.target.value }))}
                          placeholder="הקלד מותג" className={selCls} />
                      )}
                    </div>
                    {/* Model */}
                    {sinkBrandSel && (
                      <div className="space-y-1">
                        <label className="text-slate-400 text-xs">דגם *</label>
                        {sinkBrandSel !== 'אחר' ? (
                          <>
                            <select value={sinkModelSel} onChange={e => {
                              const v = e.target.value; setSinkModelSel(v)
                              setSinkForm(f => ({ ...f, modelName: v !== 'אחר' ? v : '' }))
                            }} className={selCls}>
                              <option value="">— בחר דגם —</option>
                              {SINK_BRANDS[sinkBrandSel]?.models.map(m => <option key={m} value={m}>{m}</option>)}
                              <option value="אחר">אחר</option>
                            </select>
                            {sinkModelSel === 'אחר' && (
                              <input value={sinkForm.modelName} onChange={e => setSinkForm(f => ({ ...f, modelName: e.target.value }))}
                                placeholder="הקלד דגם" className={selCls} />
                            )}
                          </>
                        ) : (
                          <input value={sinkForm.modelName} onChange={e => setSinkForm(f => ({ ...f, modelName: e.target.value }))}
                            placeholder="הקלד דגם" className={selCls} />
                        )}
                      </div>
                    )}
                    {/* Color */}
                    {sinkBrandSel && (
                      <div className="space-y-1">
                        <label className="text-slate-400 text-xs">צבע</label>
                        {sinkBrandSel !== 'אחר' ? (
                          <>
                            <select value={sinkColorSel} onChange={e => {
                              const v = e.target.value; setSinkColorSel(v)
                              setSinkForm(f => ({ ...f, color: v !== 'אחר' ? v : '' }))
                            }} className={selCls}>
                              <option value="">— בחר צבע —</option>
                              {SINK_BRANDS[sinkBrandSel]?.colors.map(c => <option key={c} value={c}>{c}</option>)}
                              <option value="אחר">אחר</option>
                            </select>
                            {sinkColorSel === 'אחר' && (
                              <input value={sinkForm.color} onChange={e => setSinkForm(f => ({ ...f, color: e.target.value }))}
                                placeholder="הקלד צבע" className={selCls} />
                            )}
                          </>
                        ) : (
                          <input value={sinkForm.color} onChange={e => setSinkForm(f => ({ ...f, color: e.target.value }))}
                            placeholder="הקלד צבע" className={selCls} />
                        )}
                      </div>
                    )}
                    {/* Quantity */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">כמות כיורים</label>
                      <select value={sinkForm.quantity} onChange={e => setSinkForm(f => ({ ...f, quantity: e.target.value }))} className={selCls}>
                        {Array.from({ length: 5 }, (_, i) => String(i + 1)).map(value => <option key={value} value={value}>{value}</option>)}
                      </select>
                    </div>
                    {/* Type */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">סוג</label>
                      <select value={sinkForm.sinkType} onChange={e => setSinkForm(f => ({ ...f, sinkType: e.target.value }))} className={selCls}>
                        <option value="SINGLE">יחיד</option>
                        <option value="DOUBLE">כפול</option>
                      </select>
                    </div>
                    {/* Cabinet opening */}
                    <div className="space-y-1">
                      <label className="text-slate-400 text-xs">פתח ארון</label>
                      <select value={sinkForm.cabinetOpeningCm} onChange={e => setSinkForm(f => ({ ...f, cabinetOpeningCm: e.target.value }))} className={selCls}>
                        <option value="">— בחר —</option>
                        {CABINET_OPENINGS.map(v => <option key={v} value={String(v)}>עד {v} ס"מ</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-slate-400 text-xs">הערה</label>
                    <textarea value={sinkForm.notes} onChange={e => setSinkForm(f => ({ ...f, notes: e.target.value }))} rows={2}
                      className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500 resize-none" />
                  </div>
                  <div className="flex gap-2">
                    <button onClick={addSink} disabled={busy === 'sink'}
                      className="flex-1 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium disabled:opacity-50 transition-colors">
                      {busy === 'sink' ? 'שומר...' : 'הוסף'}
                    </button>
                    <button onClick={() => { setSinkForm({ brand:'', modelName:'', widthMm:'', heightMm:'', depthMm:'', color:'', mountingStyle:'UNDERMOUNT', quantity:'2', sinkType:'SINGLE', cabinetOpeningCm:'', notes:'' }); setSinkBrandSel(''); setSinkModelSel(''); setSinkColorSel(''); setShowSinkForm(false) }}
                      disabled={busy === 'sink'}
                      className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium transition-colors">ביטול</button>
                  </div>
                </div>
              ) : (
                <button onClick={() => setShowSinkForm(true)}
                  className="w-full py-2.5 rounded-xl border border-dashed border-slate-700 hover:border-emerald-600 text-slate-500 hover:text-emerald-400 text-sm transition-colors">
                  + הוסף כיור
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Delete confirmation modal ── */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4" dir="rtl">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm p-5 space-y-4">
            <h3 className="text-slate-100 font-semibold text-base">מחיקת הזמנה</h3>
            <p className="text-slate-400 text-sm">
              האם את בטוחה שברצונך למחוק את ההזמנה של <span className="text-slate-200 font-medium">{order.customerFullName}</span>?
              ניתן יהיה לשחזר אותה מהפח (סל המחזור).
            </p>
            <div className="space-y-1">
              <label className="text-slate-400 text-xs">סיבת המחיקה (אופציונלי)</label>
              <textarea value={deleteReason} onChange={e => setDeleteReason(e.target.value)} rows={2}
                placeholder="למשל: הלקוח התחרט..."
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-red-500 placeholder:text-slate-600 resize-none" />
            </div>
            <div className="flex gap-2">
              <button onClick={() => { setShowDeleteConfirm(false); setDeleteReason('') }} disabled={busy === 'delete'}
                className="flex-1 py-2.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-sm disabled:opacity-50 transition-colors">
                ביטול
              </button>
              <button onClick={handleDeleteOrder} disabled={busy === 'delete'}
                className="flex-1 py-2.5 rounded-lg bg-red-700 hover:bg-red-600 text-white text-sm font-semibold disabled:opacity-50 transition-colors">
                {busy === 'delete' ? '...' : 'מחק הזמנה'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══ PHOTOS TAB ═════════════════════════════════════════════════ */}
      {tab === 'photos' && (
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <p className="text-slate-400 text-sm">{photos.length} תמונות</p>
            <button onClick={() => photoRef.current?.click()} disabled={busy === 'photo'}
              className="text-sm px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 disabled:opacity-50">
              {busy === 'photo' ? 'מעלה...' : '+ הוסף תמונה'}
            </button>
            <input ref={photoRef} type="file" accept="image/*" className="hidden"
              onChange={e => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) uploadPhoto(file)
              }} />
          </div>
          {photos.length === 0 ? (
            <div className="rounded-xl border-2 border-dashed border-slate-700 p-10 text-center cursor-pointer hover:border-slate-500 transition-colors"
                 onClick={() => photoRef.current?.click()}>
              <p className="text-4xl mb-2">📷</p>
              <p className="text-slate-500 text-sm">לחץ להוספת תמונה</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {photos.map(p => (
                <div key={p.id} className="relative group rounded-lg overflow-hidden bg-slate-800 aspect-square">
                  <img src={p.fileUrl} alt="" className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors" />
                  <button onClick={async () => { await axios.delete(`/api/v1/orders/${order.id}/photos/${p.id}`); setPhotos(ph => ph.filter(x => x.id !== p.id)) }}
                    className="absolute top-1.5 start-1.5 w-8 h-8 rounded-full bg-red-700 text-white text-xs opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">✕</button>
                </div>
              ))}
              <div onClick={() => photoRef.current?.click()}
                className="aspect-square rounded-lg border-2 border-dashed border-slate-700 hover:border-slate-500 cursor-pointer flex items-center justify-center text-slate-600 hover:text-slate-400 text-2xl transition-colors">+</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/* ── Helper components ─────────────────────────────────────────────── */
function StepCard({ title, children, color }: { title: string; children: React.ReactNode; color: 'blue' | 'amber' | 'purple' | 'cyan' }) {
  const border = { blue: 'border-blue-800/50', amber: 'border-amber-800/50', purple: 'border-purple-800/50', cyan: 'border-cyan-800/50' }[color]
  const header = { blue: 'text-blue-300', amber: 'text-amber-300', purple: 'text-purple-300', cyan: 'text-cyan-300' }[color]
  const bg     = { blue: 'bg-blue-950/20', amber: 'bg-amber-950/20', purple: 'bg-purple-950/20', cyan: 'bg-cyan-950/20' }[color]
  return (
    <div className={`rounded-xl border ${border} ${bg} p-4 space-y-2`}>
      <p className={`text-sm font-semibold ${header}`}>{title}</p>
      {children}
    </div>
  )
}

function SF({ label, value, onChange, type = 'text', dir }: { label: string; value: string; onChange: (v: string) => void; type?: string; dir?: string }) {
  return (
    <div className="space-y-1">
      <label className="text-slate-400 text-xs">{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} dir={dir}
        className="w-full bg-slate-800 border border-slate-600 rounded-lg px-3 py-2 text-slate-100 text-sm focus:outline-none focus:border-emerald-500" />
    </div>
  )
}
