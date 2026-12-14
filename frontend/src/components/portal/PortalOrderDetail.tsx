import { useState } from 'react'
import { type PortalOrderResponse } from '../../api/portal'
import { ORDER_STATUS_HE } from '../../api/orders'
import PreMeasurementDisclaimer from './PreMeasurementDisclaimer'
import LayoutApprovalSignature from './LayoutApprovalSignature'
import FinalInstallationSignature from './FinalInstallationSignature'
import { CUSTOMER_TERMS_HE } from '../../lib/constants'
import { formatNis } from '../../lib/formatters'

type ActiveScreen = 'detail' | 'disclaimer' | 'layout' | 'installation'

interface Props {
  order: PortalOrderResponse
  onActionComplete: () => void
}

export default function PortalOrderDetail({ order, onActionComplete }: Props) {
  const [screen, setScreen] = useState<ActiveScreen>('detail')

  if (screen === 'disclaimer') {
    const tier1 = order.paymentMilestones.find(m => m.tier === 1)
    return (
      <PreMeasurementDisclaimer
        orderId={order.id}
        depositAmount={tier1 ? Number(tier1.amount) : undefined}
        onComplete={() => { setScreen('detail'); onActionComplete() }}
      />
    )
  }

  if (screen === 'layout') {
    return (
      <LayoutApprovalSignature
        orderId={order.id}
        layoutDocumentUrl={order.layoutDocumentUrl ?? undefined}
        materialSpecs={order.materialSpecs}
        sinkSpecs={order.sinkSpecs}
        onComplete={() => { setScreen('detail'); onActionComplete() }}
      />
    )
  }

  if (screen === 'installation') {
    return (
      <FinalInstallationSignature
        orderId={order.id}
        materialSpecs={order.materialSpecs}
        sinkSpecs={order.sinkSpecs}
        onComplete={() => { setScreen('detail'); onActionComplete() }}
      />
    )
  }

  // Main detail view
  return (
    <div className="space-y-6">
      {/* Status */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-slate-400 text-xs">סטטוס</span>
          <span className="text-slate-100 font-medium text-sm">
            {ORDER_STATUS_HE[order.status]}
          </span>
        </div>
        <div className="flex items-start justify-between gap-2">
          <span className="text-slate-400 text-xs shrink-0">כתובת</span>
          <span className="text-slate-200 text-sm">
            {order.effectiveAddress}, {order.effectiveCity}
            {order.effectiveFloor != null && ` · קומה ${order.effectiveFloor}`}
            {order.effectiveApt && ` · דירה ${order.effectiveApt}`}
          </span>
        </div>
        {(order.measurementDisclaimerSigned || order.layoutApprovalSigned || order.finalInstallationSigned) && (
          <div className="border-t border-slate-800 pt-3 space-y-1">
            <p className="text-slate-400 text-xs">אישורים שכבר נחתמו</p>
            {order.measurementDisclaimerSigned && <p className="text-emerald-300 text-xs">✓ אישור לפני מדידה</p>}
            {order.layoutApprovalSigned && <p className="text-emerald-300 text-xs">✓ אישור תוכנית הפריסה</p>}
            {order.finalInstallationSigned && <p className="text-emerald-300 text-xs">✓ אישור קבלת העבודה</p>}
          </div>
        )}
      </div>

      {/* Payment milestones */}
      {order.paymentMilestones.length > 0 && (
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
          <p className="text-slate-400 text-xs font-medium">תשלומים</p>
          {order.paymentMilestones.map(m => (
            <div key={m.tier} className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`shrink-0 w-2.5 h-2.5 rounded-full ${m.cleared ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                <span className="text-slate-300 text-sm">{m.labelHe}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className={`text-sm font-medium ${m.cleared ? 'text-emerald-300' : 'text-slate-400'}`}>
                  ₪{m.amount.toLocaleString('he-IL', { minimumFractionDigits: 2 })}
                </span>
                <span className={`text-xs ${m.cleared ? 'text-emerald-500' : 'text-slate-600'}`}>
                  {m.cleared ? '✓ שולם' : 'טרם שולם'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Order specifications */}
      {(order.materialSpecs.length > 0 || order.sinkSpecs.length > 0) && (
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
          <p className="text-slate-400 text-xs font-medium">פרטי ההזמנה שלך</p>

          {order.materialSpecs.map((s, i) => (
            <div key={`mat-${i}`} className="space-y-1 pb-2 border-b border-slate-800 last:border-0 last:pb-0">
              <p className="text-slate-100 text-sm font-medium">
                {s.marbleType}{s.marbleCompany ? ` · ${s.marbleCompany}` : ''}
                <span className="text-slate-400 font-normal"> · {s.marbleModelCode} · {s.finishType}</span>
              </p>
              <p className="text-emerald-300 text-sm">{s.squareMeters} מ"ר</p>
              {s.counterEdgeDetailing && <p className="text-slate-400 text-xs">קנט: {s.counterEdgeDetailing}</p>}
              {s.waterEdgeRequired && <span className="text-amber-400">קנט מים ✓</span>}
              {Number(s.cooktopBaseFee) > 0 && <span className="text-slate-500">כיריים: ₪{s.cooktopBaseFee}</span>}
              {s.notes && <p className="text-slate-400 text-xs">הערה: {s.notes}</p>}
            </div>
          ))}

          {order.sinkSpecs.map((s, i) => (
            <div key={`sink-${i}`} className="space-y-1 pb-2 border-b border-slate-800 last:border-0 last:pb-0">
              <p className="text-slate-100 text-sm font-medium">
                {s.brand} <span className="text-slate-400 font-normal">· {s.modelName} · {s.sinkType === 'DOUBLE' ? 'כפול' : 'יחיד'}</span>
              </p>
              <p className="text-slate-400 text-xs">
                {s.color}{s.cabinetOpeningCm ? ` · פתח ארון עד ${s.cabinetOpeningCm} ס"מ` : ''} · כמות: {s.quantity}
              </p>
              {s.notes && <p className="text-slate-400 text-xs">הערה: {s.notes}</p>}
            </div>
          ))}
        </div>
      )}

      {(order.layoutDocumentUrl || order.measurementsDocumentUrl) && (
        <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
          <p className="text-slate-400 text-xs font-medium">מסמכי ההזמנה</p>
          {order.layoutDocumentUrl && (
            <a href={order.layoutDocumentUrl} target="_blank" rel="noreferrer"
              className="block rounded-lg bg-slate-800 px-3 py-2 text-sm text-emerald-300 hover:bg-slate-700">
              📄 צפייה בתוכנית הפריסה
            </a>
          )}
          {order.measurementsDocumentUrl && (
            <a href={order.measurementsDocumentUrl} target="_blank" rel="noreferrer"
              className="block rounded-lg bg-slate-800 px-3 py-2 text-sm text-blue-300 hover:bg-slate-700">
              📐 צפייה בקובץ המדידות
            </a>
          )}
        </div>
      )}

      {/* Customer and project details */}
      <div className="rounded-xl border border-slate-700 bg-slate-900 p-4 space-y-3">
        <p className="text-slate-400 text-xs font-medium">פרטי הלקוח וההזמנה</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div><span className="text-slate-500">לקוח:</span> <span className="text-slate-100">{order.customerFullName}</span></div>
          <div><span className="text-slate-500">טלפון:</span> <span className="text-slate-100" dir="ltr">{order.customerPhone}</span></div>
          <div><span className="text-slate-500">דוא״ל:</span> <span className="text-slate-100">{order.customerEmail}</span></div>
          {order.architectName && (
            <div><span className="text-slate-500">אדריכל:</span> <span className="text-slate-100">{order.architectName}</span></div>
          )}
          {order.architectPhone && (
            <div><span className="text-slate-500">טלפון אדריכל:</span> <span className="text-slate-100" dir="ltr">{order.architectPhone}</span></div>
          )}
          {order.totalGrossAmount != null && (
            <div><span className="text-slate-500">עלות ההתקנה והחומרים:</span> <span className="text-emerald-300 font-semibold">{formatNis(order.totalGrossAmount)}</span></div>
          )}
          {order.craneRequired && <div className="text-amber-300">נדרש מנוף בהתקנה</div>}
          {(order.elevatorWidthMeters != null || order.elevatorHeightMeters != null) && (
            <div><span className="text-slate-500">מידות מעלית:</span> <span className="text-slate-100">
              {order.elevatorWidthMeters != null ? `${order.elevatorWidthMeters} מ׳ רוחב` : ''}
              {order.elevatorWidthMeters != null && order.elevatorHeightMeters != null ? ' · ' : ''}
              {order.elevatorHeightMeters != null ? `${order.elevatorHeightMeters} מ׳ גובה` : ''}
            </span></div>
          )}
          {order.notes && <div className="sm:col-span-2"><span className="text-slate-500">הערות:</span> <span className="text-slate-200">{order.notes}</span></div>}
        </div>
      </div>

      {/* Mandatory commercial terms */}
      <div className="rounded-xl border border-amber-700/60 bg-amber-950/30 p-4 space-y-2">
        <p className="text-amber-300 text-sm font-semibold">תנאים חשובים לפני אישור ההזמנה</p>
        <ul className="list-disc ps-5 space-y-1 text-amber-100/90 text-sm leading-relaxed">
          {CUSTOMER_TERMS_HE.map(term => <li key={term}>{term}</li>)}
        </ul>
      </div>

      {/* Actions */}
      <div className="space-y-3">
        {/* Pre-measurement disclaimer */}
        {order.status === 'CLOSED_AWAITING_MEASUREMENT' && (
          <div className={`rounded-xl border p-4 space-y-3 ${
            order.measurementDisclaimerSigned
              ? 'border-emerald-800 bg-emerald-950/20'
              : 'border-amber-700 bg-amber-950/20'
          }`}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-200">אישור לפני מדידה</p>
              {order.measurementDisclaimerSigned
                ? <span className="text-emerald-400 text-xs">✓ נחתם</span>
                : <span className="text-amber-400 text-xs">נדרשת חתימה</span>
              }
            </div>
            {!order.measurementDisclaimerSigned && (
              <button
                onClick={() => setScreen('disclaimer')}
                className="w-full py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500
                           text-white text-sm font-medium transition-colors"
              >
                חתום על אישור המדידה
              </button>
            )}
          </div>
        )}

        {/* Final installation approval */}
        {order.status === 'AWAITING_CUSTOMER_APPROVAL' && (
          <div className={`rounded-xl border p-4 space-y-3 ${
            order.finalInstallationSigned
              ? 'border-emerald-800 bg-emerald-950/20'
              : 'border-amber-700 bg-amber-950/20'
          }`}>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-slate-200">אישור קבלת העבודה</p>
                {!order.finalInstallationSigned && (
                  <p className="text-slate-400 text-xs mt-0.5">
                    ההתקנה הושלמה — נדרש אישורך שהכל תקין
                  </p>
                )}
              </div>
              {order.finalInstallationSigned
                ? <span className="text-emerald-400 text-xs shrink-0">✓ נחתם — תודה!</span>
                : <span className="text-amber-400 text-xs shrink-0">ממתין לאישורך</span>
              }
            </div>
            {!order.finalInstallationSigned && (
              <button
                onClick={() => setScreen('installation')}
                className="w-full py-2.5 rounded-lg bg-amber-600 hover:bg-amber-500
                           text-white text-sm font-medium transition-colors"
              >
                עבור לאישור וחתימה
              </button>
            )}
          </div>
        )}

        {/* Layout approval */}
        {order.status === 'REVIEWING_LAYOUT' && (
          <div className={`rounded-xl border p-4 space-y-3 ${
            order.layoutApprovalSigned
              ? 'border-emerald-800 bg-emerald-950/20'
              : 'border-red-800 bg-red-950/20'
          }`}>
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-slate-200">אישור תוכנית פריסה</p>
              {order.layoutApprovalSigned
                ? <span className="text-emerald-400 text-xs">✓ נחתם — הייצור יחל בקרוב</span>
                : <span className="text-red-400 text-xs">נדרשת חתימה לפני ייצור</span>
              }
            </div>
            {!order.layoutApprovalSigned && (
              <button
                onClick={() => setScreen('layout')}
                className="w-full py-2.5 rounded-lg bg-red-700 hover:bg-red-600
                           text-white text-sm font-medium transition-colors"
              >
                {order.layoutDocumentUrl ? 'צפה בתוכנית וחתום לאישור' : 'צפה במפרט וחתום לאישור'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
