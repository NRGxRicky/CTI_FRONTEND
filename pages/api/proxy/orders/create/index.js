import jwt from 'jsonwebtoken';
import prisma from '../../../../../lib/prisma';
import { IngramAdapter } from '../../../../../services/wholesalers/IngramAdapter';
import { computeSalePrice } from '../../../../../lib/pricing';
import { sendOrderConfirmationEmail } from '../../../../../services/emailService';
import {
    getGlobalPaymentsConfig,
    isGlobalPaymentsTestMode,
    isTestPaymentAllowedFor,
    isGatewayOrderIdForUser,
    fetchGatewayOrder,
    evaluateGatewayOrder
} from '../../../../../lib/payments/globalPayments';
import { getPaypalConfig, verifyPaypalOrder } from '../../../../../lib/payments/paypal';
import { resolveShippingAddress } from '../../../../../lib/orders/shippingAddress';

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

    const db = prisma;
    const userId = decoded.user_id;

    try {
        const {
            payment_method,
            payment_id,
            paypalData,
            address,
            requireInvoice
        } = req.body;

        if (!payment_method) {
            return res.status(400).json({ detail: 'El método de pago es requerido' });
        }

        // 1. Fetch User Cart
        const cartItems = await db.cart.findMany({
            where: { userId },
            include: { product: true }
        });

        if (cartItems.length === 0) {
            // Verificar si la orden ya existe (para evitar errores en doble callback o reintento de recarga)
            let existingOrderId = null;
            if (payment_method === 'globalpayments' && payment_id) {
                // Buscamos si ya existe una orden con ese paymentId
                const existingOrder = await db.order.findFirst({
                    where: { userId, paymentId: payment_id }
                });
                if (existingOrder) {
                    return res.status(200).json({
                        detail: 'Orden previamente procesada con éxito',
                        orderId: existingOrder.id,
                        status: existingOrder.status
                    });
                }
            }
            return res.status(400).json({ detail: 'El carrito está vacío o la orden ya fue procesada' });
        }

        // 2. Calcular los montos y preparar items usando la fuente única de verdad
        let subtotal = 0;
        const orderItemsData = cartItems.map(item => {
            const price = computeSalePrice(item.product.price);
            subtotal += Math.round(price * item.quantity * 100) / 100;
            return {
                productId: item.productId,
                quantity: item.quantity,
                price: price
            };
        });

        subtotal = Math.round(subtotal * 100) / 100;
        const shipping = subtotal > 5000 ? 0.0 : 150.0;
        const total = Math.round((subtotal + shipping) * 100) / 100;

        // 3. Verificar el pago SIEMPRE del lado del servidor, consultando al proveedor.
        //    Solo se aceptan métodos con verificación; cualquier otro valor se rechaza.
        let transactionId = null;
        // Pago de prueba (sandbox del banco): no se cobra dinero real y el pedido nunca va a Ingram
        let isTestPayment = false;

        if (payment_method === 'globalpayments') {
            const gpConfig = getGlobalPaymentsConfig();
            if (!gpConfig) {
                console.error('[Global Payments] Credenciales no configuradas; no se puede verificar el pago.');
                return res.status(503).json({ detail: 'El pago con tarjeta no está disponible en este momento.' });
            }

            if (isGlobalPaymentsTestMode()) {
                const payer = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
                if (!isTestPaymentAllowedFor(payer?.email)) {
                    return res.status(503).json({ detail: 'El pago con tarjeta no está disponible en este momento.' });
                }
                isTestPayment = true;
            }

            if (!isGatewayOrderIdForUser(payment_id, userId)) {
                return res.status(400).json({ detail: 'Identificador de pago inválido.' });
            }

            if (gpConfig.isMock) {
                console.log('[Global Payments] MOCK MODE (solo desarrollo): Saltando verificación con Gateway.');
            } else {
                try {
                    const gatewayOrder = await fetchGatewayOrder(gpConfig, payment_id);
                    const verdict = evaluateGatewayOrder(gatewayOrder, total);
                    if (!verdict.ok) {
                        console.error(`[Global Payments] Pago ${payment_id} rechazado: ${verdict.reason}`);
                        return res.status(400).json({ detail: `El pago no pudo ser verificado. ${verdict.reason}` });
                    }
                } catch (error) {
                    console.error('[Global Payments] Error verificando orden con gateway:', error.message, error.gatewayBody || '');
                    return res.status(400).json({ detail: 'No se pudo verificar el pago con el banco.' });
                }
            }

            transactionId = payment_id;
        } else if (payment_method === 'paypal') {
            const ppConfig = getPaypalConfig();
            if (!ppConfig) {
                console.error('[PayPal] PAYPAL_CLIENT_SECRET no configurado; no se puede verificar el pago.');
                return res.status(503).json({ detail: 'El pago con PayPal no está disponible en este momento.' });
            }
            const paypalOrderId = paypalData?.id;
            try {
                const verdict = await verifyPaypalOrder(ppConfig, paypalOrderId, total);
                if (!verdict.ok) {
                    console.error(`[PayPal] Pago ${paypalOrderId} rechazado: ${verdict.reason}`);
                    return res.status(400).json({ detail: `El pago no pudo ser verificado. ${verdict.reason}` });
                }
            } catch (error) {
                console.error('[PayPal] Error verificando orden:', error.message);
                return res.status(400).json({ detail: 'No se pudo verificar el pago con PayPal.' });
            }
            transactionId = `PAYPAL_${paypalOrderId}`;
        } else {
            return res.status(400).json({ detail: 'Método de pago no soportado.' });
        }

        // 3.1 Prevenir ataques de replay (reutilización de un mismo pago bancario en múltiples órdenes)
        const duplicatePayment = await db.order.findFirst({
            where: { paymentId: transactionId }
        });
        if (duplicatePayment) {
            return res.status(409).json({
                detail: 'Este identificador de transacción ya fue utilizado en una orden previa.',
                orderId: duplicatePayment.userId === userId ? duplicatePayment.id : undefined
            });
        }

        // 3.2 Dirección de envío: se guarda una copia fija en la orden
        const shippingAddress = await resolveShippingAddress(db, userId, address);
        if (!shippingAddress) {
            console.error(`[Checkout] Usuario ${userId} pagó sin dirección de envío válida (pago ${transactionId}).`);
        }

        // 4. Crear Orden Transaccional local y vaciar el carrito
        const [order] = await db.$transaction([
            db.order.create({
                data: {
                    userId: userId,
                    subtotal: parseFloat(subtotal.toFixed(2)),
                    shipping: shipping,
                    total: total,
                    // Los pagos de prueba quedan PENDING y marcados para que nadie los surta
                    status: isTestPayment ? 'PENDING' : 'PAID',
                    paymentId: transactionId,
                    paymentMethod: isTestPayment ? 'globalpayments_prueba' : payment_method,
                    shippingAddress: shippingAddress || undefined,
                    items: {
                        create: orderItemsData
                    }
                }
            }),
            db.cart.deleteMany({
                where: { userId }
            })
        ]);

        console.log(`[Checkout] Orden CTI-${order.id} creada localmente. Estado: ${order.status}${isTestPayment ? ' (PAGO DE PRUEBA)' : ''}.`);

        // 4.1 Enviar correo automático de confirmación de compra y datos de envío al comprador
        try {
            const buyerUser = await db.user.findUnique({ where: { id: userId } });
            sendOrderConfirmationEmail({
                orderId: order.id,
                total: total,
                subtotal: subtotal,
                shipping: shipping,
                // Usar el precio de venta congelado (con margen), no el costo del producto
                items: cartItems.map((ci, idx) => ({ ...ci, price: orderItemsData[idx].price })),
                address: shippingAddress || address || {},
                user: buyerUser || {},
                paymentMethod: isTestPayment ? 'Tarjeta (PRUEBA - sandbox del banco)' : payment_method,
                isTest: isTestPayment
            }).catch(emailErr => {
                console.error('[Checkout] Error enviando correo de confirmación de orden:', emailErr);
            });
        } catch (buyerErr) {
            console.error('[Checkout] Error obteniendo usuario para email de confirmación:', buyerErr);
        }

        // 5. Automatización B2B: Enviar orden a Ingram Micro (nunca para pagos de prueba)
        let ingramResponse = null;
        if (isTestPayment) {
            console.log(`[Checkout] Orden CTI-${order.id} es de PRUEBA: no se envía a Ingram.`);
            return res.status(200).json({
                detail: 'Pago de prueba procesado. El pedido no se enviará.',
                orderId: order.id,
                test: true
            });
        }
        try {
            const user = await db.user.findUnique({ where: { id: userId } });

            // Nunca surtir a una dirección inventada: sin dirección la orden queda
            // PAID para que el administrador la complete y la envíe a mano.
            if (!shippingAddress) {
                throw new Error(`Orden CTI-${order.id} sin dirección de envío; no se envía a Ingram.`);
            }
            const fallbackAddress = {
                ...shippingAddress,
                telefono: shippingAddress.telefono || user?.telefono || '0000000000'
            };

            console.log(`[Checkout] Enviando orden CTI-${order.id} a Ingram Micro`);
            ingramResponse = await IngramAdapter.createIngramOrder(
                order.id,
                order.total,
                cartItems,
                fallbackAddress,
                user
            );

            console.log(`[Checkout] Respuesta de Ingram Micro:`, ingramResponse);

            // Actualizar status de la orden a INGRAM_SYNCED
            await db.order.update({
                where: { id: order.id },
                data: {
                    status: 'INGRAM_SYNCED',
                    ingramOrderId: ingramResponse?.orderNumber || 'API_SYNCED'
                }
            });

        } catch (ingramError) {
            console.error('CRITICAL: Falló la sincronización automática con Ingram API:', ingramError);
            // IMPORTANTE: Retornamos 200 porque el cliente YA PAGÓ. 
            // El administrador del backend puede re-sincronizar después.
        }

        return res.status(200).json({
            detail: 'Orden procesada exitosamente',
            orderId: order.id,
            ingramResponse
        });

    } catch (error) {
        console.error('[Checkout Error]:', error);
        return res.status(500).json({ detail: 'Error interno del servidor al procesar la orden' });
    }
}
