import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Ellipsis, Pencil, Play, Timer, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabaseClient'
import { formatMoney, formatHours } from '../lib/format'
import { formatPhone, whatsappUrl } from '../lib/phone'
import { customerBalances, daysSince } from '../lib/money'
import { useWorkLabel } from '../lib/useWorkLabel'
import CustomerForm from '../components/CustomerForm'
import { BackButton, DateTile, ErrorCard, SecondaryButton, Sheet, Spinner } from '../components/ui'
import { useTrans } from '../context/LangContext'

// Owner's Customer page (design canvas board CustomerRefined): who they are,
// what they owe, every job, Start work pinned at the bottom. Edit and delete
// live behind the "more" button.
export default function CustomerPage({ owner, customerId, onBack, onStartJob, onDeleted }) {
  const { t, lang } = useTrans()
  const [customer, setCustomer] = useState(null)
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [sheet, setSheet] = useState(null) // 'menu' | 'delete'
  const [deleting, setDeleting] = useState(false)
  const { workLabel } = useWorkLabel(owner.id)

  async function fetchAll() {
    setLoading(true)
    setError('')
    const [cRes, rRes] = await Promise.all([
      supabase.from('customers').select('*').eq('id', customerId).maybeSingle(),
      supabase.from('work_records').select('*').eq('customer_id', customerId).order('created_at', { ascending: false }),
    ])
    setLoading(false)
    if (cRes.error) { setError(cRes.error.message); return }
    if (rRes.error) { setError(rRes.error.message); return }
    if (!cRes.data) { setError(t('errCustomerGone')); return }
    setCustomer(cRes.data)
    setRecords(rRes.data)
  }

  useEffect(() => { fetchAll() }, [customerId]) // eslint-disable-line react-hooks/exhaustive-deps

  const balance = useMemo(
    () => (customer ? customerBalances([customer], records)[customer.id] : null) ?? { billed: 0, due: 0, since: null },
    [customer, records],
  )

  async function togglePaid() {
    const next = !customer.is_paid
    setError('')
    setCustomer((c) => ({ ...c, is_paid: next }))
    const { error } = await supabase.from('customers').update({ is_paid: next }).eq('id', customer.id)
    if (error) {
      setCustomer((c) => ({ ...c, is_paid: !next }))
      setError(error.message)
    }
  }

  async function retryWhatsapp(record) {
    setRecords((prev) => prev.map((r) => (r.id === record.id ? { ...r, whatsapp_status: 'sending' } : r)))
    let status = 'failed'
    try {
      // The function looks up the bill (customer, hours, amount) from the record.
      const { data } = await supabase.functions.invoke('send-whatsapp', { body: { record_id: record.id, lang } })
      status = data?.whatsapp_status ?? 'failed'
    } catch { /* stays failed — Retry is still shown */ }
    setRecords((prev) => prev.map((r) => (r.id === record.id ? { ...r, whatsapp_status: status } : r)))
  }

  if (loading && !customer) {
    return <div className="mx-auto max-w-lg px-5 pt-4"><BackButton onClick={onBack} /><Spinner label={t('loading')} /></div>
  }
  if (!customer) {
    return <div className="mx-auto flex max-w-lg flex-col gap-4 px-5 pt-4"><BackButton onClick={onBack} /><ErrorCard message={error} onRetry={fetchAll} /></div>
  }

  const reminder = t('reminderMessage', { name: customer.name, amount: formatMoney(balance.due), owner: owner.name })
  const waited = daysSince(balance.since)
  const owes = balance.due > 0
  const deleteWhy = records.length === 0
    ? t('deleteCustomerWhyNone')
    : records.length === 1 ? t('deleteCustomerWhyOne') : t('deleteCustomerWhy', { n: records.length })

  async function handleDelete() {
    setError('')
    setDeleting(true)
    const { error } = await supabase.from('customers').delete().eq('id', customer.id)
    setDeleting(false)
    if (error) { setError(error.message); return }
    onDeleted?.(customer)
  }

  return (
    <div className="flex min-h-svh flex-col">
      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
        {/* Back + more (edit, delete) */}
        <div className="flex items-center justify-between px-4 pt-3.5">
          <RoundButton onClick={onBack} label={t('back')}>
            <ArrowLeft size={24} strokeWidth={2.2} aria-hidden="true" />
          </RoundButton>
          <RoundButton onClick={() => setSheet('menu')} label={t('more')}>
            <Ellipsis size={24} strokeWidth={2.4} aria-hidden="true" />
          </RoundButton>
        </div>

        <div className="flex flex-1 flex-col px-4 pb-4">
          {/* Who */}
          <div className="flex items-center gap-3.5 px-1 pt-[18px]">
            <span className="flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full bg-mint-100 text-2xl font-bold text-primary">
              {(customer.name.trim()[0] ?? '?').toUpperCase()}
            </span>
            <div className="min-w-0">
              <h1 className="text-[26px] font-bold leading-8 tracking-[-0.3px] break-words">{customer.name}</h1>
              <p className="text-base font-medium text-muted">{formatPhone(customer.phone)}</p>
            </div>
          </div>

          {error && <div className="pt-4"><ErrorCard message={error} onRetry={fetchAll} /></div>}

          {balance.billed === 0 ? (
            /* No work yet */
            <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 py-10 text-center">
              <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-surface text-primary">
                <Timer size={34} strokeWidth={2} aria-hidden="true" />
              </span>
              <p className="text-[19px] font-semibold">{t('noWorkTitle')}</p>
              <p className="max-w-[260px] text-base font-medium leading-[23px] text-muted">{t('noWorkLine', { name: customer.name })}</p>
            </div>
          ) : (
            <>
              {/* Owes you / all paid */}
              <div className="mt-[22px] flex flex-col gap-3.5 rounded-[24px] bg-surface p-[18px]">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[15px] font-semibold text-muted">{owes ? t('owesYou') : t('allPaidUp')}</p>
                    <p className={`text-[34px] font-bold leading-10 tracking-[-0.5px] ${owes ? 'text-due' : 'text-primary'}`}>
                      {formatMoney(owes ? balance.due : balance.billed)}
                    </p>
                  </div>
                  <span className={`flex h-[30px] shrink-0 items-center rounded-full px-3 text-sm font-semibold ${owes ? 'bg-due-bg text-due' : 'bg-mint-100 text-primary'}`}>
                    {owes ? t('daysCount', { n: waited }) : `✓ ${t('paid')}`}
                  </span>
                </div>
                {owes ? (
                  <div className="flex gap-2.5">
                    <button
                      onClick={togglePaid}
                      className="h-[52px] flex-1 rounded-2xl bg-primary px-3 text-[17px] font-semibold text-white active:scale-[0.98]"
                    >
                      {t('markPaid')}
                    </button>
                    <a
                      href={whatsappUrl(customer.phone, reminder) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-[52px] items-center rounded-2xl bg-due-bg px-5 text-[17px] font-semibold text-due"
                    >
                      {t('remind')}
                    </a>
                  </div>
                ) : (
                  <button onClick={togglePaid} className="h-12 rounded-2xl bg-mint-50 text-base font-semibold text-primary">
                    {t('markUnpaid')}
                  </button>
                )}
              </div>

              {/* Work */}
              <h2 className="mx-1 mb-2 mt-6 text-[15px] font-semibold text-muted">{t('work')}</h2>
              <div className="overflow-hidden rounded-[24px] bg-surface">
                {records.map((r) => (
                  <div key={r.id} className="flex items-center gap-3 border-b border-divider px-4 py-3.5 last:border-b-0">
                    <DateTile iso={r.created_at} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base font-semibold">{workLabel(r)}</span>
                      <span className="block text-sm font-medium text-muted">{formatHours(r.total_hours)}</span>
                      <WhatsAppLine record={r} onRetry={() => retryWhatsapp(r)} />
                    </span>
                    <span className="shrink-0 text-[17px] font-bold">{formatMoney(r.amount)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Start work: always at the bottom, in thumb reach */}
        <div className="sticky bottom-0 bg-bg px-4 pb-[calc(16px+env(safe-area-inset-bottom))] pt-2">
          <button
            onClick={() => onStartJob(customer)}
            className="flex h-16 w-full items-center justify-center gap-3 rounded-[20px] bg-primary text-white shadow-start active:scale-[0.98]"
          >
            <span className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-white/20">
              <Play size={16} fill="currentColor" strokeWidth={0} aria-hidden="true" />
            </span>
            <span className="text-xl font-semibold">{t('startWork')}</span>
          </button>
        </div>
      </div>

      {sheet === 'menu' && (
        <Sheet title={customer.name} onClose={() => setSheet(null)}>
          <div className="flex flex-col gap-1">
            <button
              onClick={() => { setSheet(null); setEditing(true) }}
              className="flex h-[60px] items-center gap-3.5 rounded-2xl px-2 text-lg font-semibold text-ink active:bg-mint-50"
            >
              <Pencil size={22} strokeWidth={2.2} className="text-primary" aria-hidden="true" />
              {t('editNameOrPhone')}
            </button>
            <button
              onClick={() => setSheet('delete')}
              className="flex h-[60px] items-center gap-3.5 rounded-2xl px-2 text-lg font-semibold text-danger active:bg-mint-50"
            >
              <Trash2 size={22} strokeWidth={2.2} aria-hidden="true" />
              {t('deleteCustomer')}
            </button>
          </div>
        </Sheet>
      )}

      {sheet === 'delete' && (
        <Sheet title={t('deleteCustomerQ', { name: customer.name })} onClose={() => !deleting && setSheet(null)}>
          <div className="flex flex-col gap-3">
            <p className="text-[17px] font-medium leading-[25px] text-muted">{deleteWhy}</p>
            {error && <p role="alert" className="rounded-2xl bg-due-bg px-4 py-3 text-sm font-medium text-danger">{error}</p>}
            <button
              onClick={handleDelete}
              disabled={deleting}
              className="h-[58px] rounded-2xl bg-danger text-lg font-semibold text-white disabled:opacity-60"
            >
              {deleting ? t('loading') : t('deleteYes')}
            </button>
            <SecondaryButton onClick={() => setSheet(null)} disabled={deleting}>{t('cancel')}</SecondaryButton>
          </div>
        </Sheet>
      )}

      {editing && (
        <CustomerForm
          editing={customer}
          ownerId={owner.id}
          onClose={() => setEditing(false)}
          onSaved={(saved) => { setCustomer(saved); setEditing(false) }}
        />
      )}
    </div>
  )
}

function RoundButton({ onClick, label, children }) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-ink active:scale-95"
    >
      {children}
    </button>
  )
}

// Bill status under each job: green tick when sent, tap to send when it didn't go.
function WhatsAppLine({ record, onRetry }) {
  const { t } = useTrans()
  if (record.whatsapp_status === 'sent') {
    return <span className="block text-[13px] font-medium text-primary">✓ {t('billSent')}</span>
  }
  if (record.whatsapp_status === 'sending') {
    return <span className="block text-[13px] font-medium text-muted">{t('whatsappSending')}</span>
  }
  return (
    <button onClick={onRetry} className="-my-2 flex min-h-9 items-center text-left text-[13px] font-medium text-due">
      {t('billNotSentTap')}
    </button>
  )
}
