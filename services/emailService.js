/**
 * Centralized Email Service for CTI Systems
 * Powered by Resend API (REST)
 */

const RESEND_API_URL = 'https://api.resend.com/emails';

/**
 * Escapa texto proporcionado por el usuario antes de insertarlo en HTML
 */
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Limpia texto para el asunto del correo (sin saltos de línea ni etiquetas, longitud acotada)
 */
function cleanSubjectText(value, max = 60) {
    return String(value ?? '').replace(/[\r\n<>]/g, ' ').trim().slice(0, max);
}

/**
 * Low-level function to dispatch an email via Resend REST API
 */
export async function sendEmail({ to, subject, html, text, bcc, cc }) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
        console.warn('[emailService] RESEND_API_KEY no está configurada en las variables de entorno.');
        return { success: false, error: 'MISSING_API_KEY' };
    }

    const fromName = process.env.EMAIL_FROM_NAME || 'CTI Systems';
    const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'notificaciones@ctisystems.com.mx';
    const from = `${fromName} <${fromAddress}>`;

    const recipients = Array.isArray(to) ? to : [to];

    try {
        console.log(`[emailService] Enviando correo a: ${recipients.join(', ')} | Asunto: "${subject}"`);

        const payload = {
            from,
            to: recipients,
            subject,
            html,
            text: text || html.replace(/<[^>]*>?/gm, '') // Fallback de texto plano
        };

        if (cc) payload.cc = Array.isArray(cc) ? cc : [cc];
        if (bcc) payload.bcc = Array.isArray(bcc) ? bcc : [bcc];

        const response = await fetch(RESEND_API_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();

        if (!response.ok) {
            // Si el dominio aún no está verificado en DNS de Resend, reintentar con onboarding@resend.dev para pruebas
            if (response.status === 403 && data.message?.includes('is not verified') && fromAddress !== 'onboarding@resend.dev') {
                console.warn(`[emailService] Dominio '${fromAddress}' pendiente de verificación DNS. Reintentando con 'onboarding@resend.dev'...`);
                
                const fallbackPayload = {
                    ...payload,
                    from: `${fromName} <onboarding@resend.dev>`
                };
                // En sandbox de Resend con onboarding@resend.dev, no se permiten bcc externos
                delete fallbackPayload.bcc;

                const fallbackRes = await fetch(RESEND_API_URL, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(fallbackPayload)
                });
                const fallbackData = await fallbackRes.json();
                if (fallbackRes.ok) {
                    console.log(`[emailService] Correo enviado exitosamente vía sandbox (onboarding@resend.dev). ID: ${fallbackData.id}`);
                    return { success: true, id: fallbackData.id, fallback: true };
                }
            }

            console.error('[emailService] Error de respuesta de Resend API:', {
                status: response.status,
                data
            });
            return { success: false, error: data };
        }

        console.log(`[emailService] Correo enviado exitosamente. ID: ${data.id}`);
        return { success: true, id: data.id };

    } catch (error) {
        console.error('[emailService] Excepción al enviar correo:', error);
        return { success: false, error: error.message };
    }
}

/**
 * Envía el correo de bienvenida y confirmación de alta de usuario
 */
export async function sendWelcomeEmail({ email, name }) {
    if (!email) return { success: false, error: 'NO_EMAIL' };

    const rawName = (name || '').trim() || 'cliente';
    const displayName = escapeHtml(rawName);
    const safeEmail = escapeHtml(email);
    const pageUrl = process.env.NEXT_PUBLIC_PAGE_URL || 'https://ctisystems.com.mx';
    const loginUrl = `${pageUrl.replace(/\/$/, '')}/login`;

    const subject = `¡Bienvenido a CTI Systems, ${cleanSubjectText(rawName)}! Tu cuenta está lista`;

    const html = `
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Bienvenido a CTI Systems</title>
    <style>
        body { margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; }
        .wrapper { width: 100%; table-layout: fixed; background-color: #f3f4f6; padding: 40px 0; }
        .container { max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e5e7eb; }
        .header { background: linear-gradient(135deg, #1e3a8a 0%, #2349f1 100%); padding: 36px 30px; text-align: center; color: #ffffff; }
        .header h1 { margin: 0; font-size: 26px; font-weight: 700; letter-spacing: -0.5px; }
        .header p { margin: 8px 0 0 0; font-size: 14px; opacity: 0.9; }
        .content { padding: 36px 32px; }
        .greeting { font-size: 20px; font-weight: 700; color: #111827; margin-bottom: 16px; }
        .lead { font-size: 15px; color: #4b5563; margin-bottom: 24px; }
        .card-info { background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin-bottom: 28px; }
        .card-info-title { font-size: 13px; font-weight: 700; text-transform: uppercase; color: #64748b; margin-bottom: 8px; letter-spacing: 0.5px; }
        .card-info-detail { font-size: 15px; color: #1e293b; font-weight: 600; }
        .btn-wrapper { text-align: center; margin: 32px 0; }
        .btn-primary { display: inline-block; background-color: #2349f1; color: #ffffff !important; text-decoration: none; font-size: 15px; font-weight: 600; padding: 14px 32px; border-radius: 8px; box-shadow: 0 4px 10px rgba(35, 73, 241, 0.3); }
        .features { margin: 32px 0 16px 0; border-top: 1px solid #f1f5f9; padding-top: 24px; }
        .feature-item { font-size: 14px; color: #4b5563; margin-bottom: 12px; display: flex; align-items: center; }
        .footer { background-color: #f8fafc; padding: 24px 32px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 12px; color: #6b7280; }
        .footer a { color: #2349f1; text-decoration: none; }
    </style>
</head>
<body>
    <div class="wrapper">
        <div class="container">
            <div class="header">
                <h1>CTI Systems</h1>
                <p>Soluciones tecnológicas a tu alcance en todo México</p>
            </div>
            <div class="content">
                <div class="greeting">¡Hola, ${displayName}! 👋</div>
                <div class="lead">
                    Te confirmamos que tu cuenta ha sido creada exitosamente. Ya formas parte de <strong>CTI Systems</strong> y puedes comenzar a explorar miles de productos en hardware, cómputo, servidores y componentes tecnológicos de las mejores marcas.
                </div>

                <div class="card-info">
                    <div class="card-info-title">Datos de tu cuenta</div>
                    <div class="card-info-detail">✉️ Correo de acceso: <strong>${safeEmail}</strong></div>
                    <div style="font-size: 13px; color: #64748b; margin-top: 6px;">
                        Estado: <span style="color: #059669; font-weight: 600;">✓ Cuenta activa</span>
                    </div>
                </div>

                <div class="btn-wrapper">
                    <a href="${loginUrl}" class="btn-primary" target="_blank">Iniciar Sesión y Comprar</a>
                </div>

                <div class="features">
                    <div class="feature-item">📦 <strong>Envíos garantizados y seguros</strong> a toda la República Mexicana.</div>
                    <div class="feature-item">🛡️ <strong>Garantía oficial</strong> directa de fábrica y distribuidores mayoristas autorizados.</div>
                    <div class="feature-item">💳 <strong>Pagos 100% seguros</strong> con tarjeta de crédito, débito y transferencias.</div>
                    <div class="feature-item">🧾 <strong>Facturación electrónica CFDI 4.0</strong> disponible para todas tus compras.</div>
                </div>
            </div>
            <div class="footer">
                <p style="margin: 0 0 8px 0;"><strong>CTI Systems</strong> • Tu aliado en tecnología y cómputo</p>
                <p style="margin: 0 0 8px 0;">Atención a clientes: <a href="mailto:contacto@ctisystems.com.mx">contacto@ctisystems.com.mx</a> • Tel: 222 239 9000</p>
                <p style="margin: 0; font-size: 11px; color: #9ca3af;">Si no solicitaste esta cuenta, puedes ignorar este correo de forma segura.</p>
            </div>
        </div>
    </div>
</body>
</html>
    `;

    return sendEmail({
        to: email,
        subject,
        html
    });
}

/**
 * Envía el correo de confirmación de pedido y datos de entrega/envío
 */
export async function sendOrderConfirmationEmail({
    orderId,
    total,
    subtotal,
    shipping = 0,
    items = [],
    address = {},
    user = {},
    paymentMethod = 'Tarjeta',
    isTest = false
}) {
    const customerEmail = user.email || address.email;
    if (!customerEmail) {
        console.warn('[emailService] No se puede enviar confirmación de orden: falta correo de destinatario');
        return { success: false, error: 'NO_EMAIL' };
    }

    const customerName = escapeHtml(`${address.nombres || user.nombres || ''} ${address.apellidos || ''}`.trim() || 'Estimado Cliente');
    const safePaymentMethod = escapeHtml(paymentMethod);
    const pageUrl = process.env.NEXT_PUBLIC_PAGE_URL || 'https://ctisystems.com.mx';
    const orderDisplayId = `CTI-${orderId}`;

    const formattedTotal = Number(total).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const formattedSubtotal = Number(subtotal).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const formattedShipping = Number(shipping) > 0 
        ? `$${Number(shipping).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN`
        : '¡Envío Gratis! 🎉';

    // Generar filas de productos
    const itemsHtml = items.map(item => {
        const itemTitle = escapeHtml(item.product?.titulo || item.titulo || `Producto (ID ${item.productId || ''})`);
        const itemQty = Number(item.quantity) || 1;
        const itemPrice = Number(item.price || item.product?.price || 0);
        const itemTotal = (itemPrice * itemQty).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

        return `
            <tr>
                <td style="padding: 12px 0; border-bottom: 1px solid #f1f5f9;">
                    <div style="font-weight: 600; color: #111827; font-size: 14px;">${itemTitle}</div>
                    <div style="font-size: 12px; color: #6b7280; margin-top: 2px;">Cantidad: ${itemQty} × $${itemPrice.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</div>
                </td>
                <td style="padding: 12px 0; border-bottom: 1px solid #f1f5f9; text-align: right; font-weight: 600; color: #111827; font-size: 14px;">
                    $${itemTotal} MXN
                </td>
            </tr>
        `;
    }).join('');

    // Datos de envío formateados
    const fullStreet = escapeHtml(`${address.calle || ''} #${address.numero || ''} ${address.numero_interior ? 'Int ' + address.numero_interior : ''}`.trim());
    const cityState = escapeHtml(`${address.ciudad || address.municipio || ''}${address.ciudad && address.estado ? ', ' : ''}${address.estado || ''}`.trim());
    const postalCode = address.codigo_postal ? `C.P. ${escapeHtml(address.codigo_postal)}` : '';
    const colony = address.colonia ? `Col. ${escapeHtml(address.colonia)}` : '';
    const phone = escapeHtml(address.telefono || user.telefono || 'No proporcionado');

    const subject = `${isTest ? '[PRUEBA] ' : ''}Confirmación de tu compra en CTI Systems • Pedido #${orderDisplayId}`;
    const testBanner = isTest
        ? `<div style="background-color:#fef3c7;border:1px solid #f59e0b;color:#92400e;padding:14px 16px;border-radius:8px;font-size:14px;margin-bottom:20px;"><strong>PAGO DE PRUEBA.</strong> Esta compra se hizo en el ambiente de pruebas del banco: no se cobró dinero real y el pedido no se enviará.</div>`
        : '';

    const html = `
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Confirmación de Pedido</title>
    <style>
        body { margin: 0; padding: 0; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1f2937; line-height: 1.6; }
        .wrapper { width: 100%; table-layout: fixed; background-color: #f3f4f6; padding: 40px 0; }
        .container { max-width: 620px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e5e7eb; }
        .header { background: linear-gradient(135deg, #065f46 0%, #059669 100%); padding: 32px 30px; text-align: center; color: #ffffff; }
        .header h1 { margin: 0; font-size: 24px; font-weight: 700; }
        .header p { margin: 6px 0 0 0; font-size: 14px; opacity: 0.95; }
        .content { padding: 32px; }
        .greeting { font-size: 18px; font-weight: 700; color: #111827; margin-bottom: 12px; }
        .lead { font-size: 14px; color: #4b5563; margin-bottom: 24px; }
        
        .box { background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px; margin-bottom: 24px; }
        .box-title { font-size: 12px; font-weight: 700; text-transform: uppercase; color: #64748b; letter-spacing: 0.5px; margin-bottom: 12px; }
        
        .order-table { width: 100%; border-collapse: collapse; }
        .totals-table { width: 100%; margin-top: 16px; border-top: 2px solid #e2e8f0; padding-top: 12px; }
        .totals-row td { padding: 4px 0; font-size: 14px; color: #4b5563; }
        .total-highlight td { font-size: 18px; font-weight: 700; color: #111827; padding-top: 8px; }

        .shipping-grid { font-size: 14px; color: #374151; line-height: 1.5; }
        .shipping-grid strong { color: #111827; }

        .status-badge { display: inline-block; background-color: #d1fae5; color: #065f46; font-size: 12px; font-weight: 700; padding: 4px 12px; border-radius: 9999px; text-transform: uppercase; }
        
        .footer { background-color: #f8fafc; padding: 24px 32px; text-align: center; border-top: 1px solid #e5e7eb; font-size: 12px; color: #6b7280; }
        .footer a { color: #2349f1; text-decoration: none; }
    </style>
</head>
<body>
    <div class="wrapper">
        <div class="container">
            <div class="header">
                <h1>¡Gracias por tu compra en CTI Systems!</h1>
                <p>Tu orden ha sido confirmada y se encuentra en preparación para envío</p>
            </div>
            
            <div class="content">
                ${testBanner}
                <div class="greeting">Hola, ${customerName} 👋</div>
                <div class="lead">
                    Hemos recibido tu pago con éxito. Tu pedido <strong>#${orderDisplayId}</strong> ya fue registrado en nuestro sistema logístico. A continuación te compartimos los detalles de tu compra y los datos de entrega registrados:
                </div>

                <!-- Resumen de Orden -->
                <div class="box">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <span class="box-title" style="margin: 0;">Número de Pedido</span>
                        <span class="status-badge">✓ Pago Aprobado</span>
                    </div>
                    <div style="font-size: 20px; font-weight: 700; color: #1e3a8a; margin-bottom: 16px;">#${orderDisplayId}</div>

                    <table class="order-table">
                        ${itemsHtml}
                    </table>

                    <table class="totals-table">
                        <tr class="totals-row">
                            <td>Subtotal:</td>
                            <td style="text-align: right;">$${formattedSubtotal} MXN</td>
                        </tr>
                        <tr class="totals-row">
                            <td>Costo de Envío:</td>
                            <td style="text-align: right; color: #059669; font-weight: 600;">${formattedShipping}</td>
                        </tr>
                        <tr class="totals-row">
                            <td>Método de Pago:</td>
                            <td style="text-align: right;">${safePaymentMethod}</td>
                        </tr>
                        <tr class="total-highlight">
                            <td>Total Pagado:</td>
                            <td style="text-align: right; color: #1e3a8a;">$${formattedTotal} MXN</td>
                        </tr>
                    </table>
                </div>

                <!-- Datos de Envío -->
                <div class="box">
                    <div class="box-title">📍 Datos de Envío y Dirección de Entrega</div>
                    <div class="shipping-grid">
                        <p style="margin: 0 0 6px 0;"><strong>Destinatario:</strong> ${customerName}</p>
                        <p style="margin: 0 0 6px 0;"><strong>Dirección:</strong> ${fullStreet || 'Dirección registrada en perfil'}</p>
                        ${colony ? `<p style="margin: 0 0 6px 0;"><strong>Colonia:</strong> ${colony}</p>` : ''}
                        <p style="margin: 0 0 6px 0;"><strong>Ciudad y Estado:</strong> ${cityState || 'México'} ${postalCode ? `(${postalCode})` : ''}</p>
                        <p style="margin: 0;"><strong>Teléfono de contacto para paquetería:</strong> ${phone}</p>
                    </div>
                </div>

                <div style="background-color: #eff6ff; border-left: 4px solid #2349f1; padding: 16px; border-radius: 6px; font-size: 13px; color: #1e40af; margin-bottom: 24px;">
                    🚚 <strong>Próximo paso:</strong> Tu paquete está siendo embalado. En cuanto la paquetería (Estafeta / DHL / FedEx / Paquetexpress) genere la guía de rastreo, te enviaremos una actualización por correo con el enlace de seguimiento.
                </div>
            </div>

            <div class="footer">
                <p style="margin: 0 0 8px 0;"><strong>CTI Systems</strong> • Comercio Electrónico Seguro</p>
                <p style="margin: 0 0 8px 0;">¿Tienes dudas sobre tu pedido? Escríbenos a <a href="mailto:contacto@ctisystems.com.mx">contacto@ctisystems.com.mx</a> o llama al 222 239 9000.</p>
                <p style="margin: 0; font-size: 11px; color: #9ca3af;">Conserva este correo como comprobante de tu compra.</p>
            </div>
        </div>
    </div>
</body>
</html>
    `;

    return sendEmail({
        to: customerEmail,
        bcc: process.env.EMAIL_CONTACT_ADDRESS || 'contacto@ctisystems.com.mx',
        subject,
        html
    });
}

/**
 * Plantilla simple compartida para correos de cuenta (recuperación, alertas de seguridad)
 */
function accountEmailLayout({ title, bodyHtml, buttonText, buttonUrl, footerNote }) {
    const button = buttonUrl
        ? `<div style="text-align:center;margin:28px 0;"><a href="${buttonUrl}" target="_blank" style="display:inline-block;background-color:#2349f1;color:#ffffff !important;text-decoration:none;font-size:15px;font-weight:600;padding:14px 32px;border-radius:8px;">${escapeHtml(buttonText)}</a></div>`
        : '';
    return `
<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;line-height:1.6;">
    <div style="width:100%;background-color:#f3f4f6;padding:40px 0;">
        <div style="max-width:600px;margin:0 auto;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
            <div style="background:linear-gradient(135deg,#1e3a8a 0%,#2349f1 100%);padding:30px;text-align:center;color:#ffffff;">
                <h1 style="margin:0;font-size:24px;font-weight:700;">CTI Systems</h1>
                <p style="margin:6px 0 0 0;font-size:14px;opacity:0.9;">${escapeHtml(title)}</p>
            </div>
            <div style="padding:32px;font-size:15px;color:#374151;">
                ${bodyHtml}
                ${button}
            </div>
            <div style="background-color:#f8fafc;padding:22px 32px;text-align:center;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
                <p style="margin:0 0 8px 0;">Atención a clientes: <a href="mailto:contacto@ctisystems.com.mx" style="color:#2349f1;text-decoration:none;">contacto@ctisystems.com.mx</a> • Tel: 222 239 9000</p>
                <p style="margin:0;font-size:11px;color:#9ca3af;">${escapeHtml(footerNote || '')}</p>
            </div>
        </div>
    </div>
</body>
</html>`;
}

/**
 * Envía el enlace para restablecer la contraseña
 */
export async function sendPasswordResetEmail({ email, name, resetUrl, expiresMinutes = 60 }) {
    if (!email || !resetUrl) return { success: false, error: 'DATOS_INCOMPLETOS' };
    const displayName = escapeHtml((name || '').trim() || 'cliente');
    const html = accountEmailLayout({
        title: 'Restablecer contraseña',
        bodyHtml: `
            <p style="font-size:18px;font-weight:700;color:#111827;margin:0 0 12px 0;">Hola, ${displayName}</p>
            <p>Recibimos una solicitud para restablecer la contraseña de tu cuenta <strong>${escapeHtml(email)}</strong>.</p>
            <p>Da clic en el botón para crear una contraseña nueva. El enlace vence en <strong>${Number(expiresMinutes)} minutos</strong> y solo se puede usar una vez.</p>`,
        buttonText: 'Crear nueva contraseña',
        buttonUrl: resetUrl,
        footerNote: 'Si no solicitaste este cambio, ignora este correo: tu contraseña actual sigue funcionando.'
    });
    return sendEmail({ to: email, subject: 'Restablece tu contraseña de CTI Systems', html });
}

/**
 * Alerta de seguridad: la contraseña de la cuenta cambió
 */
export async function sendPasswordChangedEmail({ email, name, via = 'perfil' }) {
    if (!email) return { success: false, error: 'NO_EMAIL' };
    const displayName = escapeHtml((name || '').trim() || 'cliente');
    const pageUrl = (process.env.NEXT_PUBLIC_PAGE_URL || 'https://ctisystems.com.mx').replace(/\/$/, '');
    const when = new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'long', timeStyle: 'short' });
    const viaText = via === 'recuperacion' ? 'con el enlace de recuperación de contraseña' : 'desde la sección Seguridad de tu perfil';
    const html = accountEmailLayout({
        title: 'Alerta de seguridad',
        bodyHtml: `
            <p style="font-size:18px;font-weight:700;color:#111827;margin:0 0 12px 0;">Hola, ${displayName}</p>
            <p>La contraseña de tu cuenta <strong>${escapeHtml(email)}</strong> se cambió el <strong>${escapeHtml(when)}</strong> (hora del centro de México), ${viaText}.</p>
            <div style="background-color:#fef2f2;border-left:4px solid #dc2626;padding:14px 16px;border-radius:6px;font-size:14px;color:#991b1b;margin-top:18px;">
                ¿No fuiste tú? Restablece tu contraseña de inmediato con el botón de abajo y escríbenos a contacto@ctisystems.com.mx.
            </div>`,
        buttonText: 'Restablecer contraseña',
        buttonUrl: `${pageUrl}/login/forgot-password`,
        footerNote: 'Te enviamos este aviso para proteger tu cuenta.'
    });
    return sendEmail({ to: email, subject: 'Alerta de seguridad: tu contraseña de CTI Systems cambió', html });
}
