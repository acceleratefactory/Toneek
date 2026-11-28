// src/lib/whatsapp/sendWhatsAppMessage.ts
//
// Single WhatsApp sender for the whole platform.
//
// Provider precedence:
//   1. Meta WhatsApp Cloud API  — WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_ACCESS_TOKEN
//   2. Generic HTTP gateway     — WHATSAPP_API_URL + WHATSAPP_API_TOKEN
//      (CallMeBot-compatible: ?phone=...&apikey=...&text=...)
//   3. Not configured           — logs the message and reports skipped
//
// Never throws. Callers treat WhatsApp as best-effort and continue on failure.

export interface SendWhatsAppParams {
    phone: string
    message: string
}

export interface WhatsAppSendResult {
    success: boolean
    skipped?: boolean
    error?: unknown
    data?: unknown
}

const META_API_VERSION = process.env.WHATSAPP_API_VERSION || 'v19.0'

function normalisePhone(phone: string): string {
    return phone.replace(/\D/g, '')
}

async function sendViaMetaApi(phone: string, message: string): Promise<WhatsAppSendResult> {
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!

    try {
        const response = await fetch(
            `https://graph.facebook.com/${META_API_VERSION}/${phoneNumberId}/messages`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    messaging_product: 'whatsapp',
                    recipient_type: 'individual',
                    to: normalisePhone(phone),
                    type: 'text',
                    text: { preview_url: true, body: message },
                }),
            }
        )

        const data = await response.json().catch(() => null)

        if (!response.ok) {
            console.error('Meta WhatsApp API error:', data)
            return { success: false, error: data }
        }

        return { success: true, data }
    } catch (error) {
        console.error('Meta WhatsApp send failed:', error)
        return { success: false, error }
    }
}

async function sendViaGenericGateway(phone: string, message: string): Promise<WhatsAppSendResult> {
    const apiUrl = process.env.WHATSAPP_API_URL!
    const apiKey = process.env.WHATSAPP_API_TOKEN!

    try {
        const url = new URL(apiUrl)
        url.searchParams.set('phone', phone)
        url.searchParams.set('apikey', apiKey)
        url.searchParams.set('text', message)

        const response = await fetch(url.toString())
        if (!response.ok) {
            console.error('WhatsApp gateway error:', response.status, await response.text().catch(() => ''))
            return { success: false, error: response.status }
        }

        return { success: true }
    } catch (error) {
        console.error('WhatsApp gateway send failed:', error)
        return { success: false, error }
    }
}

export async function sendWhatsAppMessage({ phone, message }: SendWhatsAppParams): Promise<WhatsAppSendResult> {
    if (!phone) {
        console.warn('[WhatsApp] Skipped — no phone number supplied.')
        return { success: false, skipped: true }
    }

    const metaPhoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID
    const metaAccessToken = process.env.WHATSAPP_ACCESS_TOKEN
    const gatewayUrl = process.env.WHATSAPP_API_URL
    const gatewayToken = process.env.WHATSAPP_API_TOKEN

    if (metaPhoneNumberId && metaAccessToken) {
        return sendViaMetaApi(phone, message)
    }

    if (gatewayUrl && gatewayToken) {
        return sendViaGenericGateway(phone, message)
    }

    // Not configured yet — keep the message visible in logs so operations can see it.
    console.log(`[WhatsApp → ${phone}] ${message}`)
    return { success: false, skipped: true }
}

// Convenience wrapper for operational alerts. Falls back to the legacy
// ADMIN_WHATSAPP_PHONE name while older deployments migrate.
export async function sendWhatsAppToAdmin(message: string, phone?: string): Promise<WhatsAppSendResult> {
    const target =
        phone ||
        process.env.ADMIN_WHATSAPP_NUMBER ||
        process.env.ADMIN_WHATSAPP_PHONE

    if (!target) {
        console.log('[WhatsApp → Admin]', message)
        return { success: false, skipped: true }
    }

    return sendWhatsAppMessage({ phone: target, message })
}
