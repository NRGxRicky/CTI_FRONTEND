// Guarda la nueva contraseña usando el enlace de recuperación y envía la alerta de seguridad.
import bcrypt from 'bcryptjs';
import prisma from '../../../../../../lib/prisma';
import { getUserFromResetToken, validateNewPassword } from '../../../../../../lib/auth/passwordReset';
import { sendPasswordChangedEmail } from '../../../../../../services/emailService';

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    const { token, password } = req.body || {};

    const passwordError = validateNewPassword(password);
    if (passwordError) {
        return res.status(400).json({ message: passwordError, detail: passwordError });
    }

    try {
        const user = await getUserFromResetToken(prisma, token);
        if (!user) {
            const msg = 'El enlace venció o ya fue utilizado. Solicita uno nuevo.';
            return res.status(404).json({ message: msg, detail: msg });
        }

        const hashed = await bcrypt.hash(password, 10);
        await prisma.user.update({ where: { id: user.id }, data: { password: hashed } });

        sendPasswordChangedEmail({ email: user.email, name: user.nombres, via: 'recuperacion' })
            .catch(err => console.error('[PasswordReset] Error enviando alerta de cambio:', err));

        return res.status(200).json({ message: 'Contraseña actualizada correctamente', detail: 'ok' });
    } catch (error) {
        console.error('[PasswordReset] Error confirmando:', error);
        return res.status(500).json({ message: 'Error interno del servidor' });
    }
}
