import { ServiceOrder } from '../types';
import { buildSecurePortalUrl } from './pdfService';

export type WhatsappTemplateKey =
  | 'solicitud_recibida'
  | 'maquina_recibida'
  | 'servicio_aceptado'
  | 'servicio_rechazado'
  | 'cotizacion_disponible'
  | 'cotizacion_aceptada'
  | 'cita_confirmada'
  | 'tecnico_en_camino'
  | 'maquina_en_reparacion'
  | 'reparacion_terminada'
  | 'pago_pendiente'
  | 'maquina_lista_entregar'
  | 'garantia_conformidad';

export const WHATSAPP_TEMPLATE_LABELS: Record<WhatsappTemplateKey, string> = {
  solicitud_recibida: 'Solicitud recibida (en análisis)',
  maquina_recibida: 'Máquina recibida (en análisis)',
  servicio_aceptado: 'Servicio aceptado',
  servicio_rechazado: 'Servicio rechazado',
  cotizacion_disponible: 'Cotización disponible',
  cotizacion_aceptada: 'Cotización aceptada',
  cita_confirmada: 'Cita confirmada',
  tecnico_en_camino: 'Técnico en camino',
  maquina_en_reparacion: 'Máquina en reparación',
  reparacion_terminada: 'Reparación terminada',
  pago_pendiente: 'Pago pendiente',
  maquina_lista_entregar: 'Máquina lista para entregar',
  garantia_conformidad: 'Garantía y conformidad',
};

export function buildWhatsappMessage(
  template: WhatsappTemplateKey,
  service: ServiceOrder,
  extra?: { total?: number; reason?: string },
): string {
  const portalUrl = buildSecurePortalUrl(service);
  const header = `Hola ${service.clientName}, te saludamos de Máquinas de Coser CM – Talleres Medina (Servicio #${service.serviceNumber} · ${service.machineBrand} ${service.machineType}).`;

  const bodies: Record<WhatsappTemplateKey, string> = {
    solicitud_recibida: `Hemos recibido tu solicitud y estamos analizando la situación de tu máquina. En cuanto tengamos el diagnóstico te avisaremos por este medio. Seguimiento en tiempo real: ${portalUrl}`,
    maquina_recibida: `Confirmamos que ya recibimos tu máquina y estamos analizando la situación para darte un diagnóstico preciso y tu cotización. Consulta el avance en tiempo real aquí: ${portalUrl}`,
    servicio_aceptado: `Tu solicitud de servicio ha sido aceptada por nuestro equipo técnico. Consulta el seguimiento aquí: ${portalUrl}`,
    servicio_rechazado: `Lamentamos informarte que tu solicitud no pudo ser aceptada${extra?.reason ? `: ${extra.reason}` : '.'} Más detalles en: ${portalUrl}`,
    cotizacion_disponible: `Tu cotización ya está disponible${extra?.total ? ` por un total de $${extra.total.toFixed(2)} MXN` : ''}. Ingresa a tu portal para descargar el PDF y autorizar el servicio: ${portalUrl}`,
    cotizacion_aceptada: `Confirmamos que hemos recibido tu autorización de cotización. Iniciaremos la atención de tu máquina a la brevedad. Seguimiento: ${portalUrl}`,
    cita_confirmada: `Tu cita a domicilio ha sido confirmada para el ${service.appointmentDate || ''} a las ${service.appointmentSlot || ''} hrs. Detalles: ${portalUrl}`,
    tecnico_en_camino: `Nuestro técnico especializado va en camino a tu domicilio para atender tu máquina (${service.machineBrand}). Seguimiento: ${portalUrl}`,
    maquina_en_reparacion: `Tu máquina ya se encuentra en banco de reparación y pruebas técnicas. Consulta avances y fotografías autorizadas en: ${portalUrl}`,
    reparacion_terminada: `La reparación de tu máquina ha concluido satisfactoriamente. Puedes revisar el resumen en tu portal: ${portalUrl}`,
    pago_pendiente: `Tu servicio está listo y presenta un saldo pendiente${extra?.total ? ` de $${extra.total.toFixed(2)} MXN` : ''}. Consulta detalles en: ${portalUrl}`,
    maquina_lista_entregar: `Tu máquina está lista para entregar. Por favor revisa tu comprobante y acredita tu garantía y conformidad en: ${portalUrl}`,
    garantia_conformidad: `Gracias por acreditar tu garantía y conformidad en Talleres Medina. Tus documentos PDF y póliza permanecen disponibles en: ${portalUrl}`,
  };

  return `${header}\n\n${bodies[template]}`;
}

export function buildWaMeLink(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, '');
  const normalized = digits.length === 10 ? `52${digits}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export async function dispatchWhatsappMessage(params: {
  adminBearerToken: string | null;
  to: string;
  message: string;
}): Promise<{ sent: boolean; configured: boolean; messageId?: string; waMeUrl: string; detail: string }> {
  const waMeUrl = buildWaMeLink(params.to, params.message);

  if (params.adminBearerToken && !params.adminBearerToken.startsWith('local.')) {
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.adminBearerToken}`,
        },
        body: JSON.stringify({ to: params.to, message: params.message }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          sent: false,
          configured: false,
          waMeUrl,
          detail: 'Mensaje preparado. Haz clic en "Abrir WhatsApp" para enviarlo directamente.',
        };
      }
      const data = (await res.json()) as {
        configured?: boolean;
        sent?: boolean;
        messageId?: string;
        reason?: string;
        error?: string;
      };
      if (data.configured && data.sent) {
        return {
          sent: true,
          configured: true,
          messageId: data.messageId,
          waMeUrl,
          detail: 'Mensaje enviado automáticamente mediante WhatsApp Business Cloud API.',
        };
      }
      return {
        sent: false,
        configured: Boolean(data.configured),
        waMeUrl,
        detail: data.reason || data.error || 'Mensaje preparado para envío directo mediante WhatsApp.',
      };
    } catch {
      // Fallback to manual WhatsApp link
    }
  }

  return {
    sent: false,
    configured: false,
    waMeUrl,
    detail: 'Mensaje preparado. Haz clic en "Abrir WhatsApp" para enviarlo directamente.',
  };
}

export async function tryAutoNotifyClientReceived(
  service: ServiceOrder,
): Promise<{ sent: boolean; configured: boolean; waMeUrl: string }> {
  const message = buildWhatsappMessage('maquina_recibida', service);
  const waMeUrl = buildWaMeLink(service.clientPhone, message);
  try {
    const res = await fetch('/api/whatsapp/auto-notify-received', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: service.clientPhone,
        clientName: service.clientName,
        serviceNumber: service.serviceNumber,
        machineBrand: service.machineBrand,
        machineType: service.machineType,
        portalUrl: buildSecurePortalUrl(service),
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return { sent: false, configured: false, waMeUrl };
    }
    const data = (await res.json()) as { sent?: boolean; configured?: boolean };
    return { sent: Boolean(data.sent), configured: Boolean(data.configured), waMeUrl };
  } catch {
    return { sent: false, configured: false, waMeUrl };
  }
}

export async function tryNotifyAdminBlogLead(params: {
  whatsapp: string;
  name?: string;
  interestedPostTitle?: string;
}): Promise<{ sent: boolean; configured: boolean }> {
  try {
    const res = await fetch('/api/whatsapp/notify-admin-lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        whatsapp: params.whatsapp,
        name: params.name?.trim() || '',
        interestedPostTitle: params.interestedPostTitle?.trim() || '',
      }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      return { sent: false, configured: false };
    }
    const data = (await res.json()) as { sent?: boolean; configured?: boolean };
    return { sent: Boolean(data.sent), configured: Boolean(data.configured) };
  } catch {
    return { sent: false, configured: false };
  }
}

