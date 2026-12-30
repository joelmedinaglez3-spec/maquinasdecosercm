export type ServiceStage =
  | 'Solicitud recibida'
  | 'En revisión'
  | 'Servicio aceptado'
  | 'Servicio rechazado'
  | 'Diagnóstico'
  | 'Cotización enviada'
  | 'Esperando autorización del cliente'
  | 'Servicio autorizado'
  | 'Cita programada'
  | 'En proceso de atención'
  | 'Máquina recibida'
  | 'Atención en domicilio'
  | 'En reparación'
  | 'En pruebas'
  | 'Reparación terminada'
  | 'Pendiente de pago'
  | 'Lista para entregar'
  | 'Máquina entregada'
  | 'Garantía y conformidad acreditadas'
  | 'Servicio cerrado';

export const SERVICE_STAGES: ServiceStage[] = [
  'Solicitud recibida',
  'En revisión',
  'Servicio aceptado',
  'Servicio rechazado',
  'Diagnóstico',
  'Cotización enviada',
  'Esperando autorización del cliente',
  'Servicio autorizado',
  'Cita programada',
  'En proceso de atención',
  'Máquina recibida',
  'Atención en domicilio',
  'En reparación',
  'En pruebas',
  'Reparación terminada',
  'Pendiente de pago',
  'Lista para entregar',
  'Máquina entregada',
  'Garantía y conformidad acreditadas',
  'Servicio cerrado',
];

export type Modality = 'taller' | 'domicilio';
export type PaymentMethod = 'pendiente' | 'efectivo' | 'transferencia';
export type PaymentStatus = 'pendiente' | 'pagado';
export type PhotoCategory =
  | 'recibida'
  | 'estado_inicial'
  | 'diagnostico'
  | 'reparacion'
  | 'refacciones'
  | 'pruebas'
  | 'terminada'
  | 'entrega'
  | 'cliente';

export const PHOTO_CATEGORY_LABELS: Record<PhotoCategory, string> = {
  recibida: 'Máquina recibida',
  estado_inicial: 'Estado físico inicial',
  diagnostico: 'Diagnóstico',
  reparacion: 'Reparación',
  refacciones: 'Refacciones',
  pruebas: 'Pruebas',
  terminada: 'Máquina terminada',
  entrega: 'Entrega',
  cliente: 'Evidencia del cliente',
};

export interface WorkshopSettings {
  workshopName: string;
  adminWhatsapp?: string;
  phone?: string;
  address?: string;
  warrantyTerms?: string;
  urgentSurcharge: number;
  whatsappAutoEnabled?: boolean;
  notifyOnNewRequest?: boolean;
  notifyOnNewQuote?: boolean;
  notifyOnAppointment?: boolean;
  notifyOnQuoteAccepted?: boolean;
  notifyOnDelivery?: boolean;
  updatedAt: string;
}

export interface ClientProfile {
  id: string;
  ownerUid: string;
  name: string;
  phone: string;
  isPremium: boolean;
  premiumAcceptedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Machine {
  id: string;
  clientId: string;
  ownerUid: string;
  machineType: string;
  brand: string;
  model?: string;
  serialNumber?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceOrder {
  id: string;
  serviceNumber: number;
  clientId: string;
  ownerUid: string;
  clientName: string;
  clientPhone: string;
  machineId: string;
  machineType: string;
  machineBrand: string;
  machineModel?: string;
  faultDescription: string;
  requestedServiceType: string;
  modality: Modality;
  isUrgent: boolean;
  urgentSurcharge: number;
  status: ServiceStage;
  isRejected?: boolean;
  rejectionReason?: string;
  diagnosis?: string;
  quoteId?: string;
  repairCost?: number;
  partsCost?: number;
  laborCost?: number;
  totalCost?: number;
  paymentMethod?: PaymentMethod;
  paymentAmount?: number;
  paymentStatus?: PaymentStatus;
  paymentDate?: string;
  warrantyText?: string;
  warrantyAcceptedByClient?: boolean;
  conformityAcceptedAt?: string;
  conformityDocumentVersion?: string;
  conformityAcceptedByUid?: string;
  appointmentDate?: string;
  appointmentSlot?: string;
  appointmentConfirmed?: boolean;
  serviceAddress?: string;
  qrToken: string;
  qrTokenActive: boolean;
  deliveryDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceHistoryEntry {
  id: string;
  serviceId: string;
  ownerUid: string;
  fromStatus?: string;
  toStatus: string;
  note?: string;
  actorName?: string;
  actorRole: 'admin' | 'client' | 'system';
  createdAt: string;
}

export interface ServicePhoto {
  id: string;
  serviceId: string;
  ownerUid: string;
  category: PhotoCategory;
  storagePath: string;
  imageUrl: string;
  description?: string;
  visibleToClient: boolean;
  uploadedByRole: 'admin' | 'client';
  createdAt: string;
}

export type CatalogCategory = 'servicios' | 'traslado' | 'refacciones';

export interface CatalogItem {
  id: string;
  category: CatalogCategory;
  name: string;
  price: number;
  description?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteLineItem {
  id: string;
  category: CatalogCategory | 'mano_obra' | 'personalizado';
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface Quote {
  id: string;
  serviceId: string;
  serviceNumber: number;
  clientId: string;
  ownerUid: string;
  clientName?: string;
  clientPhone?: string;
  machineInfo?: string;
  items: QuoteLineItem[];
  servicesSubtotal?: number;
  travelSubtotal?: number;
  partsSubtotal?: number;
  laborCost?: number;
  urgentSurcharge?: number;
  total: number;
  notes?: string;
  conditions?: string;
  status: 'enviada' | 'aceptada' | 'rechazada';
  clientDecisionAt?: string;
  clientRejectionNote?: string;
  qrToken?: string;
  qrTokenActive?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BlockedSlot {
  id: string;
  date: string;
  timeSlot: string;
  reason?: string;
  createdByUid: string;
  createdAt: string;
}

export interface Appointment {
  id: string;
  serviceId: string;
  serviceNumber: number;
  clientId: string;
  ownerUid: string;
  date: string;
  timeSlot: string;
  isUrgent: boolean;
  status: 'solicitada' | 'confirmada' | 'cancelada' | 'completada';
  createdAt: string;
  updatedAt: string;
}

export interface SlotLock {
  id: string;
  date: string;
  timeSlot: string;
  active: boolean;
  ownerUid: string;
}

export interface Expense {
  id: string;
  serviceId?: string;
  category: 'refacciones' | 'insumos' | 'traslado' | 'operacion';
  description: string;
  amount: number;
  date: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  targetRole: 'admin' | 'client';
  targetUid: string;
  type: string;
  title: string;
  message: string;
  serviceId?: string;
  serviceNumber?: number;
  read: boolean;
  createdAt: string;
}

export type PdfDocumentType =
  | 'cotizacion'
  | 'orden_servicio'
  | 'comprobante_recepcion'
  | 'comprobante_entrega'
  | 'garantia'
  | 'conformidad'
  | 'reporte_historial';

export type BlogPostCategory =
  | 'equipo_venta'
  | 'servicio_oferta'
  | 'refaccion_oferta'
  | 'tip_taller';

export const BLOG_CATEGORY_LABELS: Record<BlogPostCategory, string> = {
  equipo_venta: 'Equipo en venta',
  servicio_oferta: 'Servicio en oferta',
  refaccion_oferta: 'Refacción en oferta',
  tip_taller: 'Tip del taller',
};

export type BlogMediaType = 'photo' | 'video';

export const BLOG_FIXED_AUTHOR = 'Hecho por talleres Medina' as const;

export interface BlogPost {
  id: string;
  title: string;
  category: BlogPostCategory;
  offerPrice?: string;
  description: string;
  mediaType: BlogMediaType;
  mediaStoragePath?: string;
  mediaUrl?: string;
  active: boolean;
  sortOrder: number;
  author: typeof BLOG_FIXED_AUTHOR;
}

export interface BlogLead {
  id: string;
  whatsapp: string;
  name?: string;
  source: 'landing' | 'client_portal' | 'blog';
  interestedPostTitle?: string;
  createdAt: string;
}

