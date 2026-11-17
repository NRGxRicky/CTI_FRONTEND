import bcrypt from 'bcryptjs';
import prisma from '../../../../../lib/prisma';
import { sendWelcomeEmail } from '../../../../../services/emailService';

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ detail: 'Method not allowed' });
    }

    const { email, password, confirm_password, nombres } = req.body;

    if (!email || !password || (password !== confirm_password)) {
        return res.status(400).json({ detail: 'Datos inválidos o las contraseñas no coinciden' });
    }

    try {
        const db = prisma;
        const cleanEmail = email.trim().toLowerCase();
        const cleanNombres = (nombres || '').trim();

        // Check if user exists
        const existingUser = await db.user.findUnique({
            where: { email: cleanEmail }
        });

        if (existingUser) {
            return res.status(400).json({ detail: 'El correo electrónico ya está en uso.' });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Create user
        const newUser = await db.user.create({
            data: {
                email: cleanEmail,
                password: hashedPassword,
                nombres: cleanNombres
            }
        });

        // Enviar correo de bienvenida automático al cliente
        sendWelcomeEmail({
            email: cleanEmail,
            name: cleanNombres
        }).catch(emailErr => {
            console.error('[Registration] Falló el despacho del correo de bienvenida:', emailErr);
        });

        return res.status(201).json({
            detail: 'Usuario registrado exitosamente',
            user_id: newUser.id
        });

    } catch (error) {
        console.error('Registration Error:', error);
        return res.status(500).json({ detail: 'Error interno del servidor' });
    }
}
