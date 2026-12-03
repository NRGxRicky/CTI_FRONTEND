// Solicitud de recuperación de contraseña: envía un enlace al correo si la cuenta existe.
// Siempre responde 200 para no revelar qué correos están registrados.
import prisma from '../../../../../lib/prisma';
import { createPasswordResetToken, isRateLimited, RESET_TOKEN_MINUTES } from '../../../../../lib/auth/passwordReset';
import { sendPasswordResetEmail } from '../../../../../services/emailService';

const GENERIC_OK = { detail: 'Si el correo está registrado, te enviamos un enlace para restablecer tu contraseña.' };

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ detail: 'Method not allowed' });
    }

    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ detail: 'Escribe un correo válido.' });
    }

    try {
        if (isRateLimited(`pwreset:${email}`)) {
            return res.status(200).json(GENERIC_OK);
        }

        const user = await prisma.user.findUnique({ where: { email } });
        if (user) {
            const token = createPasswordResetToken(user);
            const pageUrl = (process.env.NEXT_PUBLIC_PAGE_URL || 'https://ctisystems.com.mx').replace(/\/$/, '');
            const result = await sendPasswordResetEmail({
                email: user.email,
                name: user.nombres,
                resetUrl: `${pageUrl}/login/forgot-password/${encodeURIComponent(token)}`,
                expiresMinutes: RESET_TOKEN_MINUTES
            });
            if (!result?.success) {
                console.error('[PasswordReset] No se pudo enviar el correo de recuperación:', result?.error);
            }
        }

        return res.status(200).json(GENERIC_OK);
    } catch (error) {
        console.error('[PasswordReset] Error:', error);
        return res.status(500).json({ detail: 'Error interno del servidor' });
    }
}
