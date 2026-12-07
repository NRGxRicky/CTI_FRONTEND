import prisma from '../../../../../lib/prisma';
import { getUserIdFromRequest, serializeOrder, ORDER_INCLUDE } from '../../../../../lib/orders/serializeOrder';

// Detalle de una orden del usuario autenticado (confirmación de compra y "Mis compras").
export default async function handler(req, res) {
    if (req.method !== 'GET') {
        return res.status(405).json({ detail: 'Method not allowed' });
    }

    const userId = getUserIdFromRequest(req);
    if (!userId) {
        return res.status(401).json({ detail: 'Token is invalid or expired' });
    }

    const id = parseInt(req.query.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ detail: 'Número de orden inválido.' });
    }

    try {
        // Solo órdenes del propio usuario: si no es suya, responde igual que si no existiera
        const order = await prisma.order.findFirst({
            where: { id, userId },
            include: ORDER_INCLUDE,
        });
        if (!order) {
            return res.status(404).json({ detail: 'No se encontró la orden.' });
        }
        return res.status(200).json(serializeOrder(order));
    } catch (error) {
        console.error('[Orders] Error obteniendo orden:', error);
        return res.status(500).json({ detail: 'Error interno del servidor al obtener la orden.' });
    }
}
