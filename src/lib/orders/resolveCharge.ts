// src/lib/orders/resolveCharge.ts
//
// Free-trial orders are created with payment_amount = 0 because the formula is free.
// The only money collected is the delivery fee, stored in delivery_fee/delivery_fee_currency.
// Every notification, ledger and pending-payment view must therefore resolve the
// "charge" from the order instead of reading payment_amount directly.

export interface ChargeFields {
    order_type?: string | null
    payment_amount?: number | string | null
    currency?: string | null
    delivery_fee?: number | string | null
    delivery_fee_currency?: string | null
}

export interface ResolvedCharge {
    amount: number
    currency: string
}

function toNumber(value: number | string | null | undefined): number | null {
    if (value === null || value === undefined || value === '') return null
    const parsed = typeof value === 'number' ? value : Number(value)
    return Number.isFinite(parsed) ? parsed : null
}

export function resolveOrderCharge(order: ChargeFields): ResolvedCharge {
    const deliveryFee = toNumber(order.delivery_fee)

    if (order.order_type === 'free_trial' && deliveryFee !== null && deliveryFee > 0) {
        return {
            amount: deliveryFee,
            currency: order.delivery_fee_currency || order.currency || 'NGN',
        }
    }

    return {
        amount: toNumber(order.payment_amount) ?? 0,
        currency: order.currency || 'NGN',
    }
}
