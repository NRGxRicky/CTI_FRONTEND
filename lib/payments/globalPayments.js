// lib/payments/globalPayments.js
// Verificación del lado del servidor de pagos con Global Payments / EVO (Mastercard Gateway, API v70).
// Nunca confiar en lo que manda el navegador: el estado y el monto se consultan directo al banco.

const DEFAULT_GATEWAY_URL = 'https://evopaymentsmexico.gateway.mastercard.com';
const MOCK_MERCHANT_ID = 'TU_MERCHANT_ID_DE_PRUEBAS';

/**
 * Credenciales del gateway desde variables de entorno.
 * Devuelve null si no están configuradas (no hay valores por defecto: sin credenciales no se cobra).
 */
export function getGlobalPaymentsConfig() {
    const merchantId = process.env.GLOBAL_PAYMENTS_MERCHANT_ID;
    const apiPassword = process.env.GLOBAL_PAYMENTS_API_PASSWORD;
    const gatewayUrl = (process.env.GLOBAL_PAYMENTS_GATEWAY_URL || DEFAULT_GATEWAY_URL).replace(/\/$/, '');

    if (!merchantId || !apiPassword) {
        return null;
    }

    return {
        merchantId,
        gatewayUrl,
        authHeader: 'Basic ' + Buffer.from(`merchant.${merchantId}:${apiPassword}`).toString('base64'),
        // El modo simulado solo se permite fuera de producción
        isMock: merchantId === MOCK_MERCHANT_ID && process.env.NODE_ENV !== 'production'
    };
}

/**
 * Modo prueba: GLOBAL_PAYMENTS_TEST_MODE=true con credenciales del sandbox del banco.
 * Sirve para que CTI demuestre pagos al banco antes de recibir credenciales de producción.
 * En este modo los pedidos se marcan como PRUEBA y NUNCA se envían a Ingram.
 */
export function isGlobalPaymentsTestMode() {
    return String(process.env.GLOBAL_PAYMENTS_TEST_MODE || '').toLowerCase() === 'true';
}

/**
 * En modo prueba solo pueden pagar las cuentas listadas en GLOBAL_PAYMENTS_TEST_EMAILS (separadas por coma).
 */
export function isTestPaymentAllowedFor(email) {
    const allowed = String(process.env.GLOBAL_PAYMENTS_TEST_EMAILS || '')
        .split(',')
        .map(e => e.trim().toLowerCase())
        .filter(Boolean);
    return !!email && allowed.includes(String(email).trim().toLowerCase());
}

/**
 * Genera el ID de orden del gateway ligado al usuario: CTI_<timestamp>_<userId>
 */
export function buildGatewayOrderId(userId) {
    return `CTI_${Date.now()}_${userId}`;
}

/**
 * Comprueba que el ID de orden del gateway pertenezca al usuario autenticado.
 */
export function isGatewayOrderIdForUser(orderId, userId) {
    const match = /^CTI_\d{10,}_(\d+)$/.exec(String(orderId || ''));
    return !!match && match[1] === String(userId);
}

/**
 * Consulta la orden en el gateway.
 */
export async function fetchGatewayOrder(config, orderId) {
    const url = `${config.gatewayUrl}/api/rest/version/70/merchant/${encodeURIComponent(config.merchantId)}/order/${encodeURIComponent(orderId)}`;
    const res = await fetch(url, {
        method: 'GET',
        headers: { Authorization: config.authHeader, Accept: 'application/json' }
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
        const err = new Error(`Gateway respondió ${res.status}`);
        err.gatewayBody = body;
        throw err;
    }
    return body;
}

/**
 * Evalúa la orden devuelta por el gateway contra el total que calcula el servidor.
 * @returns {{ ok: boolean, reason?: string }}
 */
export function evaluateGatewayOrder(gatewayOrder, expectedTotal) {
    if (!gatewayOrder || typeof gatewayOrder !== 'object') {
        return { ok: false, reason: 'Respuesta vacía del banco' };
    }
    if (gatewayOrder.status !== 'CAPTURED') {
        return { ok: false, reason: `El pago no está capturado. Estado en banco: ${gatewayOrder.status || 'desconocido'}` };
    }
    if (gatewayOrder.currency !== 'MXN') {
        return { ok: false, reason: `Moneda inesperada: ${gatewayOrder.currency}` };
    }

    const captured = Number(gatewayOrder.totalCapturedAmount ?? gatewayOrder.amount);
    const refunded = Number(gatewayOrder.totalRefundedAmount || 0);
    const netPaid = Math.round((captured - refunded) * 100) / 100;
    const expected = Math.round(Number(expectedTotal) * 100) / 100;

    if (!Number.isFinite(netPaid) || netPaid + 0.01 < expected) {
        return { ok: false, reason: `Monto pagado (${netPaid}) menor al total del pedido (${expected})` };
    }

    return { ok: true };
}
