// lib/payments/paypal.js
// Verificación del lado del servidor de pagos con PayPal (Orders API v2).
// Requiere PAYPAL_CLIENT_SECRET; sin él, los pagos con PayPal se rechazan.

export function getPaypalConfig() {
    const clientId = process.env.PAYPAL_CLIENT_ID || process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
    // Producción por defecto. Para sandbox: PAYPAL_API_URL=https://api-m.sandbox.paypal.com
    const apiUrl = (process.env.PAYPAL_API_URL || 'https://api-m.paypal.com').replace(/\/$/, '');

    if (!clientId || !clientSecret) {
        return null;
    }
    return { clientId, clientSecret, apiUrl };
}

async function getAccessToken(config) {
    const res = await fetch(`${config.apiUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
            Authorization: 'Basic ' + Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64'),
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'grant_type=client_credentials'
    });
    if (!res.ok) {
        throw new Error(`PayPal OAuth respondió ${res.status}`);
    }
    const json = await res.json();
    return json.access_token;
}

/**
 * Consulta la orden en PayPal y valida que esté pagada por al menos el total esperado.
 * @returns {Promise<{ ok: boolean, reason?: string, captureId?: string }>}
 */
export async function verifyPaypalOrder(config, paypalOrderId, expectedTotal) {
    if (!/^[A-Z0-9]{10,25}$/.test(String(paypalOrderId || ''))) {
        return { ok: false, reason: 'Identificador de orden de PayPal inválido' };
    }

    const token = await getAccessToken(config);
    const res = await fetch(`${config.apiUrl}/v2/checkout/orders/${paypalOrderId}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    });
    if (!res.ok) {
        return { ok: false, reason: `PayPal no encontró la orden (${res.status})` };
    }
    const order = await res.json();

    if (order.status !== 'COMPLETED') {
        return { ok: false, reason: `La orden de PayPal no está completada: ${order.status}` };
    }

    const captures = (order.purchase_units || []).flatMap(pu => pu.payments?.captures || []);
    const completed = captures.filter(c => c.status === 'COMPLETED' && c.amount?.currency_code === 'MXN');
    const paid = Math.round(completed.reduce((acc, c) => acc + Number(c.amount.value || 0), 0) * 100) / 100;
    const expected = Math.round(Number(expectedTotal) * 100) / 100;

    if (completed.length === 0 || paid + 0.01 < expected) {
        return { ok: false, reason: `Monto pagado en PayPal (${paid}) menor al total del pedido (${expected})` };
    }

    return { ok: true, captureId: completed[0].id };
}
