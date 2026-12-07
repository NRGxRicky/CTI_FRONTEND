import prisma from '../../../../../lib/prisma';
import { getUserIdFromRequest, serializeOrder, ORDER_INCLUDE } from '../../../../../lib/orders/serializeOrder';

// Listado paginado de órdenes del usuario autenticado ("Mis compras").
// Parámetros: page, page_size, search (número de orden), date_range (meses; 'all' = todo).
export default async function handler(req, res) {
    if (req.method !== 'GET') {
        return res.status(405).json({ detail: 'Method not allowed' });
    }

    const userId = getUserIdFromRequest(req);
    if (!userId) {
        return res.status(401).json({ detail: 'Token is invalid or expired' });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(req.query.page_size, 10) || 10));
    const search = String(req.query.search || '').replace(/[^0-9]/g, '');
    const months = parseInt(req.query.date_range, 10);

    const where = { userId };
    if (search) where.id = parseInt(search, 10);
    if (Number.isInteger(months) && months > 0) {
        const since = new Date();
        since.setMonth(since.getMonth() - months);
        where.createdAt = { gte: since };
    }

    try {
        const [orders, count] = await Promise.all([
            prisma.order.findMany({
                where,
                include: ORDER_INCLUDE,
                orderBy: { createdAt: 'desc' },
                skip: (page - 1) * pageSize,
                take: pageSize,
            }),
            prisma.order.count({ where }),
        ]);

        return res.status(200).json({
            count,
            next: page * pageSize < count ? page + 1 : null,
            results: orders.map(serializeOrder),
        });
    } catch (error) {
        console.error('[Orders] Error listando órdenes:', error);
        return res.status(500).json({ detail: 'Error interno del servidor al listar las órdenes.' });
    }
}
