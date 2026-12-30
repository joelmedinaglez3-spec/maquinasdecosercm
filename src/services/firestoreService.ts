import {
  collection,
  db,
  deleteDoc,
  deleteLocalMediaBlob,
  deleteLocalPhotoBlob,
  doc,
  getDocs,
  handleFirestoreError,
  limit,
  OperationType,
  query,
  runTransaction,
  saveLocalMediaBlob,
  saveLocalPhotoBlob,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from './localDb';
import {
  Appointment,
  BlockedSlot,
  BLOG_FIXED_AUTHOR,
  BlogLead,
  BlogMediaType,
  BlogPost,
  BlogPostCategory,
  CatalogCategory,
  CatalogItem,
  ClientProfile,
  Expense,
  Machine,
  Modality,
  PhotoCategory,
  Quote,
  QuoteLineItem,
  ServiceHistoryEntry,
  ServiceOrder,
  ServicePhoto,
  ServiceStage,
  WorkshopSettings,
} from '../types';
import { generateSecureToken, makeSlotLockId } from '../utils/scheduling';

export const DEFAULT_WARRANTY_TERMS =
  'Garantía de 30 días naturales sobre la mano de obra y refacciones instaladas por Máquinas de Coser CM – Talleres Medina, contados a partir de la fecha de entrega. No aplica por mal uso, variaciones eléctricas o intervención de terceros.';

export async function upsertWorkshopSettings(settings: Partial<WorkshopSettings>): Promise<void> {
  const path = 'workshopSettings/main';
  try {
    const now = new Date().toISOString();
    await setDoc(
      doc(db, 'workshopSettings', 'main'),
      {
        workshopName: settings.workshopName || 'Máquinas de Coser CM – Talleres Medina',
        adminWhatsapp: settings.adminWhatsapp || '',
        phone: settings.phone || '',
        address: settings.address || '',
        warrantyTerms: settings.warrantyTerms || DEFAULT_WARRANTY_TERMS,
        urgentSurcharge: typeof settings.urgentSurcharge === 'number' ? settings.urgentSurcharge : 200,
        whatsappAutoEnabled: Boolean(settings.whatsappAutoEnabled),
        notifyOnNewRequest: settings.notifyOnNewRequest ?? true,
        notifyOnNewQuote: settings.notifyOnNewQuote ?? true,
        notifyOnAppointment: settings.notifyOnAppointment ?? true,
        notifyOnQuoteAccepted: settings.notifyOnQuoteAccepted ?? true,
        notifyOnDelivery: settings.notifyOnDelivery ?? true,
        updatedAt: now,
      },
      { merge: true },
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function saveClientProfile(input: {
  id?: string;
  ownerUid: string;
  name: string;
  phone: string;
  isPremium: boolean;
  notes?: string;
}): Promise<ClientProfile> {
  const id = input.id || input.ownerUid;
  const path = `clients/${id}`;
  const now = new Date().toISOString();
  const payload: ClientProfile = {
    id,
    ownerUid: input.ownerUid,
    name: input.name.trim(),
    phone: input.phone.trim(),
    isPremium: Boolean(input.isPremium),
    ...(input.isPremium ? { premiumAcceptedAt: now } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'clients', id), payload, { merge: false });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateClientProfile(
  clientId: string,
  updates: Partial<Pick<ClientProfile, 'name' | 'phone' | 'isPremium' | 'notes'>>,
): Promise<void> {
  const path = `clients/${clientId}`;
  const now = new Date().toISOString();
  try {
    const cleanUpdates: Record<string, unknown> = { updatedAt: now };
    if (updates.name !== undefined) cleanUpdates.name = updates.name.trim();
    if (updates.phone !== undefined) cleanUpdates.phone = updates.phone.trim();
    if (updates.notes !== undefined) cleanUpdates.notes = updates.notes.trim();
    if (updates.isPremium !== undefined) {
      cleanUpdates.isPremium = updates.isPremium;
      if (updates.isPremium) cleanUpdates.premiumAcceptedAt = now;
    }
    await updateDoc(doc(db, 'clients', clientId), cleanUpdates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createMachineRecord(input: {
  clientId: string;
  ownerUid: string;
  machineType: string;
  brand: string;
  model?: string;
  serialNumber?: string;
  notes?: string;
}): Promise<Machine> {
  const id = `mach_${generateSecureToken(14)}`;
  const path = `machines/${id}`;
  const now = new Date().toISOString();
  const payload: Machine = {
    id,
    clientId: input.clientId,
    ownerUid: input.ownerUid,
    machineType: input.machineType.trim(),
    brand: input.brand.trim(),
    ...(input.model?.trim() ? { model: input.model.trim() } : {}),
    ...(input.serialNumber?.trim() ? { serialNumber: input.serialNumber.trim() } : {}),
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    createdAt: now,
    updatedAt: now,
  };
  try {
    await setDoc(doc(db, 'machines', id), payload);
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createServiceOrderTransaction(input: {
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
  appointmentDate?: string;
  appointmentSlot?: string;
  serviceAddress?: string;
  actorRole: 'admin' | 'client';
  actorName: string;
}): Promise<ServiceOrder> {
  const serviceId = `svc_${generateSecureToken(14)}`;
  const historyId = `hist_${generateSecureToken(14)}`;
  const counterRef = doc(db, 'counters', 'services');
  const serviceRef = doc(db, 'services', serviceId);
  const historyRef = doc(db, 'services', serviceId, 'history', historyId);
  const now = new Date().toISOString();
  const qrToken = generateSecureToken(24);
  const urgentSurcharge = input.isUrgent ? 200 : 0;

  try {
    const createdOrder = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const nextNumber = counterSnap.exists() ? (counterSnap.data().lastNumber as number) + 1 : 1324;

      if (input.modality === 'domicilio' && input.appointmentDate && input.appointmentSlot) {
        const lockId = makeSlotLockId(input.appointmentDate, input.appointmentSlot);
        const lockRef = doc(db, 'slotLocks', lockId);
        const lockSnap = await tx.get(lockRef);
        if (lockSnap.exists() && lockSnap.data().active === true) {
          throw new Error('El horario seleccionado ya fue ocupado por otra cita. Por favor elige otro horario disponible.');
        }

        const apptId = `appt_${generateSecureToken(14)}`;
        const apptRef = doc(db, 'appointments', apptId);
        const appt: Appointment = {
          id: apptId,
          serviceId,
          serviceNumber: nextNumber,
          clientId: input.clientId,
          ownerUid: input.ownerUid,
          date: input.appointmentDate,
          timeSlot: input.appointmentSlot,
          isUrgent: input.isUrgent,
          status: 'solicitada',
          createdAt: now,
          updatedAt: now,
        };
        tx.set(lockRef, {
          id: lockId,
          date: input.appointmentDate,
          timeSlot: input.appointmentSlot,
          active: true,
          ownerUid: input.ownerUid,
        });
        tx.set(apptRef, appt);
      }

      if (counterSnap.exists()) {
        tx.update(counterRef, { lastNumber: nextNumber });
      } else {
        tx.set(counterRef, { lastNumber: nextNumber });
      }

      const order: ServiceOrder = {
        id: serviceId,
        serviceNumber: nextNumber,
        clientId: input.clientId,
        ownerUid: input.ownerUid,
        clientName: input.clientName.trim(),
        clientPhone: input.clientPhone.trim(),
        machineId: input.machineId,
        machineType: input.machineType.trim(),
        machineBrand: input.machineBrand.trim(),
        ...(input.machineModel?.trim() ? { machineModel: input.machineModel.trim() } : {}),
        faultDescription: input.faultDescription.trim(),
        requestedServiceType: input.requestedServiceType.trim(),
        modality: input.modality,
        isUrgent: input.isUrgent,
        urgentSurcharge,
        status: 'Solicitud recibida',
        isRejected: false,
        paymentStatus: 'pendiente',
        paymentMethod: 'pendiente',
        warrantyAcceptedByClient: false,
        ...(input.appointmentDate ? { appointmentDate: input.appointmentDate } : {}),
        ...(input.appointmentSlot ? { appointmentSlot: input.appointmentSlot } : {}),
        ...(input.modality === 'domicilio' && input.serviceAddress?.trim()
          ? { serviceAddress: input.serviceAddress.trim() }
          : {}),
        appointmentConfirmed: false,
        qrToken,
        qrTokenActive: true,
        createdAt: now,
        updatedAt: now,
      };

      const historyEntry: ServiceHistoryEntry = {
        id: historyId,
        serviceId,
        ownerUid: input.ownerUid,
        toStatus: 'Solicitud recibida',
        note: input.isUrgent
          ? 'Solicitud urgente registrada (recargo $200 MXN sujeto a confirmación del técnico).'
          : 'Solicitud de servicio registrada en el sistema.',
        actorName: input.actorName,
        actorRole: input.actorRole,
        createdAt: now,
      };

      tx.set(serviceRef, order);
      tx.set(historyRef, historyEntry);

      return order;
    });

    // Notify admin when created by client
    if (input.actorRole === 'client') {
      await createAppNotification({
        targetRole: 'admin',
        targetUid: 'admin',
        type: input.appointmentDate ? 'new_appointment' : 'new_request',
        title: input.isUrgent
          ? `URGENTE · Nueva solicitud #${createdOrder.serviceNumber}`
          : `Nueva solicitud #${createdOrder.serviceNumber}`,
        message: `${createdOrder.clientName} solicitó ${createdOrder.requestedServiceType} (${createdOrder.machineBrand} ${createdOrder.machineType}).`,
        serviceId: createdOrder.id,
        serviceNumber: createdOrder.serviceNumber,
      });
    }

    return createdOrder;
  } catch (err) {
    if (err instanceof Error && err.message.includes('ocupado')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `services/${serviceId}`);
  }
}

export async function updateServiceOrderAdmin(
  service: ServiceOrder,
  updates: Partial<ServiceOrder>,
  historyNote?: string,
  actorName = 'Técnico Medina',
): Promise<void> {
  const path = `services/${service.id}`;
  const now = new Date().toISOString();
  try {
    const cleanUpdates: Record<string, unknown> = { ...updates, updatedAt: now };
    await updateDoc(doc(db, 'services', service.id), cleanUpdates);

    if (updates.status || historyNote) {
      const histId = `hist_${generateSecureToken(14)}`;
      const histEntry: ServiceHistoryEntry = {
        id: histId,
        serviceId: service.id,
        ownerUid: service.ownerUid,
        fromStatus: service.status,
        toStatus: (updates.status as ServiceStage) || service.status,
        note: historyNote || `Estado actualizado a ${updates.status || service.status}.`,
        actorName,
        actorRole: 'admin',
        createdAt: now,
      };
      await setDoc(doc(db, 'services', service.id, 'history', histId), histEntry);
    }

    if (updates.status && updates.status !== service.status) {
      await createAppNotification({
        targetRole: 'client',
        targetUid: service.ownerUid,
        type: 'status_update',
        title: `Servicio #${service.serviceNumber}: ${updates.status}`,
        message: historyNote || `Tu máquina (${service.machineBrand}) avanzó a: ${updates.status}.`,
        serviceId: service.id,
        serviceNumber: service.serviceNumber,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function compressImageToBlob(file: File, maxDimension = 1400, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width > height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          resolve(blob || file);
        },
        'image/jpeg',
        quality,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export async function uploadServicePhoto(params: {
  service: ServiceOrder;
  file: File;
  category: PhotoCategory;
  description: string;
  visibleToClient: boolean;
  uploadedByRole: 'admin' | 'client';
}): Promise<ServicePhoto> {
  const photoId = `ph_${generateSecureToken(14)}`;
  const storagePath = `services/${params.service.id}/photos/${photoId}.jpg`;
  const path = `services/${params.service.id}/photos/${photoId}`;
  try {
    const compressed = await compressImageToBlob(params.file);
    const imageUrl = await saveLocalPhotoBlob(storagePath, compressed);
    const now = new Date().toISOString();
    const photoDoc: ServicePhoto = {
      id: photoId,
      serviceId: params.service.id,
      ownerUid: params.service.ownerUid,
      category: params.category,
      storagePath,
      imageUrl,
      ...(params.description.trim() ? { description: params.description.trim() } : {}),
      visibleToClient: params.uploadedByRole === 'client' ? true : params.visibleToClient,
      uploadedByRole: params.uploadedByRole,
      createdAt: now,
    };
    await setDoc(doc(db, 'services', params.service.id, 'photos', photoId), photoDoc);
    return photoDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function togglePhotoVisibility(serviceId: string, photoId: string, visibleToClient: boolean): Promise<void> {
  const path = `services/${serviceId}/photos/${photoId}`;
  try {
    await updateDoc(doc(db, 'services', serviceId, 'photos', photoId), { visibleToClient });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteServicePhoto(serviceId: string, photo: ServicePhoto): Promise<void> {
  const path = `services/${serviceId}/photos/${photo.id}`;
  try {
    try {
      await deleteLocalPhotoBlob(photo.storagePath);
    } catch {
      // Media object might already be deleted
    }
    await deleteDoc(doc(db, 'services', serviceId, 'photos', photo.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveCatalogItem(input: {
  id?: string;
  category: CatalogCategory;
  name: string;
  price: number;
  description?: string;
}): Promise<CatalogItem> {
  const id = input.id || `cat_${generateSecureToken(12)}`;
  const path = `catalogItems/${id}`;
  const now = new Date().toISOString();
  try {
    if (input.id) {
      await updateDoc(doc(db, 'catalogItems', id), {
        category: input.category,
        name: input.name.trim(),
        price: Number(input.price),
        description: input.description?.trim() || '',
        updatedAt: now,
      });
      return {
        id,
        category: input.category,
        name: input.name.trim(),
        price: Number(input.price),
        description: input.description?.trim() || '',
        active: true,
        createdAt: now,
        updatedAt: now,
      };
    }
    const payload: CatalogItem = {
      id,
      category: input.category,
      name: input.name.trim(),
      price: Number(input.price),
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'catalogItems', id), payload);
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteCatalogItem(itemId: string): Promise<void> {
  const path = `catalogItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'catalogItems', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createQuoteAndNotify(params: {
  service: ServiceOrder;
  items: QuoteLineItem[];
  laborCost: number;
  notes?: string;
  conditions?: string;
}): Promise<Quote> {
  const quoteId = `qt_${generateSecureToken(14)}`;
  const path = `quotes/${quoteId}`;
  const now = new Date().toISOString();

  const servicesSubtotal = params.items
    .filter((i) => i.category === 'servicios' || i.category === 'personalizado')
    .reduce((acc, i) => acc + i.subtotal, 0);
  const travelSubtotal = params.items
    .filter((i) => i.category === 'traslado')
    .reduce((acc, i) => acc + i.subtotal, 0);
  const partsSubtotal = params.items
    .filter((i) => i.category === 'refacciones')
    .reduce((acc, i) => acc + i.subtotal, 0);
  const urgentSurcharge = params.service.isUrgent ? params.service.urgentSurcharge || 200 : 0;
  const total = servicesSubtotal + travelSubtotal + partsSubtotal + params.laborCost + urgentSurcharge;

  const quote: Quote = {
    id: quoteId,
    serviceId: params.service.id,
    serviceNumber: params.service.serviceNumber,
    clientId: params.service.clientId,
    ownerUid: params.service.ownerUid,
    clientName: params.service.clientName,
    clientPhone: params.service.clientPhone,
    machineInfo: `${params.service.machineType} ${params.service.machineBrand}${params.service.machineModel ? ` ${params.service.machineModel}` : ''}`,
    items: params.items,
    servicesSubtotal,
    travelSubtotal,
    partsSubtotal,
    laborCost: params.laborCost,
    urgentSurcharge,
    total,
    ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
    ...(params.conditions?.trim() ? { conditions: params.conditions.trim() } : {}),
    status: 'enviada',
    qrToken: params.service.qrToken,
    qrTokenActive: params.service.qrTokenActive,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await setDoc(doc(db, 'quotes', quoteId), quote);
    await updateServiceOrderAdmin(
      params.service,
      {
        quoteId,
        partsCost: partsSubtotal,
        laborCost: params.laborCost,
        repairCost: servicesSubtotal + travelSubtotal,
        totalCost: total,
        status: 'Cotización enviada',
      },
      `Cotización emitida por $${total.toFixed(2)} MXN.`,
    );
    await createAppNotification({
      targetRole: 'client',
      targetUid: params.service.ownerUid,
      type: 'quote_ready',
      title: `Cotización lista · Servicio #${params.service.serviceNumber}`,
      message: `Tienes una nueva cotización por $${total.toFixed(2)} MXN. Revísala en tu portal para autorizarla.`,
      serviceId: params.service.id,
      serviceNumber: params.service.serviceNumber,
    });
    return quote;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function respondToQuoteClient(params: {
  quote: Quote;
  service: ServiceOrder;
  decision: 'aceptada' | 'rechazada';
  rejectionNote?: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const quotePath = `quotes/${params.quote.id}`;
  try {
    await updateDoc(doc(db, 'quotes', params.quote.id), {
      status: params.decision,
      clientDecisionAt: now,
      clientRejectionNote: params.rejectionNote?.trim() || '',
      updatedAt: now,
    });

    const nextStatus: ServiceStage =
      params.decision === 'aceptada' ? 'Servicio autorizado' : 'Esperando autorización del cliente';

    await updateDoc(doc(db, 'services', params.service.id), {
      status: nextStatus,
      updatedAt: now,
    });

    const histId = `hist_${generateSecureToken(14)}`;
    await setDoc(doc(db, 'services', params.service.id, 'history', histId), {
      id: histId,
      serviceId: params.service.id,
      ownerUid: params.service.ownerUid,
      fromStatus: params.service.status,
      toStatus: nextStatus,
      note:
        params.decision === 'aceptada'
          ? `Cliente aceptó la cotización por $${params.quote.total.toFixed(2)} MXN.`
          : `Cliente rechazó la cotización. ${params.rejectionNote || ''}`.trim(),
      actorName: params.service.clientName,
      actorRole: 'client',
      createdAt: now,
    });

    await createAppNotification({
      targetRole: 'admin',
      targetUid: 'admin',
      type: 'quote_decision',
      title:
        params.decision === 'aceptada'
          ? `Cotización ACEPTADA · #${params.service.serviceNumber}`
          : `Cotización RECHAZADA · #${params.service.serviceNumber}`,
      message: `${params.service.clientName} ha ${params.decision} la cotización ($${params.quote.total.toFixed(2)} MXN).`,
      serviceId: params.service.id,
      serviceNumber: params.service.serviceNumber,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, quotePath);
  }
}

export async function submitClientConformity(service: ServiceOrder, clientUid: string): Promise<void> {
  const now = new Date().toISOString();
  const path = `services/${service.id}`;
  try {
    await updateDoc(doc(db, 'services', service.id), {
      warrantyAcceptedByClient: true,
      conformityAcceptedAt: now,
      conformityDocumentVersion: 'v1.0',
      conformityAcceptedByUid: clientUid,
      status: 'Garantía y conformidad acreditadas',
      updatedAt: now,
    });

    const histId = `hist_${generateSecureToken(14)}`;
    await setDoc(doc(db, 'services', service.id, 'history', histId), {
      id: histId,
      serviceId: service.id,
      ownerUid: service.ownerUid,
      fromStatus: service.status,
      toStatus: 'Garantía y conformidad acreditadas',
      note: 'Cliente acreditó garantía y conformidad desde el portal (versión v1.0).',
      actorName: service.clientName,
      actorRole: 'client',
      createdAt: now,
    });

    await createAppNotification({
      targetRole: 'admin',
      targetUid: 'admin',
      type: 'conformity_accepted',
      title: `Conformidad acreditada · #${service.serviceNumber}`,
      message: `${service.clientName} aceptó la garantía y conformidad del servicio #${service.serviceNumber}.`,
      serviceId: service.id,
      serviceNumber: service.serviceNumber,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createBlockedSlot(input: {
  date: string;
  timeSlot: string;
  reason?: string;
  createdByUid: string;
}): Promise<void> {
  const id = `blk_${generateSecureToken(12)}`;
  const path = `blockedSlots/${id}`;
  const now = new Date().toISOString();
  try {
    const payload: BlockedSlot = {
      id,
      date: input.date,
      timeSlot: input.timeSlot,
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      createdByUid: input.createdByUid,
      createdAt: now,
    };
    await setDoc(doc(db, 'blockedSlots', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteBlockedSlot(slotId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'blockedSlots', slotId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `blockedSlots/${slotId}`);
  }
}

export async function createExpense(input: {
  serviceId?: string;
  category: Expense['category'];
  description: string;
  amount: number;
  date: string;
}): Promise<void> {
  const id = `exp_${generateSecureToken(12)}`;
  const now = new Date().toISOString();
  try {
    const payload: Expense = {
      id,
      ...(input.serviceId?.trim() ? { serviceId: input.serviceId.trim() } : {}),
      category: input.category,
      description: input.description.trim(),
      amount: Number(input.amount),
      date: input.date,
      createdAt: now,
    };
    await setDoc(doc(db, 'expenses', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function deleteExpense(expenseId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'expenses', expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `expenses/${expenseId}`);
  }
}

export async function createAppNotification(input: {
  targetRole: 'admin' | 'client';
  targetUid: string;
  type: string;
  title: string;
  message: string;
  serviceId?: string;
  serviceNumber?: number;
}): Promise<void> {
  const id = `ntf_${generateSecureToken(14)}`;
  const now = new Date().toISOString();
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      targetRole: input.targetRole,
      targetUid: input.targetUid,
      type: input.type,
      title: input.title,
      message: input.message,
      ...(input.serviceId ? { serviceId: input.serviceId } : {}),
      ...(typeof input.serviceNumber === 'number' ? { serviceNumber: input.serviceNumber } : {}),
      read: false,
      createdAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function deleteServiceWithRelations(serviceId: string): Promise<void> {
  const path = `services/${serviceId}`;
  try {
    // Delete subcollections (history & photos)
    const histSnap = await getDocs(query(collection(db, 'services', serviceId, 'history'), limit(200)));
    const photosSnap = await getDocs(query(collection(db, 'services', serviceId, 'photos'), limit(100)));

    for (const pDoc of photosSnap.docs) {
      const data = pDoc.data() as ServicePhoto;
      if (data.storagePath) {
        try {
          await deleteLocalPhotoBlob(data.storagePath);
        } catch {
          // Ignore already removed local media files
        }
      }
    }

    const batch = writeBatch(db);
    histSnap.docs.forEach((d) => batch.delete(d.ref));
    photosSnap.docs.forEach((d) => batch.delete(d.ref));

    const quotesSnap = await getDocs(query(collection(db, 'quotes'), where('serviceId', '==', serviceId), limit(50)));
    quotesSnap.docs.forEach((d) => batch.delete(d.ref));

    const apptsSnap = await getDocs(query(collection(db, 'appointments'), where('serviceId', '==', serviceId), limit(20)));
    for (const aDoc of apptsSnap.docs) {
      const aData = aDoc.data() as Appointment;
      batch.delete(aDoc.ref);
      batch.delete(doc(db, 'slotLocks', makeSlotLockId(aData.date, aData.timeSlot)));
    }

    batch.delete(doc(db, 'services', serviceId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteClientWithRelations(clientId: string): Promise<void> {
  const path = `clients/${clientId}`;
  try {
    const servicesSnap = await getDocs(query(collection(db, 'services'), where('clientId', '==', clientId), limit(200)));
    for (const sDoc of servicesSnap.docs) {
      await deleteServiceWithRelations(sDoc.id);
    }

    const machinesSnap = await getDocs(query(collection(db, 'machines'), where('clientId', '==', clientId), limit(100)));
    const notifsSnap = await getDocs(query(collection(db, 'notifications'), where('targetUid', '==', clientId), limit(100)));

    const batch = writeBatch(db);
    machinesSnap.docs.forEach((d) => batch.delete(d.ref));
    notifsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'clients', clientId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveBlogPost(input: {
  id?: string;
  title: string;
  category: BlogPostCategory;
  offerPrice?: string;
  description: string;
  mediaType: BlogMediaType;
  mediaFile?: File | null;
  mediaUrl?: string;
  existingStoragePath?: string;
  active: boolean;
  sortOrder?: number;
}): Promise<BlogPost> {
  const id = input.id || `blog_${generateSecureToken(12)}`;
  const path = `blogPosts/${id}`;
  try {
    let mediaStoragePath = input.existingStoragePath;
    let mediaUrl = input.mediaUrl?.trim() || undefined;

    if (input.mediaFile) {
      const ext = input.mediaType === 'video' ? 'mp4' : 'jpg';
      const newStoragePath = `blogPosts/${id}/${generateSecureToken(8)}.${ext}`;
      if (input.existingStoragePath && input.existingStoragePath !== newStoragePath) {
        await deleteLocalMediaBlob(input.existingStoragePath).catch(() => {});
      }
      const blob =
        input.mediaType === 'photo'
          ? await compressImageToBlob(input.mediaFile, 1400, 0.84)
          : input.mediaFile;
      await saveLocalMediaBlob(newStoragePath, blob);
      mediaStoragePath = newStoragePath;
      mediaUrl = undefined;
    }

    const payload: BlogPost = {
      id,
      title: input.title.trim(),
      category: input.category,
      ...(input.offerPrice?.trim() ? { offerPrice: input.offerPrice.trim() } : {}),
      description: input.description.trim(),
      mediaType: input.mediaType,
      ...(mediaStoragePath ? { mediaStoragePath } : {}),
      ...(mediaUrl ? { mediaUrl } : {}),
      active: Boolean(input.active),
      sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : Date.now(),
      author: BLOG_FIXED_AUTHOR,
    };

    await setDoc(doc(db, 'blogPosts', id), payload, { merge: false });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteBlogPost(post: BlogPost): Promise<void> {
  const path = `blogPosts/${post.id}`;
  try {
    if (post.mediaStoragePath) {
      await deleteLocalMediaBlob(post.mediaStoragePath).catch(() => {});
    }
    await deleteDoc(doc(db, 'blogPosts', post.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function toggleBlogPostActive(postId: string, active: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'blogPosts', postId), { active });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `blogPosts/${postId}`);
  }
}

export async function registerBlogLead(input: {
  whatsapp: string;
  name?: string;
  source: BlogLead['source'];
  interestedPostTitle?: string;
}): Promise<BlogLead> {
  const cleanPhone = input.whatsapp.trim();
  const digits = cleanPhone.replace(/\D/g, '');
  const id = `lead_${digits || generateSecureToken(10)}_${Date.now()}`;
  const now = new Date().toISOString();
  const payload: BlogLead = {
    id,
    whatsapp: cleanPhone,
    ...(input.name?.trim() ? { name: input.name.trim() } : {}),
    source: input.source,
    ...(input.interestedPostTitle?.trim() ? { interestedPostTitle: input.interestedPostTitle.trim() } : {}),
    createdAt: now,
  };
  try {
    await setDoc(doc(db, 'blogLeads', id), payload);
    await createAppNotification({
      targetRole: 'admin',
      targetUid: 'admin',
      type: 'blog_lead',
      title: input.interestedPostTitle
        ? `Interés en oferta: ${input.interestedPostTitle}`
        : 'Nuevo WhatsApp registrado en Blog y Ofertas',
      message: `${input.name?.trim() ? `${input.name.trim()} · ` : ''}WhatsApp: ${cleanPhone}`,
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `blogLeads/${id}`);
  }
}

