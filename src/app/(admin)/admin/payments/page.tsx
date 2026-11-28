import { adminClient } from '@/lib/supabase/admin'
import { resolveOrderCharge } from '@/lib/orders/resolveCharge'

export const dynamic = 'force-dynamic'

async function getPayments() {
  const { data: orders, error } = await adminClient
    .from('orders')
    .select('id, payment_reference, status, payment_amount, currency, plan_tier, order_type, delivery_fee, delivery_fee_currency, customer_claimed_sent_at, user_id')
    .order('customer_claimed_sent_at', { ascending: false })

  if (error) console.error("Error fetching payments log:", error)

  // Fetch dynamic plan names
  const { data: tiers } = await adminClient.from('subscription_tiers').select('id, name')
  const PLAN_LABELS: Record<string, string> = {
      essentials: 'Essentials',
      full_protocol: 'Full Protocol',
      restoration: 'Restoration Protocol',
  }
  if (tiers) {
      tiers.forEach(t => { PLAN_LABELS[t.id] = t.name })
  }

  // Map profile names manually
  const enriched = await Promise.all((orders ?? []).map(async (o: any) => {
    let name = 'Unknown Customer'
    let contactDetail = ''
    if (o.user_id) {
       const { data: profile } = await adminClient.from('profiles').select('full_name, phone, whatsapp').eq('id', o.user_id).single()
       if (profile?.full_name) name = profile.full_name
       if (profile?.whatsapp) contactDetail = profile.whatsapp
       else if (profile?.phone) contactDetail = profile.phone
    }
    return { ...o, customer_name: name, customer_contact: contactDetail, resolved_plan_tier: PLAN_LABELS[o.plan_tier ?? ''] ?? o.plan_tier?.replace(/_/g, ' '), charge: resolveOrderCharge(o) }
  }))

  return enriched
}

export default async function AdminPaymentsPage() {
  const payments = await getPayments()

  return (
    <div className="space-y-6 text-gray-800">
      
      {/* ── Top Header Banner (Zoho Style) ── */}
      <div className="bg-white pt-6 px-10 rounded-b-xl shadow-sm border-b border-gray-200 -mt-8 mx-[-2rem] mb-6 relative pb-6">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 bg-toneek-cream border border-toneek-lightgray text-toneek-brown rounded flex items-center justify-center font-bold shadow-sm">
            FL
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Financial Ledger</h1>
            <p className="text-sm text-gray-500 mt-1">Review global payment streams and pending clearing queues</p>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm flex flex-col min-h-[500px]">
        <div className="p-0 overflow-auto flex-1">
          <table className="min-w-full divide-y divide-gray-100">
            <thead className="bg-gray-50/50">
              <tr>
                <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 tracking-wide uppercase border-b border-gray-100 rounded-tl-xl">Date</th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 tracking-wide uppercase border-b border-gray-100">Reference</th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 tracking-wide uppercase border-b border-gray-100">Customer</th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 tracking-wide uppercase border-b border-gray-100">Amount</th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 tracking-wide uppercase border-b border-gray-100">Plan</th>
                <th className="px-6 py-4 text-left text-xs font-semibold text-gray-500 tracking-wide uppercase border-b border-gray-100 rounded-tr-xl">Status</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-100">
               {payments.length === 0 ? (
                 <tr>
                   <td colSpan={6} className="px-6 py-12 text-center text-sm text-gray-500">
                     No recent payment activity found.
                   </td>
                 </tr>
               ) : payments.map((payment) => (
                 <tr key={payment.id} className="hover:bg-gray-50/50 transition-colors">
                   <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                     {payment.customer_claimed_sent_at ? new Date(payment.customer_claimed_sent_at).toLocaleDateString() : '—'}
                   </td>
                   <td className="px-6 py-4 whitespace-nowrap text-sm font-mono text-gray-500">
                     {payment.payment_reference || '—'}
                   </td>
                   <td className="px-6 py-4 whitespace-nowrap">
                     <div className="text-sm font-bold text-gray-900">{payment.customer_name}</div>
                     {payment.customer_contact && <div className="text-[10px] text-green-700 font-bold tracking-wider mt-0.5 uppercase">📞 {payment.customer_contact}</div>}
                   </td>
                   <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 font-bold">
                     {payment.charge.amount > 0 ? `${payment.charge.currency} ${payment.charge.amount.toLocaleString()}` : '—'}
                   </td>
                   <td className="px-6 py-4 whitespace-nowrap text-xs uppercase font-semibold text-gray-500 tracking-wider">
                     {payment.resolved_plan_tier}
                   </td>
                   <td className="px-6 py-4 whitespace-nowrap text-sm">
                      <span className={`px-2 py-1 inline-flex text-[10px] uppercase tracking-wider font-bold rounded-md border ${
                        payment.status === 'payment_confirmed' ? 'bg-toneek-sage text-toneek-forest border-toneek-sage' : 'bg-toneek-alertbg text-toneek-alert border-toneek-alertbg'
                      }`}>
                        {payment.status.replace(/_/g, ' ')}
                      </span>
                   </td>
                 </tr>
               ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
