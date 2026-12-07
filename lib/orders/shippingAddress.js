// Dirección de envío que se guarda como copia fija en la orden.

const FIELDS = [
    'nombres',
    'apellidos',
    'telefono',
    'calle',
    'numero',
    'numero_interior',
    'colonia',
    'codigo_postal',
    'ciudad',
    'estado',
    'referencias',
];

const clean = (v) => (v === null || v === undefined ? '' : String(v).trim().slice(0, 200));

function toSnapshot(src) {
    const out = {};
    for (const f of FIELDS) out[f] = clean(src?.[f]);
    return out;
}

function isComplete(a) {
    return !!(a && a.calle && a.numero && a.codigo_postal && a.ciudad && a.estado);
}

/**
 * Devuelve la dirección de envío de la compra o null si no hay una válida.
 * Prioridad: el domicilio elegido (por id, solo si es del usuario), luego los
 * datos enviados por el navegador y al final el domicilio activo del usuario.
 */
export async function resolveShippingAddress(db, userId, address) {
    const addressId = Number(address?.id);
    if (Number.isInteger(addressId) && addressId > 0) {
        const own = await db.address.findFirst({ where: { id: addressId, userId } });
        if (own) return toSnapshot(own);
    }

    const fromBody = toSnapshot(address);
    if (isComplete(fromBody)) return fromBody;

    const active = await db.address.findFirst({
        where: { userId },
        orderBy: [{ active: 'desc' }, { updatedAt: 'desc' }],
    });
    return active ? toSnapshot(active) : null;
}

/** Campos shipping_* que espera la pantalla de confirmación. */
export function shippingFieldsForOrder(snapshot) {
    if (!snapshot || !snapshot.calle) return {};
    return {
        shipping_full_name: [snapshot.nombres, snapshot.apellidos].filter(Boolean).join(' '),
        shipping_phone: snapshot.telefono || '',
        shipping_address_line_1: [snapshot.calle, snapshot.numero].filter(Boolean).join(' '),
        shipping_address_line_2: snapshot.numero_interior || '',
        shipping_colonia: snapshot.colonia || '',
        shipping_city: snapshot.ciudad || '',
        shipping_state: snapshot.estado || '',
        shipping_zip_code: snapshot.codigo_postal || '',
        shipping_references: snapshot.referencias || '',
    };
}
