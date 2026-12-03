// Verifica si un enlace de recuperación sigue siendo válido (200) o venció / ya se usó (404).
import prisma from '../../../../../../lib/prisma';
import { getUserFromResetToken } from '../../../../../../lib/auth/passwordReset';

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ detail: 'Method not allowed' });
    }
    try {
        const user = await getUserFromResetToken(prisma, req.body?.token);
        if (!user) {
            return res.status(404).json({ detail: 'El enlace venció o ya fue utilizado.' });
        }
        return res.status(200).json({ detail: 'Enlace válido' });
    } catch (error) {
        console.error('[PasswordReset] Error validando token:', error);
        return res.status(500).json({ detail: 'Error interno del servidor' });
    }
}
