import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  db,
  doc,
  getDoc,
  handleFirestoreError,
  limit,
  onSnapshot,
  OperationType,
  orderBy,
  query,
  where,
} from '../../services/localDb';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Award,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  ImagePlus,
  LogOut,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  QrCode,
  Shield,
  Wrench,
} from 'lucide-react';
import {
  createMachineRecord,
  createServiceOrderTransaction,
  DEFAULT_WARRANTY_TERMS,
  markNotificationRead,
  respondToQuoteClient,
  saveClientProfile,
  submitClientConformity,
  uploadServicePhoto,
} from '../../services/firestoreService';
import { buildSecurePortalUrl, generateServicePdf } from '../../services/pdfService';
import { buildWaMeLink, tryAutoNotifyClientReceived } from '../../services/whatsappService';
import {
  AppNotification,
  BlockedSlot,
  ClientProfile,
  Machine,
  Modality,
  PHOTO_CATEGORY_LABELS,
  PdfDocumentType,
  Quote,
  ServiceHistoryEntry,
  ServiceOrder,
  ServicePhoto,
  SlotLock,
  WorkshopSettings,
} from '../../types';
import {
  getAvailableSlotsForDate,
  getTodayDateISO,
  getTomorrowDateISO,
} from '../../utils/scheduling';
import { BlogOffersBanner } from '../BlogOffersBanner';
import { PWAInstallButton } from '../PWAInstallButton';

interface ClientPortalProps {
  qrServiceId?: string | null;
  qrToken?: string | null;
  onBackHome: () => void;
  onOpenBlog: () => void;
}

interface ClientSession {
  uid: string;
  name: string;
  phone: string;
}

const CLIENT_SESSION_KEY = 'cm_client_session';

function normalizePhoneDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

function normalizePersonName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function loadClientSession(): ClientSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CLIENT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ClientSession>;
    if (
      typeof parsed.uid === 'string' &&
      /^cli_[0-9]{7,20}$/.test(parsed.uid) &&
      typeof parsed.name === 'string' &&
      parsed.name.trim().length >= 2 &&
      typeof parsed.phone === 'string' &&
      normalizePhoneDigits(parsed.phone).length >= 7
    ) {
      return {
        uid: parsed.uid,
        name: parsed.name.trim(),
        phone: parsed.phone.trim(),
      };
    }
  } catch {
    // Ignore invalid stored session
  }
  return null;
}

export const ClientPortal: React.FC<ClientPortalProps> = ({
  qrServiceId,
  qrToken,
  onBackHome,
  onOpenBlog,
}) => {
  const [clientSession, setClientSession] = useState<ClientSession | null>(loadClientSession);
  const [loginName, setLoginName] = useState('');
  const [loginPhone, setLoginPhone] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  // Client Firestore state
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [services, setServices] = useState<ServiceOrder[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<BlockedSlot[]>([]);
  const [slotLocks, setSlotLocks] = useState<SlotLock[]>([]);
  const [settings, setSettings] = useState<WorkshopSettings | null>(null);

  // Initial machine registration form (name & phone already captured at access)
  const [regMachineType, setRegMachineType] = useState('Recta industrial');
  const [regMachineBrand, setRegMachineBrand] = useState('');
  const [regPremiumOptIn, setRegPremiumOptIn] = useState<boolean | null>(null);
  const [regSubmitting, setRegSubmitting] = useState(false);

  // Portal Navigation (synced with browser history so Back steps one tab back)
  const [view, setViewState] = useState<'seguimiento' | 'solicitar' | 'maquinas'>('seguimiento');
  const setView = (nextView: 'seguimiento' | 'solicitar' | 'maquinas') => {
    setViewState((prev) => {
      if (prev !== nextView && typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', nextView);
        window.history.pushState({ ...(window.history.state || {}), cmView: 'client', cmClientTab: nextView }, '', url.toString());
      }
      return nextView;
    });
  };
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const tab = event.state?.cmClientTab;
      if (tab === 'seguimiento' || tab === 'solicitar' || tab === 'maquinas') {
        setViewState(tab);
      } else {
        setViewState('seguimiento');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  const [activeServiceId, setActiveServiceId] = useState<string | null>(qrServiceId || null);

  // Selected service details (authorized photos + history + QR)
  const [servicePhotos, setServicePhotos] = useState<ServicePhoto[]>([]);
  const [serviceHistory, setServiceHistory] = useState<ServiceHistoryEntry[]>([]);
  const [qrImg, setQrImg] = useState('');

  // New machine modal/form
  const [newMachType, setNewMachType] = useState('Recta industrial');
  const [newMachBrand, setNewMachBrand] = useState('');
  const [newMachModel, setNewMachModel] = useState('');

  // New Service Request Form
  const [reqMachineMode, setReqMachineMode] = useState<'existing' | 'new'>('existing');
  const [reqMachineId, setReqMachineId] = useState('');
  const [reqNewType, setReqNewType] = useState('Recta industrial');
  const [reqNewBrand, setReqNewBrand] = useState('');
  const [reqNewModel, setReqNewModel] = useState('');
  const [reqServiceType, setReqServiceType] = useState('Reparación por falla');
  const [reqFault, setReqFault] = useState('');
  const [reqModality, setReqModality] = useState<Modality>('taller');
  const [reqAddress, setReqAddress] = useState('');
  const [reqUrgent, setReqUrgent] = useState(false);
  const [reqApptDate, setReqApptDate] = useState(getTomorrowDateISO());
  const [reqApptSlot, setReqApptSlot] = useState('');
  const [reqPhotoFile, setReqPhotoFile] = useState<File | null>(null);
  const [reqSubmitting, setReqSubmitting] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqNotice, setReqNotice] = useState<string | null>(null);
  const [reqCreatedOrder, setReqCreatedOrder] = useState<ServiceOrder | null>(null);

  // Quote rejection & Conformity state
  const [rejectNote, setRejectNote] = useState('');
  const [conformityChecked, setConformityChecked] = useState(false);

  // Subscribe to client's own Firestore records once authenticated by name + phone
  useEffect(() => {
    if (!clientSession) {
      setProfile(null);
      setMachines([]);
      setServices([]);
      setQuotes([]);
      setNotifications([]);
      setProfileLoading(false);
      return;
    }

    setProfileLoading(true);
    const uid = clientSession.uid;

    const unsubProfile = onSnapshot(
      doc(db, 'clients', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(snap.data() as ClientProfile);
        } else {
          setProfile(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, `clients/${uid}`);
      },
    );

    const unsubMachines = onSnapshot(
      query(collection(db, 'machines'), where('ownerUid', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as Machine);
        setMachines(list);
        if (list.length > 0 && !reqMachineId) setReqMachineId(list[0].id);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'machines'),
    );

    const unsubServices = onSnapshot(
      query(collection(db, 'services'), where('ownerUid', '==', uid), orderBy('serviceNumber', 'desc'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ServiceOrder);
        setServices(list);
        if (list.length > 0) {
          setActiveServiceId((prev) => {
            if (prev && list.some((s) => s.id === prev)) return prev;
            if (qrServiceId && list.some((s) => s.id === qrServiceId)) return qrServiceId;
            return list[0].id;
          });
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'services'),
    );

    const unsubQuotes = onSnapshot(
      query(collection(db, 'quotes'), where('ownerUid', '==', uid), limit(100)),
      (snap) => setQuotes(snap.docs.map((d) => d.data() as Quote)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'quotes'),
    );

    const unsubNotifs = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('targetRole', '==', 'client'),
        where('targetUid', '==', uid),
        orderBy('createdAt', 'desc'),
        limit(30),
      ),
      (snap) => setNotifications(snap.docs.map((d) => d.data() as AppNotification)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
    );

    const unsubBlocked = onSnapshot(
      query(collection(db, 'blockedSlots'), where('date', '>=', getTodayDateISO()), limit(100)),
      (snap) => setBlockedSlots(snap.docs.map((d) => d.data() as BlockedSlot)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'blockedSlots'),
    );

    const unsubLocks = onSnapshot(
      query(collection(db, 'slotLocks'), where('active', '==', true), limit(200)),
      (snap) => setSlotLocks(snap.docs.map((d) => d.data() as SlotLock)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'slotLocks'),
    );

    const unsubSettings = onSnapshot(
      doc(db, 'workshopSettings', 'main'),
      (snap) => {
        if (snap.exists()) setSettings(snap.data() as WorkshopSettings);
      },
      (err) => handleFirestoreError(err, OperationType.GET, 'workshopSettings/main'),
    );

    return () => {
      unsubProfile();
      unsubMachines();
      unsubServices();
      unsubQuotes();
      unsubNotifs();
      unsubBlocked();
      unsubLocks();
      unsubSettings();
    };
  }, [clientSession, qrServiceId]);

  const activeService = useMemo(
    () => services.find((s) => s.id === activeServiceId) || null,
    [services, activeServiceId],
  );

  const activeQuote = useMemo(
    () => (activeService?.quoteId ? quotes.find((q) => q.id === activeService.quoteId) || null : null),
    [quotes, activeService],
  );

  // Subscribe ONLY to visibleToClient == true photos and history of own active service
  useEffect(() => {
    if (!clientSession || !activeService) {
      setServicePhotos([]);
      setServiceHistory([]);
      setQrImg('');
      return;
    }

    const phPath = `services/${activeService.id}/photos`;
    const unsubPhotos = onSnapshot(
      query(
        collection(db, phPath),
        where('ownerUid', '==', clientSession.uid),
        where('visibleToClient', '==', true),
        limit(50),
      ),
      (snap) => setServicePhotos(snap.docs.map((d) => d.data() as ServicePhoto)),
      (err) => handleFirestoreError(err, OperationType.LIST, phPath),
    );

    const histPath = `services/${activeService.id}/history`;
    const unsubHist = onSnapshot(
      query(
        collection(db, histPath),
        where('ownerUid', '==', clientSession.uid),
        orderBy('createdAt', 'desc'),
        limit(50),
      ),
      (snap) => setServiceHistory(snap.docs.map((d) => d.data() as ServiceHistoryEntry)),
      (err) => handleFirestoreError(err, OperationType.LIST, histPath),
    );

    if (activeService.qrTokenActive) {
      QRCode.toDataURL(buildSecurePortalUrl(activeService), { width: 200, margin: 1 })
        .then(setQrImg)
        .catch(() => {});
    } else {
      setQrImg('');
    }

    return () => {
      unsubPhotos();
      unsubHist();
    };
  }, [clientSession, activeService]);

  const occupiedSlotIds = useMemo(() => new Set(slotLocks.map((l) => l.id)), [slotLocks]);

  const availableSlots = useMemo(() => {
    const targetDate = reqUrgent ? getTodayDateISO() : reqApptDate;
    return getAvailableSlotsForDate({
      date: targetDate,
      isUrgent: reqUrgent,
      blockedSlots,
      occupiedSlotIds,
    });
  }, [reqApptDate, reqUrgent, blockedSlots, occupiedSlotIds]);

  useEffect(() => {
    if (reqUrgent) {
      setReqApptDate(getTodayDateISO());
    } else if (reqApptDate < getTomorrowDateISO()) {
      setReqApptDate(getTomorrowDateISO());
    }
  }, [reqUrgent]);

  // Name + Phone client access handlers
  const handlePhoneNameAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanName = loginName.trim().replace(/\s+/g, ' ');
    const cleanPhone = loginPhone.trim();
    const digits = normalizePhoneDigits(cleanPhone);

    if (cleanName.length < 2) {
      setAuthError('Por favor ingresa tu nombre completo.');
      return;
    }
    if (digits.length < 7 || digits.length > 20) {
      setAuthError('Ingresa un número de teléfono válido (mínimo 7 dígitos).');
      return;
    }

    const uid = `cli_${digits}`;
    setAuthLoading(true);
    try {
      const existingSnap = await getDoc(doc(db, 'clients', uid));
      if (existingSnap.exists()) {
        const existingData = existingSnap.data() as ClientProfile;
        if (normalizePersonName(existingData.name) !== normalizePersonName(cleanName)) {
          setAuthError(
            'Este número telefónico ya está registrado con otro nombre. Verifica tus datos o comunícate con Talleres Medina.',
          );
          return;
        }
      }

      const session: ClientSession = {
        uid,
        name: existingSnap.exists() ? (existingSnap.data() as ClientProfile).name : cleanName,
        phone: existingSnap.exists() ? (existingSnap.data() as ClientProfile).phone : cleanPhone,
      };
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(CLIENT_SESSION_KEY, JSON.stringify(session));
      }
      setClientSession(session);
      setLoginName('');
      setLoginPhone('');
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? `No se pudo validar tu acceso: ${err.message}`
          : 'No se pudo conectar con la base de datos. Intenta nuevamente.',
      );
    } finally {
      setAuthLoading(false);
    }
  };

  const handleClientLogout = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(CLIENT_SESSION_KEY);
    }
    setClientSession(null);
    setProfile(null);
    setMachines([]);
    setServices([]);
    setQuotes([]);
    setNotifications([]);
    setActiveServiceId(null);
    setReqCreatedOrder(null);
    setReqNotice(null);
    setAuthError(null);
  };

  // Initial machine registration (name & phone already provided on login)
  const handleInitialRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientSession || !regMachineBrand.trim()) return;
    setRegSubmitting(true);
    try {
      const createdProfile = await saveClientProfile({
        id: clientSession.uid,
        ownerUid: clientSession.uid,
        name: clientSession.name,
        phone: clientSession.phone,
        isPremium: regPremiumOptIn === true,
      });
      await createMachineRecord({
        clientId: createdProfile.id,
        ownerUid: clientSession.uid,
        machineType: regMachineType,
        brand: regMachineBrand,
      });
      setView('solicitar');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleAddExtraMachine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientSession || !profile || !newMachBrand.trim()) return;
    await createMachineRecord({
      clientId: profile.id,
      ownerUid: clientSession.uid,
      machineType: newMachType,
      brand: newMachBrand,
      model: newMachModel,
    });
    setNewMachBrand('');
    setNewMachModel('');
  };

  const handleSubmitRepairRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientSession || !profile) return;
    setReqError(null);
    setReqNotice(null);
    setReqSubmitting(true);
    try {
      let targetMachine = machines.find((m) => m.id === reqMachineId);
      if (reqMachineMode === 'new' || !targetMachine) {
        if (!reqNewBrand.trim()) {
          setReqError('Indica la marca de la máquina.');
          setReqSubmitting(false);
          return;
        }
        targetMachine = await createMachineRecord({
          clientId: profile.id,
          ownerUid: clientSession.uid,
          machineType: reqNewType,
          brand: reqNewBrand,
          model: reqNewModel,
        });
      }

      if (reqModality === 'domicilio') {
        if (reqAddress.trim().length < 5) {
          setReqError('Ingresa tu domicilio completo para el servicio a domicilio.');
          setReqSubmitting(false);
          return;
        }
        if (!reqApptSlot) {
          setReqError('Selecciona un horario disponible para el servicio a domicilio.');
          setReqSubmitting(false);
          return;
        }
      }

      const order = await createServiceOrderTransaction({
        clientId: profile.id,
        ownerUid: clientSession.uid,
        clientName: profile.name,
        clientPhone: profile.phone,
        machineId: targetMachine.id,
        machineType: targetMachine.machineType,
        machineBrand: targetMachine.brand,
        machineModel: targetMachine.model,
        faultDescription: reqFault,
        requestedServiceType: reqServiceType,
        modality: reqModality,
        isUrgent: reqModality === 'domicilio' ? reqUrgent : false,
        appointmentDate: reqModality === 'domicilio' ? (reqUrgent ? getTodayDateISO() : reqApptDate) : undefined,
        appointmentSlot: reqModality === 'domicilio' ? reqApptSlot : undefined,
        serviceAddress: reqModality === 'domicilio' ? reqAddress.trim() : undefined,
        actorRole: 'client',
        actorName: profile.name,
      });

      if (reqPhotoFile) {
        try {
          await uploadServicePhoto({
            service: order,
            file: reqPhotoFile,
            category: 'cliente',
            description: 'Fotografía inicial enviada por el cliente',
            visibleToClient: true,
            uploadedByRole: 'client',
          });
        } catch {
          setReqNotice(
            'Tu solicitud se registró correctamente, pero la fotografía no pudo subirse en este momento. Puedes enviarla por WhatsApp al taller.',
          );
        }
      }

      // Attempt automatic WhatsApp notification ("recibimos tu máquina y estamos analizando la situación")
      void tryAutoNotifyClientReceived(order);

      setReqCreatedOrder(order);
      setActiveServiceId(order.id);
      setReqFault('');
      setReqAddress('');
      setReqPhotoFile(null);
      setReqApptSlot('');
      setView('seguimiento');
    } catch (err) {
      setReqError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setReqSubmitting(false);
    }
  };

  // QR Access Gate Check: if qrServiceId & qrToken are in URL, check if user owns it & token is active
  const qrSecurityMismatch =
    Boolean(qrServiceId && qrToken) &&
    clientSession !== null &&
    services.length > 0 &&
    !services.some((s) => s.id === qrServiceId && s.qrTokenActive && s.qrToken === qrToken);

  return (
    <div className="min-h-screen bg-[#07070A] text-[#F5EFE0]">
      {/* Header */}
      <header className="border-b border-[#D4AF37]/20 bg-[#0A0A0E]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C9C1AD] hover:text-[#F3D878]"
            >
              <ArrowLeft className="w-4 h-4" />
              Inicio
            </button>
            <span className="font-display text-base sm:text-lg font-bold text-[#E5C158]">
              Portal de Clientes · CM Talleres Medina
            </span>
          </div>

          <div className="flex items-center gap-3">
            <PWAInstallButton variant="dark" />
            {clientSession && (
              <button
                type="button"
                onClick={handleClientLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/30 px-3 py-1.5 text-xs font-medium text-[#F3D878] hover:bg-[#17171F]"
              >
                <LogOut className="w-3.5 h-3.5" />
                Salir
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-8 space-y-8">
        {/* Commercial Welcome Banner */}
        <section className="rounded-2xl border border-[#D4AF37]/25 bg-gradient-to-br from-[#0F0F15] to-[#08080C] p-6 sm:p-8 flex flex-col md:flex-row md:items-center gap-6">
          <img
            src="/assets/aistudio/IMG-20261212-WA9844_2d33eeac.jpg"
            alt="Máquinas de Coser CM"
            referrerPolicy="no-referrer"
            className="h-24 w-32 rounded-xl object-cover border border-[#D4AF37]/30 shrink-0"
          />
          <div className="space-y-2 text-sm text-[#D8D0BE] leading-relaxed">
            <p className="font-display text-lg font-bold text-[#F3D878]">
              Bienvenido a Máquinas de Coser CM – Talleres Medina.
            </p>
            <p>
              Somos un taller especializado en reparación, mantenimiento y diagnóstico de máquinas de coser industriales y domésticas. Desde 1999 hemos desarrollado experiencia en el ramo, trabajando con compromiso, dedicación y pasión por nuestro oficio.
            </p>
            <p className="text-[#E5C158] font-medium">
              Tu confianza es nuestra prioridad. Tu máquina está en manos de especialistas.
            </p>
          </div>
        </section>

        {/* Eye-catching Offers & Reels Blog Banner (More prominent inside Client Portal) */}
        <BlogOffersBanner variant="client" onOpenBlog={onOpenBlog} />

        {/* STEP A: Phone + Name Only Client Access */}
        {!clientSession && (
          <section className="mx-auto max-w-lg rounded-2xl border border-[#D4AF37]/30 bg-[#0D0D13] p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D4AF37]">
                <Shield className="w-4 h-4" />
                ACCESO AL PORTAL DE CLIENTES
              </div>
              <h2 className="font-display text-2xl font-bold text-[#F6E3A1]">
                {qrServiceId ? 'Ingresa tus datos para ver el servicio' : 'Ingresa a tu Portal Personal'}
              </h2>
              <p className="text-xs text-[#B3AA95] leading-relaxed">
                Solo necesitas tu nombre y número de teléfono para consultar tus servicios, cotizaciones o solicitar una reparación.
              </p>
            </div>

            {authError && (
              <div className="rounded-lg border border-red-500/40 bg-red-950/50 p-3 text-xs text-red-200">{authError}</div>
            )}

            <form onSubmit={(e) => void handlePhoneNameAccess(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">
                  Nombre completo
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  placeholder="Ej. María López Hernández"
                  className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3.5 py-2.5 text-sm text-[#F5EFE0]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#D8D0BE] mb-0.5">
                  Número
                </label>
                <p className="text-xs font-semibold text-[#F3D878] mb-1.5">
                  Registrarse con número de WhatsApp
                </p>
                <input
                  type="tel"
                  required
                  minLength={7}
                  value={loginPhone}
                  onChange={(e) => setLoginPhone(e.target.value)}
                  placeholder="Ej. 5512345678"
                  className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3.5 py-2.5 text-sm font-mono text-[#F5EFE0]"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B88D1E] py-3 text-sm font-bold text-[#060608] hover:brightness-105 transition-all disabled:opacity-50"
              >
                <Phone className="w-4 h-4" />
                {authLoading ? 'Ingresando...' : 'Ingresar a mi portal'}
              </button>
            </form>
          </section>
        )}

        {/* STEP B: First-time Machine Registration (name & phone already provided) */}
        {clientSession && !profileLoading && !profile && (
          <section className="mx-auto max-w-xl rounded-2xl border border-[#D4AF37]/35 bg-[#0D0D13] p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <h2 className="font-display text-2xl font-bold text-[#F3D878]">Registra tu primera máquina</h2>
              <p className="text-xs text-[#B3AA95]">
                Completa los datos de tu máquina para crear tu expediente.
              </p>
              <div className="rounded-lg border border-[#D4AF37]/20 bg-[#14141D] px-3.5 py-2 text-xs text-[#E6DFCE]">
                <span className="font-semibold text-[#F3D878]">{clientSession.name}</span> ·{' '}
                <span className="font-mono">{clientSession.phone}</span>
              </div>
            </div>

            <form onSubmit={(e) => void handleInitialRegister(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">Tipo de máquina</label>
                  <select
                    value={regMachineType}
                    onChange={(e) => setRegMachineType(e.target.value)}
                    className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2.5 text-sm text-[#F5EFE0]"
                  >
                    <option value="Recta industrial">Recta industrial</option>
                    <option value="Overlock">Overlock</option>
                    <option value="Collarete">Collarete</option>
                    <option value="Bordadora">Bordadora</option>
                    <option value="Doméstica mecánica">Doméstica mecánica</option>
                    <option value="Doméstica electrónica">Doméstica electrónica</option>
                    <option value="Otra máquina">Otra máquina</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">Marca de la máquina</label>
                  <input
                    type="text"
                    required
                    value={regMachineBrand}
                    onChange={(e) => setRegMachineBrand(e.target.value)}
                    placeholder="Ej. Juki, Singer, Brother, Jack"
                    className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3.5 py-2.5 text-sm text-[#F5EFE0]"
                  />
                </div>
              </div>

              {/* Voluntary Premium Option */}
              <div className="rounded-xl border border-[#D4AF37]/35 bg-[#14141D] p-4 space-y-3">
                <p className="text-sm font-semibold text-[#F3D878]">
                  ¿Deseas recibir tu insignia de Cliente Premium?
                </p>
                <p className="text-xs text-[#B3AA95]">
                  Representa tu participación voluntaria en el programa de atención preferente de Talleres Medina.
                </p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setRegPremiumOptIn(true)}
                    className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${
                      regPremiumOptIn === true
                        ? 'border-[#D4AF37] bg-[#D4AF37] text-[#060608]'
                        : 'border-[#D4AF37]/30 text-[#F5EFE0]'
                    }`}
                  >
                    Sí, deseo recibirla
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegPremiumOptIn(false)}
                    className={`flex-1 rounded-lg border py-2 text-xs font-semibold transition-colors ${
                      regPremiumOptIn === false
                        ? 'border-neutral-400 bg-neutral-700 text-white'
                        : 'border-[#D4AF37]/20 text-[#C9C1AD]'
                    }`}
                  >
                    No por ahora
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={regSubmitting}
                className="w-full rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B88D1E] py-3 text-sm font-bold text-[#060608] hover:brightness-105 disabled:opacity-50"
              >
                {regSubmitting ? 'Creando perfil...' : 'Crear mi perfil y continuar'}
              </button>
            </form>
          </section>
        )}

        {/* STEP C: Authenticated Client Dashboard */}
        {clientSession && profile && (
          <div className="space-y-6">
            {/* Profile Header & Voluntary Premium Badge */}
            <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0D0D13] p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="font-display text-xl font-bold text-[#F6E3A1]">{profile.name}</h2>
                  {profile.isPremium && (
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#D4AF37] bg-gradient-to-r from-[#D4AF37]/25 to-[#B88D1E]/15 px-3 py-1 text-xs font-bold tracking-wider text-[#F8E49C]">
                      <Award className="w-3.5 h-3.5 text-[#D4AF37]" />
                      CLIENTE PREMIUM
                    </span>
                  )}
                </div>
                <p className="font-mono text-xs text-[#B3AA95]">
                  Tel: {profile.phone} · {machines.length} máquina(s) registrada(s)
                  {services[0] ? ` · Último servicio: #${services[0].serviceNumber}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView('seguimiento')}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    view === 'seguimiento'
                      ? 'bg-[#D4AF37] text-[#060608]'
                      : 'border border-[#D4AF37]/30 text-[#F5EFE0] hover:bg-[#17171F]'
                  }`}
                >
                  Seguimiento en tiempo real
                </button>
                <button
                  type="button"
                  onClick={() => setView('solicitar')}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    view === 'solicitar'
                      ? 'bg-[#D4AF37] text-[#060608]'
                      : 'border border-[#D4AF37]/30 text-[#F5EFE0] hover:bg-[#17171F]'
                  }`}
                >
                  Solicitar reparación / cita
                </button>
                <button
                  type="button"
                  onClick={() => setView('maquinas')}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors ${
                    view === 'maquinas'
                      ? 'bg-[#D4AF37] text-[#060608]'
                      : 'border border-[#D4AF37]/30 text-[#F5EFE0] hover:bg-[#17171F]'
                  }`}
                >
                  Mis máquinas
                </button>
              </div>
            </div>

            {qrSecurityMismatch && (
              <div className="rounded-xl border border-red-500/40 bg-red-950/40 p-4 text-xs text-red-200">
                El código QR escaneado no corresponde a tu cuenta o fue revocado por el administrador. Solo puedes consultar tus propios servicios.
              </div>
            )}

            {reqCreatedOrder && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-emerald-200">
                  <p className="font-bold">¡Solicitud registrada con éxito! Servicio #{reqCreatedOrder.serviceNumber}</p>
                  <p className="text-xs text-emerald-300/90">
                    Nuestro taller ya recibió tu solicitud y puedes seguir cada etapa aquí en tiempo real.
                  </p>
                  {reqNotice && <p className="text-xs text-amber-300 mt-1">{reqNotice}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReqCreatedOrder(null);
                    setReqNotice(null);
                  }}
                  className="text-xs font-semibold text-emerald-300 underline"
                >
                  Cerrar aviso
                </button>
              </div>
            )}

            {/* Unread Notifications */}
            {notifications.filter((n) => !n.read).length > 0 && (
              <div className="rounded-xl border border-[#D4AF37]/30 bg-[#12121A] p-4 space-y-2">
                <p className="text-xs font-bold text-[#F3D878] inline-flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" />
                  Avisos de tu taller
                </p>
                {notifications
                  .filter((n) => !n.read)
                  .slice(0, 4)
                  .map((n) => (
                    <div key={n.id} className="flex items-center justify-between gap-3 rounded-lg bg-[#09090D] p-3 text-xs">
                      <div>
                        <p className="font-semibold text-[#F5EFE0]">{n.title}</p>
                        <p className="text-[#B3AA95]">{n.message}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
                        className="text-[#D4AF37] hover:underline shrink-0"
                      >
                        Entendido
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {/* =========================================================== */}
            {/* VIEW 1: SEGUIMIENTO EN TIEMPO REAL */}
            {/* =========================================================== */}
            {view === 'seguimiento' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Service Selector */}
                <div className="lg:col-span-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#F3D878]">Tus servicios ({services.length})</h3>
                    <button
                      type="button"
                      onClick={() => setView('solicitar')}
                      className="text-xs font-semibold text-[#D4AF37] hover:underline"
                    >
                      + Nueva solicitud
                    </button>
                  </div>

                  {services.length === 0 ? (
                    <div className="rounded-xl border border-[#D4AF37]/20 bg-[#0D0D13] p-5 text-center space-y-3">
                      <p className="text-sm text-[#C9C1AD]">Aún no has enviado solicitudes de reparación.</p>
                      <button
                        type="button"
                        onClick={() => setView('solicitar')}
                        className="rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-bold text-[#060608]"
                      >
                        Solicitar mi primer servicio
                      </button>
                    </div>
                  ) : (
                    services.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setActiveServiceId(s.id)}
                        className={`w-full text-left rounded-xl border p-4 transition-colors ${
                          activeServiceId === s.id
                            ? 'border-[#D4AF37] bg-[#14141C]'
                            : 'border-[#D4AF37]/20 bg-[#0D0D13] hover:border-[#D4AF37]/45'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-sm font-bold text-[#F3D878] tabular-nums">
                            Servicio #{s.serviceNumber}
                          </span>
                          {s.isUrgent && <span className="text-[11px] font-bold text-red-400">URGENTE</span>}
                        </div>
                        <p className="text-xs font-medium text-[#F5EFE0] mt-1">
                          {s.machineType} · {s.machineBrand}
                        </p>
                        <p className="text-xs text-[#B3AA95] mt-1">{s.status}</p>
                      </button>
                    ))
                  )}
                </div>

                {/* Right Active Service Details */}
                {activeService && (
                  <div className="lg:col-span-8 space-y-6">
                    <div className="rounded-2xl border border-[#D4AF37]/25 bg-[#0D0D13] p-6 space-y-5">
                      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D4AF37]/15 pb-4">
                        <div>
                          <p className="font-mono text-xs text-[#D4AF37]">SERVICIO N.º #{activeService.serviceNumber}</p>
                          <h3 className="font-display text-2xl font-bold text-[#F6E3A1] mt-1">
                            {activeService.status}
                          </h3>
                          <p className="text-xs text-[#C9C1AD] mt-1">
                            {activeService.machineType} · {activeService.machineBrand} {activeService.machineModel || ''} ·{' '}
                            {activeService.modality === 'domicilio' ? 'Atención a domicilio' : 'En taller'}
                          </p>
                        </div>

                        {qrImg && (
                          <div className="text-center">
                            <img src={qrImg} alt="QR de servicio" className="h-24 w-24 rounded-lg border border-[#D4AF37]/40 mx-auto" />
                            <span className="block text-[10px] text-[#9D9583] mt-1 inline-flex items-center gap-1">
                              <QrCode className="w-3 h-3" /> QR privado
                            </span>
                          </div>
                        )}
                      </div>

                      {activeService.isRejected && (
                        <div className="rounded-xl border border-red-500/40 bg-red-950/40 p-4 text-sm text-red-200">
                          <p className="font-bold">Solicitud no aceptada</p>
                          <p className="text-xs mt-1">{activeService.rejectionReason}</p>
                        </div>
                      )}

                      {activeService.appointmentDate && (
                        <div className="rounded-xl border border-[#D4AF37]/25 bg-[#12121B] p-4 flex flex-wrap items-center justify-between gap-3">
                          <div className="text-xs space-y-1">
                            <p className="font-bold text-[#F3D878] inline-flex items-center gap-1.5">
                              <Calendar className="w-4 h-4" />
                              Cita a domicilio programada
                            </p>
                            <p className="font-mono text-[#F5EFE0]">
                              {activeService.appointmentDate} · {activeService.appointmentSlot} hrs
                            </p>
                            {activeService.serviceAddress && (
                              <p className="text-[#D8D0BE] inline-flex items-start gap-1.5 pt-0.5">
                                <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
                                <span>{activeService.serviceAddress}</span>
                              </p>
                            )}
                          </div>
                          <span
                            className={`text-xs font-bold ${
                              activeService.appointmentConfirmed ? 'text-emerald-400' : 'text-amber-300'
                            }`}
                          >
                            {activeService.appointmentConfirmed ? 'Confirmada por el técnico' : 'Sujeta a confirmación'}
                          </span>
                        </div>
                      )}

                      {activeService.diagnosis && (
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-[#D4AF37]">DIAGNÓSTICO TÉCNICO</p>
                          <p className="text-sm text-[#E6DFCE]">{activeService.diagnosis}</p>
                        </div>
                      )}

                      {/* Quote Review & Authorization */}
                      {activeQuote && (
                        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#12121B] p-5 space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="font-display text-base font-bold text-[#F3D878]">
                              Cotización oficial (#{activeService.serviceNumber})
                            </h4>
                            <span className="font-mono text-lg font-bold text-[#F8E49C] tabular-nums">
                              ${activeQuote.total.toFixed(2)} MXN
                            </span>
                          </div>

                          <div className="divide-y divide-[#D4AF37]/10 text-xs">
                            {activeQuote.items.map((item) => (
                              <div key={item.id} className="flex justify-between py-2">
                                <span>
                                  {item.name} × {item.quantity}
                                </span>
                                <span className="font-mono tabular-nums">${item.subtotal.toFixed(2)}</span>
                              </div>
                            ))}
                            {(activeQuote.laborCost || 0) > 0 && (
                              <div className="flex justify-between py-2">
                                <span>Mano de obra</span>
                                <span className="font-mono tabular-nums">${(activeQuote.laborCost || 0).toFixed(2)}</span>
                              </div>
                            )}
                            {(activeQuote.urgentSurcharge || 0) > 0 && (
                              <div className="flex justify-between py-2 text-red-300 font-semibold">
                                <span>Recargo servicio urgente mismo día</span>
                                <span className="font-mono tabular-nums">+${(activeQuote.urgentSurcharge || 0).toFixed(2)}</span>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-2">
                            <button
                              type="button"
                              onClick={() =>
                                void generateServicePdf({
                                  docType: 'cotizacion',
                                  service: activeService,
                                  settings,
                                  quote: activeQuote,
                                })
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D4AF37]/40 px-3 py-2 text-xs font-semibold text-[#F3D878] hover:bg-[#1B1B26]"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Descargar Cotización PDF
                            </button>

                            {activeQuote.status === 'enviada' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void respondToQuoteClient({
                                      quote: activeQuote,
                                      service: activeService,
                                      decision: 'aceptada',
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  Aceptar cotización
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void respondToQuoteClient({
                                      quote: activeQuote,
                                      service: activeService,
                                      decision: 'rechazada',
                                      rejectionNote: rejectNote || 'No autorizada por el cliente',
                                    })
                                  }
                                  className="rounded-lg border border-red-500/50 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-950/40"
                                >
                                  Rechazar
                                </button>
                                <input
                                  type="text"
                                  value={rejectNote}
                                  onChange={(e) => setRejectNote(e.target.value)}
                                  placeholder="Motivo si rechazas (opcional)"
                                  className="flex-1 min-w-[160px] rounded-lg border border-[#D4AF37]/20 bg-[#07070A] px-3 py-1.5 text-xs"
                                />
                              </>
                            )}

                            {activeQuote.status !== 'enviada' && (
                              <span
                                className={`text-xs font-bold ${
                                  activeQuote.status === 'aceptada' ? 'text-emerald-400' : 'text-red-400'
                                }`}
                              >
                                Decisión registrada: {activeQuote.status.toUpperCase()}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {/* Payment Status */}
                      <div className="rounded-xl border border-[#D4AF37]/20 bg-[#09090D] p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span>
                          Estado de pago:{' '}
                          <strong className={activeService.paymentStatus === 'pagado' ? 'text-emerald-400' : 'text-amber-300'}>
                            {activeService.paymentStatus === 'pagado'
                              ? `Pagado ($${(activeService.paymentAmount || 0).toFixed(2)} · ${activeService.paymentMethod})`
                              : 'Pendiente'}
                          </strong>
                        </span>
                        {settings?.adminWhatsapp && (
                          <a
                            href={buildWaMeLink(
                              settings.adminWhatsapp,
                              `Hola Talleres Medina, soy ${profile.name} respecto al Servicio #${activeService.serviceNumber}.`,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[#D4AF37] hover:underline font-semibold"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Escribir al taller por WhatsApp
                          </a>
                        )}
                      </div>

                      {/* Authorized Photographic Evidence */}
                      <div className="space-y-3">
                        <h4 className="text-xs font-bold text-[#D4AF37]">FOTOGRAFÍAS AUTORIZADAS</h4>
                        {servicePhotos.length === 0 ? (
                          <p className="text-xs text-[#9D9583]">No hay fotografías autorizadas disponibles todavía.</p>
                        ) : (
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {servicePhotos.map((ph) => (
                              <div key={ph.id} className="rounded-lg border border-[#D4AF37]/20 overflow-hidden bg-[#09090D]">
                                <img src={ph.imageUrl} alt={ph.description || ph.category} className="h-32 w-full object-cover" />
                                <div className="p-2 text-[11px]">
                                  <p className="font-semibold text-[#F3D878]">{PHOTO_CATEGORY_LABELS[ph.category]}</p>
                                  {ph.description && <p className="text-[#C9C1AD] mt-0.5">{ph.description}</p>}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Guarantee & Client Conformity Acceptance */}
                      {['Reparación terminada', 'Lista para entregar', 'Máquina entregada', 'Garantía y conformidad acreditadas', 'Servicio cerrado'].includes(
                        activeService.status,
                      ) && (
                        <div className="rounded-xl border border-[#D4AF37]/40 bg-[#12121B] p-5 space-y-3">
                          <h4 className="font-display text-base font-bold text-[#F3D878]">
                            Documento de Garantía y Conformidad de Reparación (v1.0)
                          </h4>
                          <p className="text-xs text-[#D8D0BE] leading-relaxed">
                            {activeService.warrantyText || settings?.warrantyTerms || DEFAULT_WARRANTY_TERMS}
                          </p>
                          {activeService.warrantyAcceptedByClient ? (
                            <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-200 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              Conformidad acreditada el{' '}
                              {activeService.conformityAcceptedAt
                                ? new Date(activeService.conformityAcceptedAt).toLocaleString('es-MX')
                                : ''}{' '}
                              (Versión {activeService.conformityDocumentVersion || 'v1.0'}).
                            </div>
                          ) : (
                            <div className="space-y-3 pt-1">
                              <label className="flex items-start gap-2.5 text-xs text-[#F5EFE0] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={conformityChecked}
                                  onChange={(e) => setConformityChecked(e.target.checked)}
                                  className="mt-0.5 rounded border-[#D4AF37]"
                                />
                                <span>
                                  Confirmo expresamente mi conformidad con la reparación recibida y acepto las condiciones de garantía descritas (registro de conformidad en portal v1.0).
                                </span>
                              </label>
                              <button
                                type="button"
                                disabled={!conformityChecked}
                                onClick={() => void submitClientConformity(activeService, clientSession.uid)}
                                className="rounded-lg bg-[#D4AF37] px-4 py-2 text-xs font-bold text-[#060608] hover:bg-[#E5C158] disabled:opacity-40"
                              >
                                Acreditar garantía y conformidad
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Client PDF Downloads */}
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold text-[#D4AF37]">DESCARGAR MIS DOCUMENTOS PDF</h4>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {(
                            [
                              ['orden_servicio', 'Orden de servicio'],
                              ['comprobante_recepcion', 'Comprobante recepción'],
                              ['comprobante_entrega', 'Comprobante entrega'],
                              ['garantia', 'Garantía'],
                              ['conformidad', 'Conformidad'],
                              ['reporte_historial', 'Historial PDF'],
                            ] as Array<[PdfDocumentType, string]>
                          ).map(([docType, label]) => (
                            <button
                              key={docType}
                              type="button"
                              onClick={() =>
                                void generateServicePdf({
                                  docType,
                                  service: activeService,
                                  settings,
                                  quote: activeQuote,
                                  history: serviceHistory,
                                })
                              }
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D4AF37]/25 bg-[#09090D] px-3 py-2 text-[11px] font-medium text-[#F5EFE0] hover:border-[#D4AF37]"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Real-time History */}
                      <div className="space-y-2 border-t border-[#D4AF37]/15 pt-4">
                        <h4 className="text-xs font-bold text-[#D4AF37]">BITÁCORA DE AVANCES</h4>
                        <div className="space-y-2 max-h-48 overflow-y-auto">
                          {serviceHistory.map((h) => (
                            <div key={h.id} className="text-xs flex justify-between gap-4 border-b border-[#D4AF37]/10 pb-1.5">
                              <div>
                                <span className="font-semibold text-[#F5EFE0]">{h.toStatus}</span>
                                {h.note && <p className="text-[#9D9583]">{h.note}</p>}
                              </div>
                              <span className="font-mono text-[11px] text-[#9D9583] shrink-0">
                                {new Date(h.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* =========================================================== */}
            {/* VIEW 2: SOLICITAR REPARACIÓN Y CITA A DOMICILIO */}
            {/* =========================================================== */}
            {view === 'solicitar' && (
              <form
                onSubmit={(e) => void handleSubmitRepairRequest(e)}
                className="mx-auto max-w-2xl rounded-2xl border border-[#D4AF37]/30 bg-[#0D0D13] p-6 sm:p-8 space-y-5"
              >
                <h3 className="font-display text-xl font-bold text-[#F3D878]">Solicitar reparación o mantenimiento</h3>

                {reqError && (
                  <div className="rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200">{reqError}</div>
                )}

                <div className="flex gap-2 p-1 rounded-lg bg-[#15151E]">
                  <button
                    type="button"
                    onClick={() => setReqMachineMode('existing')}
                    className={`flex-1 rounded-md py-2 text-xs font-semibold ${
                      reqMachineMode === 'existing' ? 'bg-[#D4AF37] text-[#060608]' : 'text-[#C9C1AD]'
                    }`}
                  >
                    Usar máquina registrada ({machines.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReqMachineMode('new')}
                    className={`flex-1 rounded-md py-2 text-xs font-semibold ${
                      reqMachineMode === 'new' ? 'bg-[#D4AF37] text-[#060608]' : 'text-[#C9C1AD]'
                    }`}
                  >
                    Registrar máquina nueva
                  </button>
                </div>

                {reqMachineMode === 'existing' && machines.length > 0 ? (
                  <div>
                    <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">Selecciona tu máquina</label>
                    <select
                      value={reqMachineId}
                      onChange={(e) => setReqMachineId(e.target.value)}
                      className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2.5 text-sm text-[#F5EFE0]"
                    >
                      {machines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.machineType} · {m.brand} {m.model || ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <select
                      value={reqNewType}
                      onChange={(e) => setReqNewType(e.target.value)}
                      className="rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2.5 text-sm text-[#F5EFE0]"
                    >
                      <option value="Recta industrial">Recta industrial</option>
                      <option value="Overlock">Overlock</option>
                      <option value="Collarete">Collarete</option>
                      <option value="Bordadora">Bordadora</option>
                      <option value="Doméstica mecánica">Doméstica mecánica</option>
                      <option value="Doméstica electrónica">Doméstica electrónica</option>
                    </select>
                    <input
                      type="text"
                      required={reqMachineMode === 'new' || machines.length === 0}
                      value={reqNewBrand}
                      onChange={(e) => setReqNewBrand(e.target.value)}
                      placeholder="Marca"
                      className="rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2.5 text-sm text-[#F5EFE0]"
                    />
                    <input
                      type="text"
                      value={reqNewModel}
                      onChange={(e) => setReqNewModel(e.target.value)}
                      placeholder="Modelo (opcional)"
                      className="rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2.5 text-sm text-[#F5EFE0]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">Tipo de servicio</label>
                  <select
                    value={reqServiceType}
                    onChange={(e) => setReqServiceType(e.target.value)}
                    className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2.5 text-sm text-[#F5EFE0]"
                  >
                    <option value="Reparación por falla">Reparación por falla</option>
                    <option value="Mantenimiento preventivo y limpieza">Mantenimiento preventivo y limpieza</option>
                    <option value="Diagnóstico y cotización">Diagnóstico y cotización</option>
                    <option value="Ajuste de tiempo y tensión">Ajuste de tiempo y tensión</option>
                    <option value="Cambio de refacciones">Cambio de refacciones</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">Describe la falla</label>
                  <textarea
                    required
                    minLength={3}
                    rows={3}
                    value={reqFault}
                    onChange={(e) => setReqFault(e.target.value)}
                    placeholder="Ej. Rompe el hilo superior, salta puntadas o hace ruido al acelerar..."
                    className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2.5 text-sm text-[#F5EFE0]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">Adjuntar fotografía (opcional)</label>
                  <label className="flex items-center gap-2 rounded-lg border border-dashed border-[#D4AF37]/40 bg-[#07070A] p-3 text-xs text-[#C9C1AD] cursor-pointer hover:border-[#D4AF37]">
                    <ImagePlus className="w-4 h-4 text-[#D4AF37]" />
                    <span>{reqPhotoFile ? reqPhotoFile.name : 'Seleccionar fotografía de tu máquina o falla'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => setReqPhotoFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                {/* Modality & Home Scheduling */}
                <div className="space-y-3 border-t border-[#D4AF37]/15 pt-4">
                  <label className="block text-xs font-semibold text-[#D8D0BE]">Modalidad de atención</label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setReqModality('taller');
                        setReqUrgent(false);
                        setReqAddress('');
                      }}
                      className={`rounded-xl border p-3 text-left text-xs ${
                        reqModality === 'taller'
                          ? 'border-[#D4AF37] bg-[#161620] text-[#F8E49C]'
                          : 'border-[#D4AF37]/20 text-[#C9C1AD]'
                      }`}
                    >
                      <p className="font-bold">Servicio en Taller</p>
                      <p className="opacity-80 mt-0.5">Entrega directa en Talleres Medina</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setReqModality('domicilio')}
                      className={`rounded-xl border p-3 text-left text-xs ${
                        reqModality === 'domicilio'
                          ? 'border-[#D4AF37] bg-[#161620] text-[#F8E49C]'
                          : 'border-[#D4AF37]/20 text-[#C9C1AD]'
                      }`}
                    >
                      <p className="font-bold">Servicio a Domicilio</p>
                      <p className="opacity-80 mt-0.5">Agenda cita en calendario disponible</p>
                    </button>
                  </div>

                  {reqModality === 'domicilio' && (
                    <div className="rounded-xl border border-[#D4AF37]/30 bg-[#12121A] p-4 space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">
                          Domicilio para el servicio a domicilio *
                        </label>
                        <textarea
                          required={reqModality === 'domicilio'}
                          minLength={5}
                          rows={2}
                          value={reqAddress}
                          onChange={(e) => setReqAddress(e.target.value)}
                          placeholder="Calle, número exterior/interior, colonia, municipio y referencias"
                          className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3.5 py-2 text-sm text-[#F5EFE0]"
                        />
                      </div>

                      <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reqUrgent}
                          onChange={(e) => {
                            setReqUrgent(e.target.checked);
                            setReqApptSlot('');
                          }}
                          className="mt-0.5"
                        />
                        <div>
                          <span className="font-bold text-red-400">
                            Solicitar servicio urgente para hoy mismo (10:00 a. m. a 5:00 p. m.)
                          </span>
                          <p className="text-[#B3AA95] mt-0.5">
                            Aplica recargo adicional de <strong>$200 MXN</strong>, sujeto a disponibilidad y confirmación del técnico.
                          </p>
                        </div>
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">
                            {reqUrgent ? 'Fecha (Hoy)' : 'Fecha (mín. 24h anticipación)'}
                          </label>
                          <input
                            type="date"
                            disabled={reqUrgent}
                            min={reqUrgent ? getTodayDateISO() : getTomorrowDateISO()}
                            value={reqUrgent ? getTodayDateISO() : reqApptDate}
                            onChange={(e) => {
                              setReqApptDate(e.target.value);
                              setReqApptSlot('');
                            }}
                            className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2 text-sm text-[#F5EFE0] disabled:opacity-60"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#D8D0BE] mb-1">Horarios disponibles</label>
                          <div className="flex flex-wrap gap-1.5">
                            {availableSlots.length === 0 ? (
                              <p className="text-xs text-amber-300">
                                Sin horarios disponibles para esta fecha. Elige otro día.
                              </p>
                            ) : (
                              availableSlots.map((slot) => (
                                <button
                                  key={slot}
                                  type="button"
                                  onClick={() => setReqApptSlot(slot)}
                                  className={`rounded-md border px-2.5 py-1.5 font-mono text-xs font-semibold ${
                                    reqApptSlot === slot
                                      ? 'border-[#D4AF37] bg-[#D4AF37] text-[#060608]'
                                      : 'border-[#D4AF37]/30 text-[#F5EFE0] hover:border-[#D4AF37]'
                                  }`}
                                >
                                  <Clock className="w-3 h-3 inline mr-1" />
                                  {slot}
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={reqSubmitting}
                  className="w-full rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#B88D1E] py-3 text-sm font-bold text-[#060608] hover:brightness-105 disabled:opacity-50"
                >
                  {reqSubmitting ? 'Enviando solicitud...' : 'Enviar solicitud y generar número de servicio'}
                </button>
              </form>
            )}

            {/* =========================================================== */}
            {/* VIEW 3: MIS MÁQUINAS */}
            {/* =========================================================== */}
            {view === 'maquinas' && (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                <div className="md:col-span-7 space-y-3">
                  <h3 className="text-sm font-bold text-[#F3D878]">Máquinas registradas en tu cuenta</h3>
                  {machines.map((m) => (
                    <div key={m.id} className="rounded-xl border border-[#D4AF37]/25 bg-[#0D0D13] p-4 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-[#F6E3A1] flex items-center gap-2">
                          <Wrench className="w-4 h-4 text-[#D4AF37]" />
                          {m.machineType} · {m.brand}
                        </p>
                        {m.model && <p className="text-xs text-[#B3AA95] mt-0.5">Modelo: {m.model}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setReqMachineMode('existing');
                          setReqMachineId(m.id);
                          setView('solicitar');
                        }}
                        className="rounded-lg border border-[#D4AF37]/40 px-3 py-1.5 text-xs font-semibold text-[#F3D878] hover:bg-[#17171F]"
                      >
                        Solicitar servicio
                      </button>
                    </div>
                  ))}
                </div>

                <form onSubmit={(e) => void handleAddExtraMachine(e)} className="md:col-span-5 rounded-xl border border-[#D4AF37]/25 bg-[#0D0D13] p-5 space-y-3 h-fit">
                  <h3 className="text-sm font-bold text-[#F3D878] flex items-center gap-1.5">
                    <Plus className="w-4 h-4" />
                    Agregar otra máquina
                  </h3>
                  <select
                    value={newMachType}
                    onChange={(e) => setNewMachType(e.target.value)}
                    className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2 text-sm text-[#F5EFE0]"
                  >
                    <option value="Recta industrial">Recta industrial</option>
                    <option value="Overlock">Overlock</option>
                    <option value="Collarete">Collarete</option>
                    <option value="Bordadora">Bordadora</option>
                    <option value="Doméstica mecánica">Doméstica mecánica</option>
                    <option value="Doméstica electrónica">Doméstica electrónica</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={newMachBrand}
                    onChange={(e) => setNewMachBrand(e.target.value)}
                    placeholder="Marca (ej. Juki, Brother)"
                    className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2 text-sm text-[#F5EFE0]"
                  />
                  <input
                    type="text"
                    value={newMachModel}
                    onChange={(e) => setNewMachModel(e.target.value)}
                    placeholder="Modelo (opcional)"
                    className="w-full rounded-lg border border-[#D4AF37]/30 bg-[#07070A] px-3 py-2 text-sm text-[#F5EFE0]"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-[#D4AF37] py-2.5 text-xs font-bold text-[#060608] hover:bg-[#E5C158]"
                  >
                    Registrar máquina
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
