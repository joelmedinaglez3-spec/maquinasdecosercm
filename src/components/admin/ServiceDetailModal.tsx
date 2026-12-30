import React, { useEffect, useState } from 'react';
import {
  collection,
  db,
  handleFirestoreError,
  onSnapshot,
  OperationType,
  orderBy,
  query,
} from '../../services/localDb';
import QRCode from 'qrcode';
import {
  Camera,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileText,
  ImagePlus,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteServicePhoto,
  togglePhotoVisibility,
  updateServiceOrderAdmin,
  uploadServicePhoto,
} from '../../services/firestoreService';
import { buildSecurePortalUrl, generateServicePdf } from '../../services/pdfService';
import {
  buildWhatsappMessage,
  dispatchWhatsappMessage,
  WHATSAPP_TEMPLATE_LABELS,
  WhatsappTemplateKey,
} from '../../services/whatsappService';
import {
  PHOTO_CATEGORY_LABELS,
  PaymentMethod,
  PaymentStatus,
  PdfDocumentType,
  PhotoCategory,
  Quote,
  SERVICE_STAGES,
  ServiceHistoryEntry,
  ServiceOrder,
  ServicePhoto,
  ServiceStage,
  WorkshopSettings,
} from '../../types';
import { generateSecureToken } from '../../utils/scheduling';

interface ServiceDetailModalProps {
  service: ServiceOrder;
  quote: Quote | null;
  settings: WorkshopSettings | null;
  adminBearerToken: string | null;
  onClose: () => void;
  onRequestDeleteService: (service: ServiceOrder) => void;
}

const PDF_OPTIONS: Array<{ type: PdfDocumentType; label: string }> = [
  { type: 'orden_servicio', label: 'Orden de servicio' },
  { type: 'comprobante_recepcion', label: 'Comprobante recepción' },
  { type: 'cotizacion', label: 'Cotización PDF' },
  { type: 'comprobante_entrega', label: 'Comprobante entrega' },
  { type: 'garantia', label: 'Garantía de reparación' },
  { type: 'conformidad', label: 'Conformidad cliente' },
  { type: 'reporte_historial', label: 'Reporte e historial' },
];

export const ServiceDetailModal: React.FC<ServiceDetailModalProps> = ({
  service,
  quote,
  settings,
  adminBearerToken,
  onClose,
  onRequestDeleteService,
}) => {
  const [history, setHistory] = useState<ServiceHistoryEntry[]>([]);
  const [photos, setPhotos] = useState<ServicePhoto[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const [status, setStatus] = useState<ServiceStage>(service.status);
  const [statusNote, setStatusNote] = useState('');
  const [diagnosis, setDiagnosis] = useState(service.diagnosis || '');
  const [partsCost, setPartsCost] = useState(String(service.partsCost ?? 0));
  const [laborCost, setLaborCost] = useState(String(service.laborCost ?? 0));
  const [repairCost, setRepairCost] = useState(String(service.repairCost ?? 0));
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(service.paymentMethod || 'pendiente');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(service.paymentStatus || 'pendiente');
  const [paymentAmount, setPaymentAmount] = useState(String(service.paymentAmount ?? service.totalCost ?? 0));
  const [warrantyText, setWarrantyText] = useState(service.warrantyText || settings?.warrantyTerms || '');
  const [rejectionReason, setRejectionReason] = useState(service.rejectionReason || '');
  const [showRejectBox, setShowRejectBox] = useState(false);

  // Photo upload state
  const [photoCategory, setPhotoCategory] = useState<PhotoCategory>('diagnostico');
  const [photoDesc, setPhotoDesc] = useState('');
  const [photoVisible, setPhotoVisible] = useState(true);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // WhatsApp composer state
  const [waTemplate, setWaTemplate] = useState<WhatsappTemplateKey>('solicitud_recibida');
  const [waText, setWaText] = useState('');
  const [waFeedback, setWaFeedback] = useState<{ detail: string; waMeUrl: string; sent: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setStatus(service.status);
    setDiagnosis(service.diagnosis || '');
    setPartsCost(String(service.partsCost ?? 0));
    setLaborCost(String(service.laborCost ?? 0));
    setRepairCost(String(service.repairCost ?? 0));
    setPaymentMethod(service.paymentMethod || 'pendiente');
    setPaymentStatus(service.paymentStatus || 'pendiente');
    setPaymentAmount(String(service.paymentAmount ?? service.totalCost ?? 0));
    setWaText(buildWhatsappMessage(waTemplate, service, { total: quote?.total || service.totalCost }));
  }, [service, quote, waTemplate]);

  useEffect(() => {
    const portalUrl = buildSecurePortalUrl(service);
    QRCode.toDataURL(portalUrl, { width: 220, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [service]);

  useEffect(() => {
    const histPath = `services/${service.id}/history`;
    const qHist = query(collection(db, histPath), orderBy('createdAt', 'desc'));
    const unsubHist = onSnapshot(
      qHist,
      (snap) => setHistory(snap.docs.map((d) => d.data() as ServiceHistoryEntry)),
      (err) => handleFirestoreError(err, OperationType.LIST, histPath),
    );

    const phPath = `services/${service.id}/photos`;
    const qPhotos = query(collection(db, phPath), orderBy('createdAt', 'desc'));
    const unsubPhotos = onSnapshot(
      qPhotos,
      (snap) => setPhotos(snap.docs.map((d) => d.data() as ServicePhoto)),
      (err) => handleFirestoreError(err, OperationType.LIST, phPath),
    );

    return () => {
      unsubHist();
      unsubPhotos();
    };
  }, [service.id]);

  const handleSaveDetails = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const pCost = Number(partsCost) || 0;
      const lCost = Number(laborCost) || 0;
      const rCost = Number(repairCost) || 0;
      const surcharge = service.isUrgent ? service.urgentSurcharge || 200 : 0;
      const total = pCost + lCost + rCost + surcharge;

      const updates: Partial<ServiceOrder> = {
        status,
        diagnosis: diagnosis.trim(),
        partsCost: pCost,
        laborCost: lCost,
        repairCost: rCost,
        totalCost: total,
        paymentMethod,
        paymentStatus,
        paymentAmount: Number(paymentAmount) || 0,
        warrantyText: warrantyText.trim(),
      };

      if (paymentStatus === 'pagado' && !service.paymentDate) {
        updates.paymentDate = new Date().toISOString();
      }
      if (status === 'Máquina entregada' && !service.deliveryDate) {
        updates.deliveryDate = new Date().toISOString();
      }

      await updateServiceOrderAdmin(service, updates, statusNote.trim() || `Actualización de expediente (#${service.serviceNumber}).`);
      setStatusNote('');

      const autoStages = new Set<ServiceStage>(['Máquina recibida', 'Solicitud recibida', 'En revisión']);
      if (status !== service.status && autoStages.has(status)) {
        const updatedSnapshot: ServiceOrder = { ...service, ...updates };
        const msg = buildWhatsappMessage('maquina_recibida', updatedSnapshot, { total });
        setWaTemplate('maquina_recibida');
        setWaText(msg);
        const result = await dispatchWhatsappMessage({
          adminBearerToken,
          to: service.clientPhone,
          message: msg,
        });
        setWaFeedback({ detail: result.detail, waMeUrl: result.waMeUrl, sent: result.sent });
        setFeedback(
          result.sent
            ? 'Cambios guardados y WhatsApp enviado automáticamente al cliente (máquina recibida y en análisis).'
            : 'Cambios guardados y WhatsApp preparado para confirmar que recibiste la máquina y la estás analizando.',
        );
      } else {
        setFeedback('Cambios guardados y reflejados en tiempo real en el portal del cliente.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRejectService = async () => {
    if (!rejectionReason.trim()) return;
    setSaving(true);
    try {
      await updateServiceOrderAdmin(
        service,
        {
          status: 'Servicio rechazado',
          isRejected: true,
          rejectionReason: rejectionReason.trim(),
        },
        `Solicitud rechazada: ${rejectionReason.trim()}`,
      );
      setShowRejectBox(false);
      setFeedback('Solicitud rechazada y cliente notificado.');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    try {
      await uploadServicePhoto({
        service,
        file,
        category: photoCategory,
        description: photoDesc,
        visibleToClient: photoVisible,
        uploadedByRole: 'admin',
      });
      setPhotoDesc('');
      e.target.value = '';
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSendWhatsapp = async () => {
    const result = await dispatchWhatsappMessage({
      adminBearerToken,
      to: service.clientPhone,
      message: waText,
    });
    setWaFeedback({ detail: result.detail, waMeUrl: result.waMeUrl, sent: result.sent });
  };

  const handleRegenerateQr = async () => {
    await updateServiceOrderAdmin(
      service,
      { qrToken: generateSecureToken(24), qrTokenActive: true },
      'Enlace QR regenerado por el administrador.',
    );
  };

  const handleToggleQrActive = async () => {
    await updateServiceOrderAdmin(
      service,
      { qrTokenActive: !service.qrTokenActive },
      !service.qrTokenActive ? 'Acceso QR activado.' : 'Acceso QR revocado temporalmente.',
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6 overflow-y-auto">
      <div className="w-full max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white border border-neutral-200 text-neutral-900 shadow-2xl">
        {/* Sticky Modal Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-neutral-200 bg-white px-6 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-lg font-bold text-neutral-950 tabular-nums">
              Servicio #{service.serviceNumber}
            </span>
            {service.isUrgent && (
              <span className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 px-2.5 py-0.5 rounded-md">
                URGENTE (+$200 MXN)
              </span>
            )}
            <span className="text-xs text-neutral-500">
              {service.clientName} · {service.clientPhone}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-8">
          {feedback && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {feedback}
            </div>
          )}

          {/* Section 1: Summary & Stage Control */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              <div className="rounded-xl border border-neutral-200 p-4 space-y-2">
                <p className="text-xs font-semibold text-neutral-500">MÁQUINA Y FALLA REPORTADA</p>
                <p className="text-sm font-semibold text-neutral-950">
                  {service.machineType} · {service.machineBrand} {service.machineModel || ''}
                </p>
                <p className="text-sm text-neutral-700">
                  <strong>Servicio:</strong> {service.requestedServiceType} ({service.modality === 'domicilio' ? 'A domicilio' : 'En taller'})
                </p>
                <p className="text-sm text-neutral-700">
                  <strong>Falla:</strong> {service.faultDescription}
                </p>
                {service.appointmentDate && (
                  <p className="text-sm text-neutral-800 pt-1">
                    <strong>Cita solicitada:</strong> {service.appointmentDate} · {service.appointmentSlot} hrs{' '}
                    <span className={service.appointmentConfirmed ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                      ({service.appointmentConfirmed ? 'Confirmada' : 'Pendiente confirmar'})
                    </span>
                  </p>
                )}
                {service.modality === 'domicilio' && service.serviceAddress && (
                  <p className="text-sm text-neutral-800">
                    <strong>Domicilio:</strong> {service.serviceAddress}
                  </p>
                )}
              </div>

              {/* Stage Selector & Diagnosis */}
              <div className="rounded-xl border border-neutral-200 p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Etapa actual del flujo</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as ServiceStage)}
                      className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900"
                    >
                      {SERVICE_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Nota de movimiento (opcional)</label>
                    <input
                      type="text"
                      value={statusNote}
                      onChange={(e) => setStatusNote(e.target.value)}
                      placeholder="Ej. Se ajustó tiempo del cangrejo"
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">Diagnóstico técnico</label>
                  <textarea
                    rows={3}
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    placeholder="Describe el diagnóstico técnico para el expediente y el cliente..."
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Servicios ($)</label>
                    <input
                      type="number"
                      min={0}
                      value={repairCost}
                      onChange={(e) => setRepairCost(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Refacciones ($)</label>
                    <input
                      type="number"
                      min={0}
                      value={partsCost}
                      onChange={(e) => setPartsCost(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Mano de obra ($)</label>
                    <input
                      type="number"
                      min={0}
                      value={laborCost}
                      onChange={(e) => setLaborCost(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Recargo urgente</label>
                    <div className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-sm font-mono tabular-nums">
                      ${service.isUrgent ? service.urgentSurcharge || 200 : 0}
                    </div>
                  </div>
                </div>

                {/* Payment & Warranty */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-neutral-100">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Forma de pago</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    >
                      <option value="pendiente">Por definir</option>
                      <option value="efectivo">Efectivo</option>
                      <option value="transferencia">Transferencia bancaria</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Estado del pago</label>
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    >
                      <option value="pendiente">Pendiente</option>
                      <option value="pagado">Pagado</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Importe cobrado ($)</label>
                    <input
                      type="number"
                      min={0}
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">Condiciones de garantía</label>
                  <textarea
                    rows={2}
                    value={warrantyText}
                    onChange={(e) => setWarrantyText(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveDetails()}
                      className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {saving ? 'Guardando...' : 'Guardar actualización'}
                    </button>
                    {service.modality === 'domicilio' && !service.appointmentConfirmed && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateServiceOrderAdmin(
                            service,
                            { appointmentConfirmed: true, status: 'Cita programada' },
                            `Cita a domicilio confirmada (${service.appointmentDate} ${service.appointmentSlot}).`,
                          )
                        }
                        className="rounded-lg border border-emerald-600 px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50"
                      >
                        Confirmar cita
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowRejectBox((v) => !v)}
                      className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
                    >
                      Rechazar solicitud
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRequestDeleteService(service)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar registro
                  </button>
                </div>

                {showRejectBox && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
                    <label className="block text-xs font-semibold text-red-800">Motivo del rechazo (se notificará al cliente)</label>
                    <input
                      type="text"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Ej. Modelo descontinuado sin refacciones o fuera de cobertura"
                      className="w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => void handleRejectService()}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      Confirmar rechazo y notificar
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: QR & 7 PDFs */}
            <div className="space-y-4">
              <div className="rounded-xl border border-neutral-200 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-800">
                    <QrCode className="w-4 h-4" />
                    CÓDIGO QR SEGURO
                  </span>
                  <span className={`text-xs font-semibold ${service.qrTokenActive ? 'text-emerald-700' : 'text-red-700'}`}>
                    {service.qrTokenActive ? 'Activo' : 'Revocado'}
                  </span>
                </div>
                {qrDataUrl && (
                  <img src={qrDataUrl} alt={`QR Servicio #${service.serviceNumber}`} className="mx-auto h-36 w-36 rounded-lg border border-neutral-200" />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleQrActive()}
                    className="flex-1 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-50"
                  >
                    {service.qrTokenActive ? 'Revocar QR' : 'Activar QR'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRegenerateQr()}
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Regenerar
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-neutral-200 p-4 space-y-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-neutral-800">
                  <FileText className="w-4 h-4" />
                  DOCUMENTOS PDF OFICIALES
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {PDF_OPTIONS.map((opt) => (
                    <button
                      key={opt.type}
                      type="button"
                      onClick={() =>
                        void generateServicePdf({
                          docType: opt.type,
                          service,
                          settings,
                          quote,
                          history,
                        })
                      }
                      className="flex items-center justify-between rounded-lg border border-neutral-200 px-3 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
                    >
                      <span>{opt.label}</span>
                      <Download className="w-3.5 h-3.5 text-neutral-500" />
                    </button>
                  ))}
                </div>
              </div>

              {service.warrantyAcceptedByClient && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
                  <p className="font-bold">Conformidad acreditada</p>
                  <p>Fecha: {service.conformityAcceptedAt ? new Date(service.conformityAcceptedAt).toLocaleString('es-MX') : ''}</p>
                  <p>Versión: {service.conformityDocumentVersion || 'v1.0'}</p>
                </div>
              )}
            </div>
          </div>

          {/* Section 2: Photographic Evidence */}
          <div className="rounded-xl border border-neutral-200 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-neutral-950">Evidencias fotográficas</h3>
                <p className="text-xs text-neutral-500">
                  El cliente solamente puede ver las fotografías marcadas como autorizadas.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end bg-neutral-50 p-3 rounded-lg border border-neutral-200">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 mb-1">Etapa / Tipo</label>
                <select
                  value={photoCategory}
                  onChange={(e) => setPhotoCategory(e.target.value as PhotoCategory)}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs"
                >
                  {Object.entries(PHOTO_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-neutral-700 mb-1">Descripción de la fotografía</label>
                <input
                  type="text"
                  value={photoDesc}
                  onChange={(e) => setPhotoDesc(e.target.value)}
                  placeholder="Ej. Limpieza de garfio y cambio de cuchilla"
                  className="w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-2 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-neutral-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={photoVisible}
                    onChange={(e) => setPhotoVisible(e.target.checked)}
                    className="rounded border-neutral-300"
                  />
                  Visible cliente
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-2 text-xs font-semibold text-white cursor-pointer hover:bg-neutral-800">
                  <Camera className="w-3.5 h-3.5" />
                  Cámara
                  <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handlePhotoUpload(e)} />
                </label>
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-800 cursor-pointer hover:bg-neutral-100">
                  <ImagePlus className="w-3.5 h-3.5" />
                  {uploadingPhoto ? 'Subiendo...' : 'Galería'}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => void handlePhotoUpload(e)} />
                </label>
              </div>
            </div>

            {photos.length === 0 ? (
              <p className="text-xs text-neutral-500">Sin fotografías registradas aún.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {photos.map((ph) => (
                  <div key={ph.id} className="rounded-lg border border-neutral-200 overflow-hidden bg-white flex flex-col justify-between">
                    <img src={ph.imageUrl} alt={ph.description || ph.category} className="h-32 w-full object-cover" />
                    <div className="p-2.5 space-y-1.5">
                      <p className="text-xs font-bold text-neutral-900">{PHOTO_CATEGORY_LABELS[ph.category]}</p>
                      {ph.description && <p className="text-xs text-neutral-600 line-clamp-2">{ph.description}</p>}
                      <p className="text-[11px] text-neutral-400">{new Date(ph.createdAt).toLocaleDateString('es-MX')}</p>
                      <div className="flex items-center justify-between pt-1">
                        <button
                          type="button"
                          onClick={() => void togglePhotoVisibility(service.id, ph.id, !ph.visibleToClient)}
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                            ph.visibleToClient ? 'text-emerald-700' : 'text-neutral-500'
                          }`}
                        >
                          {ph.visibleToClient ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                          {ph.visibleToClient ? 'Autorizada' : 'Oculta'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteServicePhoto(service.id, ph)}
                          className="text-red-600 hover:text-red-800"
                          title="Eliminar fotografía"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 3: WhatsApp Communication & History */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-neutral-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-neutral-950 inline-flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                  Comunicación por WhatsApp al Cliente
                </h3>
              </div>
              <select
                value={waTemplate}
                onChange={(e) => setWaTemplate(e.target.value as WhatsappTemplateKey)}
                className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-xs font-medium"
              >
                {Object.entries(WHATSAPP_TEMPLATE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
              <textarea
                rows={4}
                value={waText}
                onChange={(e) => setWaText(e.target.value)}
                className="w-full rounded-lg border border-neutral-300 p-2.5 text-xs leading-relaxed"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSendWhatsapp()}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Preparar / Enviar WhatsApp
                </button>
                {waFeedback && (
                  <a
                    href={waFeedback.waMeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-emerald-600 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                  >
                    Abrir WhatsApp manualmente
                  </a>
                )}
              </div>
              {waFeedback && (
                <p className={`text-xs ${waFeedback.sent ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {waFeedback.detail}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-neutral-200 p-4 space-y-3">
              <h3 className="text-sm font-bold text-neutral-950">Historial de movimientos</h3>
              <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                {history.length === 0 ? (
                  <p className="text-xs text-neutral-500">Sin movimientos registrados.</p>
                ) : (
                  history.map((h) => (
                    <div key={h.id} className="border-b border-neutral-100 pb-2 text-xs">
                      <div className="flex items-center justify-between font-semibold text-neutral-900">
                        <span>{h.toStatus}</span>
                        <span className="font-mono text-[11px] text-neutral-500">
                          {new Date(h.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}
                        </span>
                      </div>
                      {h.note && <p className="text-neutral-600 mt-0.5">{h.note}</p>}
                      <p className="text-[11px] text-neutral-400">Por: {h.actorName || h.actorRole}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {service.isRejected && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-start gap-2.5 text-sm text-red-800">
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Servicio rechazado</p>
                <p>{service.rejectionReason}</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
