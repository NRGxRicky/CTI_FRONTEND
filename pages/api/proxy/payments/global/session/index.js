import jwt from 'jsonwebtoken';
import prisma from '../../../../../../lib/prisma';
import { computeSalePrice } from '../../../../../../lib/pricing';
import {
    getGlobalPaymentsConfig,
    buildGatewayOrderId,
    isGlobalPaymentsTestMode,
    isTestPaymentAllowedFor
} from '../../../../../../lib/payments/globalPayments';

const JWT_SECRET = process.env.JWT_SECRET || 'CTI_TEMP_SECRET_KEY';

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ detail: 'Method not allowed' });
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ detail: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET);
    } catch (e) {
        return res.status(401).json({ detail: 'Token is invalid or expired' });
    }

    const userId = decoded.user_id;

    try {
        // 1. Obtener carrito de la base de datos
        const cartItems = await prisma.cart.findMany({
            where: { userId },
            include: { product: true }
        });

        if (cartItems.length === 0) {
            return res.status(400).json({ detail: 'El carrito está vacío' });
        }

        // 2. Calcular montos de forma segura en backend mediante fuente única de verdad
        let subtotal = 0;
        cartItems.forEach(item => {
            const price = computeSalePrice(item.product.price);
            subtotal += Math.round(price * item.quantity * 100) / 100;
        });

        subtotal = Math.round(subtotal * 100) / 100;
        const shipping = subtotal > 5000 ? 0.0 : 150.0;
        const total = Math.round((subtotal + shipping) * 100) / 100;

        // 3. Obtener credenciales del gateway (sin valores por defecto)
        const gpConfig = getGlobalPaymentsConfig();
        if (!gpConfig) {
            console.error('[Global Payments] GLOBAL_PAYMENTS_MERCHANT_ID / GLOBAL_PAYMENTS_API_PASSWORD no configurados.');
            return res.status(503).json({ detail: 'El pago con tarjeta no está disponible en este momento.' });
        }
        const { merchantId, gatewayUrl } = gpConfig;

        // Modo prueba: solo cuentas autorizadas pueden abrir el pago con tarjeta
        if (isGlobalPaymentsTestMode()) {
            const payer = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
            if (!isTestPaymentAllowedFor(payer?.email)) {
                return res.status(503).json({ detail: 'El pago con tarjeta no está disponible en este momento.' });
            }
            console.log(`[Global Payments] MODO PRUEBA: sesión para usuario autorizado ${userId}`);
        }

        // 4. Construir URL de callback dinámica (local vs producción)
        const host = req.headers.host || 'localhost:3000';
        const protocol = req.headers['x-forwarded-proto'] || (host.includes('localhost') ? 'http' : 'https');
        const returnUrl = `${protocol}://${host}/carrito/global/callback`;

        // Generar ID único para rastrear la orden/sesión
        const orderId = buildGatewayOrderId(userId);

        // 5. Consumir la API REST de Global Payments para iniciar la sesión de Hosted Checkout
        const sessionEndpoint = `${gatewayUrl}/api/rest/version/70/merchant/${merchantId}/session`;

        console.log(`[Global Payments] Iniciando sesión para Orden ${orderId}, Total: $${total} MXN`);

        if (gpConfig.isMock) {
            console.log(`[Global Payments] Modo Sandbox / Mock activado para TU_MERCHANT_ID_DE_PRUEBAS`);
            return res.status(200).json({
                sessionId: `MOCK_SESSION_${Date.now()}_${userId}`,
                successIndicator: `MOCK_INDICATOR_${orderId}`,
                orderId: orderId,
                merchantId: merchantId,
                amount: total
            });
        }

        const gatewayResponse = await fetch(sessionEndpoint, {
            method: 'POST',
            headers: {
                'Authorization': gpConfig.authHeader,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                apiOperation: 'INITIATE_CHECKOUT',
                interaction: {
                    operation: 'PURCHASE',
                    returnUrl: returnUrl,
                    merchant: {
                        name: 'CTI Systems'
                    }
                },
                order: {
                    currency: 'MXN',
                    amount: total,
                    id: orderId,
                    description: `${isGlobalPaymentsTestMode() ? 'PRUEBA - ' : ''}Compra de ${cartItems.length} producto(s) en CTI Systems`
                }
            })
        });

        if (!gatewayResponse.ok) {
            const errorText = await gatewayResponse.text();
            console.error('[Global Payments] Error del Gateway al crear sesión:', errorText);
            return res.status(502).json({
                detail: 'Error al comunicarse con la pasarela de pagos del banco'
            });
        }

        const sessionData = await gatewayResponse.json();

        if (sessionData.result === 'SUCCESS') {
            return res.status(200).json({
                sessionId: sessionData.session.id,
                successIndicator: sessionData.successIndicator,
                orderId: orderId,
                merchantId: merchantId,
                amount: total
            });
        } else {
            console.error('[Global Payments] El Gateway no devolvió SUCCESS:', sessionData);
            return res.status(400).json({
                detail: 'No se pudo inicializar la sesión de pago correctamente'
            });
        }

    } catch (error) {
        console.error('[Global Payments] Error interno en sesión:', error);
        return res.status(500).json({ detail: 'Error interno del servidor al iniciar pasarela' });
    }
}
