// Cambio de contraseña desde el perfil (usuario con sesión) + alerta de seguridad por correo.
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../../../../../lib/prisma';
import { validateNewPassword } from '../../../../../lib/auth/passwordReset';
import { sendPasswordChangedEmail } from '../../../../../services/emailService';

const JWT_SECRET = process.env.JWT_SECRET || 'CTI_TEMP_SECRET_KEY';

export default async function handler(req, res) {
    if (req.method !== 'PUT' && req.method !== 'POST') {
        return res.status(405).json({ detail: 'Method not allowed' });
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ detail: 'No token provided' });
    }
    let decoded;
    try {
        decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
    } catch {
        return res.status(401).json({ detail: 'Token is invalid or expired' });
    }

    const { old_password, new_password } = req.body || {};
    const passwordError = validateNewPassword(new_password);
    if (passwordError) {
        return res.status(400).json({ detail: passwordError });
    }

    try {
        const user = await prisma.user.findUnique({ where: { id: decoded.user_id } });
        if (!user) {
            return res.status(401).json({ detail: 'Usuario no encontrado' });
        }

        const isValid = await bcrypt.compare(String(old_password || ''), user.password);
        if (!isValid) {
            return res.status(400).json({ detail: 'La contraseña actual no es correcta.' });
        }

        const hashed = await bcrypt.hash(new_password, 10);
        await prisma.user.update({ where: { id: user.id }, data: { password: hashed } });

        sendPasswordChangedEmail({ email: user.email, name: user.nombres, via: 'perfil' })
            .catch(err => console.error('[ChangePassword] Error enviando alerta de cambio:', err));

        return res.status(200).json({ detail: 'Contraseña actualizada correctamente' });
    } catch (error) {
        console.error('[ChangePassword] Error:', error);
        return res.status(500).json({ detail: 'Error interno del servidor' });
    }
}
