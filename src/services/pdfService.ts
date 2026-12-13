import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { PdfDocumentType, Quote, ServiceHistoryEntry, ServiceOrder, WorkshopSettings } from '../types';

const LOGO_URL = '/assets/aistudio/IMG-20261212-WA9844_2d33eeac.jpg';

let cachedLogoDataUrl: string | null = null;

async function getLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl) return cachedLogoDataUrl;
  try {
    const res = await fetch(LOGO_URL);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        cachedLogoDataUrl = typeof reader.result === 'string' ? reader.result : null;
        resolve(cachedLogoDataUrl);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export function buildSecurePortalUrl(service: ServiceOrder): string {
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  return `${base}/?portal=clientes&service=${service.serviceNumber}&sid=${encodeURIComponent(service.id)}&token=${encodeURIComponent(service.qrToken)}`;
}

async function generateQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 240,
    margin: 1,
    color: { dark: '#0A0A0C', light: '#FFFFFF' },
  });
}

const DOC_TITLES: Record<PdfDocumentType, string> = {
  cotizacion: 'COTIZACIÓN OFICIAL DE SERVICIO',
  orden_servicio: 'ORDEN DE SERVICIO TÉCNICO',
  comprobante_recepcion: 'COMPROBANTE DE RECEPCIÓN DE MÁQUINA',
  comprobante_entrega: 'COMPROBANTE DE ENTREGA',
  garantia: 'PÓLIZA DE GARANTÍA DE REPARACIÓN',
  conformidad: 'ACTA DE CONFORMIDAD DEL CLIENTE',
  reporte_historial: 'REPORTE DE SERVICIO E HISTORIAL',
};

function formatCurrency(val?: number): string {
  return `$${(val ?? 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN`;
}

function formatDateEs(iso?: string): string {
  if (!iso) return new Date().toLocaleDateString('es-MX', { dateStyle: 'medium' });
  return new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
}

export async function generateServicePdf(params: {
  docType: PdfDocumentType;
  service: ServiceOrder;
  settings?: WorkshopSettings | null;
  quote?: Quote | null;
  history?: ServiceHistoryEntry[];
}): Promise<void> {
  const { docType, service, settings, quote, history = [] } = params;
  const pdf = new jsPDF({ unit: 'mm', format: 'letter' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = 16;
  let y = 14;

  const logoData = await getLogoDataUrl();
  const portalUrl = buildSecurePortalUrl(service);
  const qrData = await generateQrDataUrl(portalUrl);

  // Header Letterhead Band
  pdf.setFillColor(12, 12, 16);
  pdf.rect(0, 0, pageWidth, 34, 'F');
  pdf.setDrawColor(212, 175, 55);
  pdf.setLineWidth(0.7);
  pdf.line(0, 34, pageWidth, 34);

  if (logoData) {
    pdf.addImage(logoData, 'JPEG', margin, 5, 34, 24);
  }

  const textStartX = logoData ? margin + 39 : margin;
  pdf.setTextColor(212, 175, 55);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text('TALLERES MEDINA – MÁQUINAS DE COSER CM', textStartX, 13);

  pdf.setTextColor(225, 225, 230);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.text('Especialistas en reparación, mantenimiento y diagnóstico desde 1999', textStartX, 19);

  const contactLine = [
    settings?.phone || settings?.adminWhatsapp ? `Tel / WhatsApp: ${settings?.phone || settings?.adminWhatsapp}` : '',
    settings?.address ? settings.address : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (contactLine) {
    pdf.text(contactLine, textStartX, 24.5);
  }

  // Service Number Badge in Header
  pdf.setFillColor(212, 175, 55);
  pdf.roundedRect(pageWidth - margin - 42, 7, 42, 19, 2, 2, 'F');
  pdf.setTextColor(12, 12, 16);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.text('SERVICIO N.º', pageWidth - margin - 21, 13, { align: 'center' });
  pdf.setFontSize(14);
  pdf.text(`#${service.serviceNumber}`, pageWidth - margin - 21, 21.5, { align: 'center' });

  y = 43;

  // Document Title & Emission Date
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(DOC_TITLES[docType], margin, y);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`Fecha de emisión: ${formatDateEs()}`, pageWidth - margin, y, { align: 'right' });

  y += 7;
  pdf.setDrawColor(226, 232, 240);
  pdf.setLineWidth(0.3);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 7;

  // Client & Machine Two-Column Box
  pdf.setFillColor(248, 250, 252);
  pdf.roundedRect(margin, y, pageWidth - margin * 2, 30, 2, 2, 'FD');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(15, 23, 42);
  pdf.text('DATOS DEL CLIENTE', margin + 4, y + 6);
  pdf.text('DATOS DE LA MÁQUINA', pageWidth / 2 + 4, y + 6);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(51, 65, 85);
  pdf.text(`Nombre: ${service.clientName}`, margin + 4, y + 12);
  pdf.text(`Teléfono: ${service.clientPhone}`, margin + 4, y + 17.5);
  pdf.text(`Modalidad: ${service.modality === 'domicilio' ? 'Servicio a Domicilio' : 'Servicio en Taller'}`, margin + 4, y + 23);

  pdf.text(`Tipo: ${service.machineType}`, pageWidth / 2 + 4, y + 12);
  pdf.text(`Marca / Modelo: ${service.machineBrand}${service.machineModel ? ` ${service.machineModel}` : ''}`, pageWidth / 2 + 4, y + 17.5);
  pdf.text(`Estado actual: ${service.status}`, pageWidth / 2 + 4, y + 23);

  y += 37;

  // Urgent Banner if applicable
  if (service.isUrgent) {
    pdf.setFillColor(254, 242, 242);
    pdf.setDrawColor(220, 38, 38);
    pdf.roundedRect(margin, y, pageWidth - margin * 2, 10, 1.5, 1.5, 'FD');
    pdf.setTextColor(185, 28, 28);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(
      `SERVICIO URGENTE MISMO DÍA — Recargo aplicado: ${formatCurrency(service.urgentSurcharge || 200)}`,
      margin + 4,
      y + 6.5,
    );
    y += 14;
  }

  // Work Description & Diagnosis
  pdf.setTextColor(15, 23, 42);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.text('DESCRIPCIÓN DEL TRABAJO / FALLA REPORTADA', margin, y);
  y += 5;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(51, 65, 85);
  const faultLines = pdf.splitTextToSize(
    `Servicio solicitado: ${service.requestedServiceType}. Falla: ${service.faultDescription}`,
    pageWidth - margin * 2,
  );
  pdf.text(faultLines, margin, y);
  y += faultLines.length * 4.8 + 4;

  if (service.diagnosis) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text('DIAGNÓSTICO TÉCNICO', margin, y);
    y += 5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(51, 65, 85);
    const diagLines = pdf.splitTextToSize(service.diagnosis, pageWidth - margin * 2);
    pdf.text(diagLines, margin, y);
    y += diagLines.length * 4.8 + 5;
  }

  if (service.appointmentDate && service.appointmentSlot) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(
      `Cita a domicilio: ${service.appointmentDate} a las ${service.appointmentSlot} hrs (${service.appointmentConfirmed ? 'Confirmada' : 'Sujeta a confirmación del técnico'})`,
      margin,
      y,
    );
    y += 7;
  }

  // Concepts & Prices Table (for Quote, Order, Delivery, History)
  if (quote && quote.items.length > 0) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text('CONCEPTOS Y PRECIOS', margin, y);
    y += 4;

    pdf.setFillColor(15, 23, 42);
    pdf.rect(margin, y, pageWidth - margin * 2, 7, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(8.5);
    pdf.text('Concepto', margin + 3, y + 4.8);
    pdf.text('Cat.', margin + 102, y + 4.8);
    pdf.text('Cant.', margin + 128, y + 4.8);
    pdf.text('P. Unit.', margin + 146, y + 4.8);
    pdf.text('Subtotal', pageWidth - margin - 3, y + 4.8, { align: 'right' });
    y += 7;

    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(30, 41, 59);
    for (const item of quote.items) {
      if (y > 235) {
        pdf.addPage();
        y = 20;
      }
      pdf.setDrawColor(226, 232, 240);
      pdf.line(margin, y + 6.5, pageWidth - margin, y + 6.5);
      pdf.text(item.name.slice(0, 52), margin + 3, y + 4.5);
      pdf.text(item.category, margin + 102, y + 4.5);
      pdf.text(String(item.quantity), margin + 131, y + 4.5);
      pdf.text(`$${item.unitPrice.toFixed(2)}`, margin + 146, y + 4.5);
      pdf.text(`$${item.subtotal.toFixed(2)}`, pageWidth - margin - 3, y + 4.5, { align: 'right' });
      y += 7;
    }

    if (quote.laborCost && quote.laborCost > 0) {
      pdf.text('Mano de obra especializada', margin + 3, y + 4.5);
      pdf.text(`$${quote.laborCost.toFixed(2)}`, pageWidth - margin - 3, y + 4.5, { align: 'right' });
      y += 7;
    }

    if (quote.urgentSurcharge && quote.urgentSurcharge > 0) {
      pdf.setTextColor(185, 28, 28);
      pdf.text('Recargo por servicio urgente mismo día', margin + 3, y + 4.5);
      pdf.text(`$${quote.urgentSurcharge.toFixed(2)}`, pageWidth - margin - 3, y + 4.5, { align: 'right' });
      y += 7;
    }

    y += 2;
    pdf.setFillColor(248, 250, 252);
    pdf.rect(pageWidth - margin - 72, y, 72, 10, 'FD');
    pdf.setTextColor(15, 23, 42);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(11);
    pdf.text(`TOTAL: ${formatCurrency(quote.total)}`, pageWidth - margin - 4, y + 6.8, { align: 'right' });
    y += 15;
  } else if (typeof service.totalCost === 'number' || service.isUrgent) {
    const computedTotal =
      service.totalCost ??
      (service.repairCost || 0) + (service.partsCost || 0) + (service.laborCost || 0) + (service.isUrgent ? 200 : 0);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(`Importe estimado / total: ${formatCurrency(computedTotal)}`, margin, y);
    y += 8;
  }

  // Payment details
  if (service.paymentStatus === 'pagado' || (service.paymentAmount && service.paymentAmount > 0)) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(21, 128, 61);
    pdf.text(
      `Pago registrado: ${formatCurrency(service.paymentAmount)} · Forma de pago: ${service.paymentMethod || 'N/A'} · Estado: ${service.paymentStatus || 'pagado'}`,
      margin,
      y,
    );
    y += 7;
  }

  // History Timeline if Reporte e Historial
  if (docType === 'reporte_historial' && history.length > 0) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(15, 23, 42);
    pdf.text('HISTORIAL DE MOVIMIENTOS', margin, y);
    y += 5;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(51, 65, 85);
    for (const entry of history.slice(0, 12)) {
      if (y > 240) {
        pdf.addPage();
        y = 20;
      }
      pdf.text(`• ${formatDateEs(entry.createdAt)} — ${entry.toStatus}${entry.note ? `: ${entry.note}` : ''}`, margin, y);
      y += 4.5;
    }
    y += 4;
  }

  // Warranty & Conformity Section
  const conditionsText =
    service.warrantyText ||
    quote?.conditions ||
    settings?.warrantyTerms ||
    'Garantía de 30 días naturales sobre mano de obra y refacciones instaladas por Talleres Medina.';

  if (y > 215) {
    pdf.addPage();
    y = 20;
  }

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9.5);
  pdf.setTextColor(15, 23, 42);
  pdf.text('CONDICIONES APLICABLES Y GARANTÍA', margin, y);
  y += 4.5;

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(71, 85, 105);
  const condLines = pdf.splitTextToSize(conditionsText, pageWidth - margin * 2 - 36);
  pdf.text(condLines, margin, y);

  if (service.warrantyAcceptedByClient && service.conformityAcceptedAt) {
    const confY = y + condLines.length * 4 + 4;
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(21, 128, 61);
    pdf.text(
      `Conformidad acreditada digitalmente por el cliente el ${formatDateEs(service.conformityAcceptedAt)} (Versión ${service.conformityDocumentVersion || 'v1.0'}).`,
      margin,
      confY,
    );
  }

  // Embedded QR Code at bottom right
  const qrSize = 28;
  const qrX = pageWidth - margin - qrSize;
  const qrY = 235;
  pdf.addImage(qrData, 'PNG', qrX, qrY, qrSize, qrSize);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7.5);
  pdf.setTextColor(71, 85, 105);
  pdf.text(`Seguimiento seguro #${service.serviceNumber}`, qrX + qrSize / 2, qrY + qrSize + 4, { align: 'center' });

  // Footer
  pdf.setDrawColor(226, 232, 240);
  pdf.line(margin, 268, pageWidth - margin, 268);
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Máquinas de Coser CM – Talleres Medina · Tu máquina está en manos de especialistas.', margin, 273);

  pdf.save(`${docType}_servicio_${service.serviceNumber}.pdf`);
}

export async function exportStatsReportPdf(params: {
  dateFrom: string;
  dateTo: string;
  metrics: {
    totalRequests: number;
    activeJobs: number;
    pendingJobs: number;
    urgentJobs: number;
    rejectedJobs: number;
    finishedJobs: number;
    deliveredJobs: number;
    pendingQuotes: number;
    acceptedQuotes: number;
    revenue: number;
    expensesTotal: number;
    partsTotal: number;
    laborTotal: number;
  };
  settings?: WorkshopSettings | null;
}): Promise<void> {
  const { dateFrom, dateTo, metrics } = params;
  const pdf = new jsPDF({ unit: 'mm', format: 'letter' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const margin = 16;

  const logoData = await getLogoDataUrl();
  pdf.setFillColor(12, 12, 16);
  pdf.rect(0, 0, pageWidth, 32, 'F');
  if (logoData) {
    pdf.addImage(logoData, 'JPEG', margin, 4, 32, 22);
  }
  pdf.setTextColor(212, 175, 55);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text('TALLERES MEDINA – REPORTE EJECUTIVO DE ESTADÍSTICAS', logoData ? margin + 38 : margin, 14);
  pdf.setTextColor(225, 225, 230);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(`Periodo: ${dateFrom || 'Inicio'} al ${dateTo || 'Actualidad'}`, logoData ? margin + 38 : margin, 21);

  let y = 44;
  const rows: Array<[string, string]> = [
    ['Solicitudes recibidas', String(metrics.totalRequests)],
    ['Trabajos activos', String(metrics.activeJobs)],
    ['Trabajos pendientes', String(metrics.pendingJobs)],
    ['Trabajos urgentes', String(metrics.urgentJobs)],
    ['Solicitudes rechazadas', String(metrics.rejectedJobs)],
    ['Reparaciones terminadas', String(metrics.finishedJobs)],
    ['Máquinas entregadas', String(metrics.deliveredJobs)],
    ['Cotizaciones pendientes', String(metrics.pendingQuotes)],
    ['Cotizaciones aceptadas', String(metrics.acceptedQuotes)],
    ['Ingresos registrados', formatCurrency(metrics.revenue)],
    ['Gastos registrados (privado)', formatCurrency(metrics.expensesTotal)],
    ['Total refacciones cotizadas/cobradas', formatCurrency(metrics.partsTotal)],
    ['Total mano de obra', formatCurrency(metrics.laborTotal)],
    ['Balance neto estimado', formatCurrency(metrics.revenue - metrics.expensesTotal)],
  ];

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(15, 23, 42);
  pdf.text('INDICADORES OPERATIVOS Y FINANCIEROS', margin, y);
  y += 6;

  rows.forEach(([label, value], idx) => {
    if (idx % 2 === 0) {
      pdf.setFillColor(248, 250, 252);
      pdf.rect(margin, y, pageWidth - margin * 2, 9, 'F');
    }
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9.5);
    pdf.setTextColor(30, 41, 59);
    pdf.text(label, margin + 4, y + 6);
    pdf.setFont('helvetica', 'bold');
    pdf.text(value, pageWidth - margin - 4, y + 6, { align: 'right' });
    y += 9;
  });

  pdf.save(`reporte_talleres_medina_${dateFrom || 'general'}.pdf`);
}
