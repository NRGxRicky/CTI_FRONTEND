// Convierte una orden de Prisma al formato que esperan las pantallas de
// confirmación de compra y "Mis compras" (heredado del serializer anterior).
import jwt from 'jsonwebtoken';
import { mapProductToFrontend } from '../../services/productService';
import { shippingFieldsForOrder } from './shippingAddress';

const JWT_SECRET = process.env.JWT_SECRET || 'CTI_TEMP_SECRET_KEY';

export const ORDER_INCLUDE = { items: { include: { product: true } } };

/** Devuelve el user_id del token Bearer o null si no es válido. */
export function getUserIdFromRequest(req) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    try {
        const decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
        return decoded?.user_id ?? null;
    } catch (_) {
        return null;
    }
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function isTestOrder(order) {
    return order?.paymentMethod === 'globalpayments_prueba';
}

function displayStatus(order) {
    if (isTestOrder(order)) return 'TEST';
    if (order.status === 'PENDING') return 'PENDING';
    if (order.status === 'CANCELLED') return 'CANCELLED';
    // PAID, INGRAM_SYNCED y SHIPPED se muestran como compra confirmada
    return 'CREATED';
}

function overallStatus(order) {
    if (isTestOrder(order)) return 'Prueba (sin cobro)';
    switch (order.status) {
        case 'PENDING': return 'Pendiente de pago';
        case 'CANCELLED': return 'Cancelado';
        case 'SHIPPED': return 'Enviado';
        default: return 'En preparación';
    }
}

export function serializeOrder(order) {
    const items = (order.items || []).map((it) => {
        let slug = '';
        let image = null;
        let sku = '';
        let name = '';
        if (it.product) {
            try {
                const p = mapProductToFrontend(it.product);
                slug = p?.slug || '';
                image = p?.imagen_principal || p?.imageUrl || null;
                sku = p?.sku || it.product.ingramSku || '';
                name = p?.titulo || it.product.title || '';
            } catch (_) {
                sku = it.product.ingramSku || '';
                name = it.product.title || '';
                image = it.product.imageUrl || null;
            }
        }
        return {
            id: it.id,
            sku,
            nombre_producto: name,
            product_slug: slug,
            product_image: image,
            cantidad: it.quantity,
            cantidad_enviada: 0,
            cantidad_devuelta: 0,
            precio_unitario: round2(it.price),
            subtotal: round2(it.price * it.quantity),
        };
    });

    const created = order.createdAt instanceof Date ? order.createdAt.toISOString() : order.createdAt;

    return {
        id: order.id,
        status: displayStatus(order),
        is_test: isTestOrder(order),
        overall_status: overallStatus(order),
        overall_date: created,
        created_at: created,
        payment_form: isTestOrder(order) ? 'globalpayments' : order.paymentMethod,
        subtotal: round2(order.subtotal),
        shipping_cost: round2(order.shipping),
        total: round2(order.total),
        ...shippingFieldsForOrder(order.shippingAddress),
        items,
        shipments: [],
        returns: [],
    };
}
