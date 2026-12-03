// lib/auth/passwordReset.js
// Tokens de recuperación de contraseña sin tabla extra en la base de datos.
// El token se firma con JWT_SECRET + el hash actual de la contraseña del usuario:
// en cuanto la contraseña cambia, todos los enlaces anteriores dejan de servir (un solo uso).

import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'CTI_TEMP_SECRET_KEY';
export const RESET_TOKEN_MINUTES = 60;
export const MIN_PASSWORD_LENGTH = 8;

function secretFor(user) {
    return `${JWT_SECRET}:pwreset:${user.password}`;
}

export function createPasswordResetToken(user) {
    return jwt.sign({ user_id: user.id, purpose: 'pwreset' }, secretFor(user), {
        expiresIn: `${RESET_TOKEN_MINUTES}m`
    });
}

/**
 * Devuelve el usuario dueño del token si es válido, o null.
 */
export async function getUserFromResetToken(db, token) {
    if (!token || typeof token !== 'string' || token.length > 2000) return null;
    const unverified = jwt.decode(token);
    const userId = Number(unverified?.user_id);
    if (!userId || unverified?.purpose !== 'pwreset') return null;

    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) return null;

    try {
        const payload = jwt.verify(token, secretFor(user));
        return payload.purpose === 'pwreset' ? user : null;
    } catch {
        return null;
    }
}

export function validateNewPassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
    }
    if (password.length > 128) {
        return 'La contraseña es demasiado larga.';
    }
    return null;
}

// Límite simple en memoria para no permitir que alguien llene de correos una bandeja.
const lastRequestByKey = new Map();
export function isRateLimited(key, windowMs = 2 * 60 * 1000) {
    const now = Date.now();
    const last = lastRequestByKey.get(key);
    if (last && now - last < windowMs) return true;
    lastRequestByKey.set(key, now);
    if (lastRequestByKey.size > 5000) {
        for (const [k, t] of lastRequestByKey) {
            if (now - t > windowMs) lastRequestByKey.delete(k);
        }
    }
    return false;
}
