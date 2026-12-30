import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  db,
  doc,
  handleFirestoreError,
  limit,
  onSnapshot,
  OperationType,
  orderBy,
  query,
  updateDoc,
  where,
} from '../../services/localDb';
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clapperboard,
  ClipboardList,
  Download,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Trash2,
  Users,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import {
  createBlockedSlot,
  createExpense,
  createMachineRecord,
  createServiceOrderTransaction,
  DEFAULT_WARRANTY_TERMS,
  deleteBlockedSlot,
  deleteClientWithRelations,
  deleteExpense,
  deleteServiceWithRelations,
  markNotificationRead,
  saveClientProfile,
  updateClientProfile,
  updateServiceOrderAdmin,
  upsertWorkshopSettings,
} from '../../services/firestoreService';
import {
  clearCustomNotificationSound,
  loadNotificationPrefs,
  requestDeviceNotificationPermission,
  saveCustomNotificationSound,
  saveNotificationPrefs,
  triggerDeviceNotification,
} from '../../services/notificationService';
import { exportStatsReportPdf } from '../../services/pdfService';
import {
  AppNotification,
  Appointment,
  BlockedSlot,
  CatalogItem,
  ClientProfile,
  Expense,
  Machine,
  Modality,
  Quote,
  ServiceOrder,
  WorkshopSettings,
} from '../../types';
import { generateSecureToken, getTodayDateISO, NORMAL_TIME_SLOTS } from '../../utils/scheduling';
import { PWAInstallButton } from '../PWAInstallButton';
import { BlogManagerModule } from './BlogManagerModule';
import { QuotesModule } from './QuotesModule';
import { ServiceDetailModal } from './ServiceDetailModal';

type AdminTab =
  | 'portal'
  | 'seguimiento'
  | 'estados'
  | 'cotizaciones'
  | 'agenda'
  | 'clientes'
  | 'blog'
  | 'whatsapp'
  | 'reportes';

interface AdminPortalProps {
  adminUsername?: string;
  adminBearerToken: string | null;
  onAdminLogout: () => void;
  onExitToHome: () => void;
}

const ACTIVE_STATUSES = new Set([
  'Solicitud recibida',
  'En revisión',
  'Servicio aceptado',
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
]);

const PENDING_STATUSES = new Set([
  'Solicitud recibida',
  'En revisión',
  'Esperando autorización del cliente',
  'Pendiente de pago',
]);

const FINISHED_STATUSES = new Set([
  'Reparación terminada',
  'Lista para entregar',
  'Máquina entregada',
  'Garantía y conformidad acreditadas',
  'Servicio cerrado',
]);

export const AdminPortal: React.FC<AdminPortalProps> = ({
  adminUsername,
  adminBearerToken,
  onAdminLogout,
  onExitToHome,
}) => {
  const [activeTab, setActiveTabState] = useState<AdminTab>('portal');
  const setActiveTab = (nextTab: AdminTab) => {
    setActiveTabState((prev) => {
      if (prev !== nextTab && typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('tab', nextTab);
        window.history.pushState({ ...(window.history.state || {}), cmView: 'admin', cmAdminTab: nextTab }, '', url.toString());
      }
      return nextTab;
    });
  };
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const tab = event.state?.cmAdminTab;
      if (
        tab === 'portal' ||
        tab === 'seguimiento' ||
        tab === 'estados' ||
        tab === 'cotizaciones' ||
        tab === 'agenda' ||
        tab === 'clientes' ||
        tab === 'blog' ||
        tab === 'whatsapp' ||
        tab === 'reportes'
      ) {
        setActiveTabState(tab);
      } else {
        setActiveTabState('portal');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live Firestore state
  const [services, setServices] = useState<ServiceOrder[]>([]);
  const [clients, setClients] = useState<ClientProfile[]>([]);
  const [machines, setMachines] = useState<Machine[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [catalogItems, setCatalogItems] = useState<CatalogItem[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<BlockedSlot[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<WorkshopSettings | null>(null);

  // Portal stat filter
  const [portalFilter, setPortalFilter] = useState<'activos' | 'pendientes' | 'urgentes' | 'terminados'>('activos');
  const [selectedService, setSelectedService] = useState<ServiceOrder | null>(null);

  // Search & modals
  const [serviceSearch, setServiceSearch] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [selectedClientDetail, setSelectedClientDetail] = useState<ClientProfile | null>(null);
  const [editingClient, setEditingClient] = useState<ClientProfile | null>(null);
  const [confirmDeleteClient, setConfirmDeleteClient] = useState<ClientProfile | null>(null);
  const [confirmDeleteService, setConfirmDeleteService] = useState<ServiceOrder | null>(null);
  const [rejectModalService, setRejectModalService] = useState<ServiceOrder | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState('');

  // Manual new client / new service modal
  const [showNewClientModal, setShowNewClientModal] = useState(false);
  const [ncName, setNcName] = useState('');
  const [ncPhone, setNcPhone] = useState('');
  const [ncPremium, setNcPremium] = useState(false);
  const [ncNotes, setNcNotes] = useState('');
  const [ncMachineType, setNcMachineType] = useState('Recta industrial');
  const [ncMachineBrand, setNcMachineBrand] = useState('');
  const [ncMachineModel, setNcMachineModel] = useState('');

  const [showNewServiceModal, setShowNewServiceModal] = useState(false);
  const [nsClientId, setNsClientId] = useState('');
  const [nsMachineId, setNsMachineId] = useState('');
  const [nsServiceType, setNsServiceType] = useState('Mantenimiento general');
  const [nsFault, setNsFault] = useState('');
  const [nsModality, setNsModality] = useState<Modality>('taller');
  const [nsUrgent, setNsUrgent] = useState(false);

  // Agenda block form
  const [blockDate, setBlockDate] = useState(getTodayDateISO());
  const [blockSlot, setBlockSlot] = useState('all');
  const [blockReason, setBlockReason] = useState('');

  // Settings & WhatsApp & Device notifications
  const [wsForm, setWsForm] = useState<WorkshopSettings>({
    workshopName: 'Máquinas de Coser CM – Talleres Medina',
    adminWhatsapp: '',
    phone: '',
    address: '',
    warrantyTerms: DEFAULT_WARRANTY_TERMS,
    urgentSurcharge: 200,
    whatsappAutoEnabled: false,
    notifyOnNewRequest: true,
    notifyOnNewQuote: true,
    notifyOnAppointment: true,
    notifyOnQuoteAccepted: true,
    notifyOnDelivery: true,
    updatedAt: '',
  });
  const [waApiStatus, setWaApiStatus] = useState<{ configured: boolean; provider: string } | null>(null);
  const [notifPrefs, setNotifPrefs] = useState(loadNotificationPrefs);
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const prevNotifCountRef = useRef<number | null>(null);

  // Reports & Expenses
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [expCategory, setExpCategory] = useState<Expense['category']>('refacciones');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(getTodayDateISO());

  // Attach real-time Firestore listeners
  useEffect(() => {
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'services'), orderBy('serviceNumber', 'desc'), limit(200)),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as ServiceOrder);
          setServices(list);
          setSelectedService((prev) => (prev ? list.find((s) => s.id === prev.id) || null : null));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'services'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'clients'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => setClients(snap.docs.map((d) => d.data() as ClientProfile)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'clients'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'machines'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => setMachines(snap.docs.map((d) => d.data() as Machine)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'machines'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'quotes'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => setQuotes(snap.docs.map((d) => d.data() as Quote)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'quotes'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'catalogItems'), orderBy('name', 'asc'), limit(200)),
        (snap) => setCatalogItems(snap.docs.map((d) => d.data() as CatalogItem)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'catalogItems'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'blockedSlots'), orderBy('date', 'asc'), limit(200)),
        (snap) => setBlockedSlots(snap.docs.map((d) => d.data() as BlockedSlot)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'blockedSlots'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'appointments'), orderBy('date', 'asc'), limit(200)),
        (snap) => setAppointments(snap.docs.map((d) => d.data() as Appointment)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'appointments'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'expenses'), orderBy('date', 'desc'), limit(200)),
        (snap) => setExpenses(snap.docs.map((d) => d.data() as Expense)),
        (err) => handleFirestoreError(err, OperationType.LIST, 'expenses'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('targetRole', '==', 'admin'),
          orderBy('createdAt', 'desc'),
          limit(50),
        ),
        (snap) => {
          const items = snap.docs.map((d) => d.data() as AppNotification);
          setNotifications(items);
          const unread = items.filter((n) => !n.read);
          if (prevNotifCountRef.current !== null && unread.length > prevNotifCountRef.current) {
            const newest = unread[0];
            if (newest) {
              void triggerDeviceNotification(newest.title, newest.message);
            }
          }
          prevNotifCountRef.current = unread.length;
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
      ),
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'workshopSettings', 'main'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as WorkshopSettings;
            setSettings(data);
            setWsForm(data);
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'workshopSettings/main'),
      ),
    );

    return () => unsubs.forEach((u) => u());
  }, []);

  useEffect(() => {
    if (!adminBearerToken || adminBearerToken.startsWith('local.')) return;
    fetch('/api/whatsapp/status', {
      headers: { Authorization: `Bearer ${adminBearerToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { configured?: boolean; provider?: string } | null) => {
        if (!data) return;
        setWaApiStatus({
          configured: Boolean(data.configured),
          provider: data.provider || 'Enlace directo wa.me (manual)',
        });
      })
      .catch(() => {});
  }, [adminBearerToken]);

  // Dynamic Portal Statistics
  const activeServices = useMemo(
    () => services.filter((s) => ACTIVE_STATUSES.has(s.status) && !s.isRejected),
    [services],
  );
  const pendingServices = useMemo(
    () => services.filter((s) => PENDING_STATUSES.has(s.status) && !s.isRejected),
    [services],
  );
  const urgentServices = useMemo(
    () => services.filter((s) => s.isUrgent && !s.isRejected && s.status !== 'Servicio cerrado'),
    [services],
  );
  const finishedServices = useMemo(
    () => services.filter((s) => FINISHED_STATUSES.has(s.status)),
    [services],
  );

  const portalList = useMemo(() => {
    if (portalFilter === 'activos') return activeServices;
    if (portalFilter === 'pendientes') return pendingServices;
    if (portalFilter === 'urgentes') return urgentServices;
    return finishedServices;
  }, [portalFilter, activeServices, pendingServices, urgentServices, finishedServices]);

  const filteredServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      (s) =>
        String(s.serviceNumber).includes(q) ||
        s.clientName.toLowerCase().includes(q) ||
        s.clientPhone.includes(q) ||
        s.machineBrand.toLowerCase().includes(q) ||
        s.status.toLowerCase().includes(q),
    );
  }, [services, serviceSearch]);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q));
  }, [clients, clientSearch]);

  // Date-filtered reports
  const reportMetrics = useMemo(() => {
    const inRange = (iso: string) => {
      const d = iso.slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      return true;
    };
    const rServices = services.filter((s) => inRange(s.createdAt));
    const rQuotes = quotes.filter((q) => inRange(q.createdAt));
    const rExpenses = expenses.filter((e) => inRange(e.date));

    const revenue = rServices.reduce((acc, s) => {
      if (s.paymentStatus === 'pagado') return acc + (s.paymentAmount || s.totalCost || 0);
      return acc;
    }, 0);
    const expensesTotal = rExpenses.reduce((acc, e) => acc + e.amount, 0);
    const partsTotal = rServices.reduce((acc, s) => acc + (s.partsCost || 0), 0);
    const laborTotal = rServices.reduce((acc, s) => acc + (s.laborCost || 0), 0);

    return {
      totalRequests: rServices.length,
      activeJobs: rServices.filter((s) => ACTIVE_STATUSES.has(s.status) && !s.isRejected).length,
      pendingJobs: rServices.filter((s) => PENDING_STATUSES.has(s.status) && !s.isRejected).length,
      urgentJobs: rServices.filter((s) => s.isUrgent && !s.isRejected).length,
      rejectedJobs: rServices.filter((s) => s.isRejected || s.status === 'Servicio rechazado').length,
      finishedJobs: rServices.filter((s) => s.status === 'Reparación terminada' || s.status === 'Lista para entregar').length,
      deliveredJobs: rServices.filter(
        (s) =>
          s.status === 'Máquina entregada' ||
          s.status === 'Garantía y conformidad acreditadas' ||
          s.status === 'Servicio cerrado',
      ).length,
      pendingQuotes: rQuotes.filter((q) => q.status === 'enviada').length,
      acceptedQuotes: rQuotes.filter((q) => q.status === 'aceptada').length,
      revenue,
      expensesTotal,
      partsTotal,
      laborTotal,
      filteredExpenses: rExpenses,
    };
  }, [services, quotes, expenses, dateFrom, dateTo]);

  const unreadNotifs = notifications.filter((n) => !n.read);

  // Handlers
  const handleCreateManualClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ncName.trim() || !ncPhone.trim()) return;
    const clientUid = `cli_${generateSecureToken(12)}`;
    const createdClient = await saveClientProfile({
      id: clientUid,
      ownerUid: clientUid,
      name: ncName,
      phone: ncPhone,
      isPremium: ncPremium,
      notes: ncNotes,
    });
    if (ncMachineBrand.trim()) {
      await createMachineRecord({
        clientId: createdClient.id,
        ownerUid: createdClient.ownerUid,
        machineType: ncMachineType,
        brand: ncMachineBrand,
        model: ncMachineModel,
      });
    }
    setNcName('');
    setNcPhone('');
    setNcNotes('');
    setNcMachineBrand('');
    setNcMachineModel('');
    setShowNewClientModal(false);
  };

  const handleCreateManualService = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clients.find((c) => c.id === nsClientId);
    const machine = machines.find((m) => m.id === nsMachineId);
    if (!client || !machine || !nsFault.trim()) return;

    await createServiceOrderTransaction({
      clientId: client.id,
      ownerUid: client.ownerUid,
      clientName: client.name,
      clientPhone: client.phone,
      machineId: machine.id,
      machineType: machine.machineType,
      machineBrand: machine.brand,
      machineModel: machine.model,
      faultDescription: nsFault,
      requestedServiceType: nsServiceType,
      modality: nsModality,
      isUrgent: nsUrgent,
      actorRole: 'admin',
      actorName: 'Técnico Medina',
    });
    setNsFault('');
    setShowNewServiceModal(false);
  };

  const handleSaveWorkshopSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await upsertWorkshopSettings(wsForm);
    setSettingsSavedMsg('Preferencias guardadas en la base de datos.');
    setTimeout(() => setSettingsSavedMsg(null), 3000);
  };

  const handleEnableDeviceNotifications = async () => {
    const perm = await requestDeviceNotificationPermission();
    setBrowserPerm(perm);
    const next = { ...notifPrefs, enabled: perm === 'granted' ? true : !notifPrefs.enabled };
    setNotifPrefs(next);
    saveNotificationPrefs(next);
  };

  const handleUploadSound = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const soundName = await saveCustomNotificationSound(file);
    const next = { ...notifPrefs, soundName };
    setNotifPrefs(next);
    saveNotificationPrefs(next);
    e.target.value = '';
  };

  const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'portal', label: 'Portal', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'seguimiento', label: 'Registro y seguimiento', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'estados', label: 'Máquinas y estados', icon: <Wrench className="w-4 h-4" /> },
    { id: 'cotizaciones', label: 'Cotizaciones', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'agenda', label: 'Agenda y bloqueos', icon: <CalendarClock className="w-4 h-4" /> },
    { id: 'clientes', label: 'Clientes', icon: <Users className="w-4 h-4" /> },
    { id: 'blog', label: 'Blog y ofertas', icon: <Clapperboard className="w-4 h-4" /> },
    { id: 'whatsapp', label: 'WhatsApp y avisos', icon: <MessageSquare className="w-4 h-4" /> },
    { id: 'reportes', label: 'Reportes y finanzas', icon: <BarChart3 className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-neutral-200 bg-white">
        <div className="p-5 border-b border-neutral-200">
          <p className="font-display text-base font-bold text-neutral-950">Talleres Medina CM</p>
          <p className="text-xs text-neutral-500 mt-0.5">Portal del Administrador Técnico</p>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                activeTab === item.id
                  ? 'bg-neutral-950 text-white'
                  : 'text-neutral-700 hover:bg-neutral-100 hover:text-neutral-950'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-neutral-200 space-y-2">
          <PWAInstallButton variant="light" />
          <p className="text-[11px] text-neutral-500 truncate">{adminUsername || 'Administrador técnico'}</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onExitToHome}
              className="flex-1 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Portada
            </button>
            <button
              type="button"
              onClick={onAdminLogout}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 bg-slate-50">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-neutral-200 bg-white px-4 sm:px-6 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden rounded-lg border border-neutral-200 p-2 text-neutral-700"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-lg font-bold text-neutral-950 truncate">
              {NAV_ITEMS.find((n) => n.id === activeTab)?.label}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('whatsapp')}
              className="relative rounded-lg border border-neutral-200 p-2 text-neutral-700 hover:bg-neutral-100"
              title="Notificaciones"
            >
              <Bell className="w-4 h-4" />
              {unreadNotifs.length > 0 && (
                <span className="absolute -top-1 -right-1 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white tabular-nums">
                  {unreadNotifs.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowNewServiceModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Nuevo servicio
            </button>
          </div>
        </header>

        {/* Mobile Drawer Nav */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-neutral-200 bg-white p-3 space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                  activeTab === item.id ? 'bg-neutral-950 text-white' : 'text-neutral-700 hover:bg-neutral-100'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {/* =============================================================== */}
          {/* TAB 1: PORTAL (ESTADÍSTICAS DINÁMICAS) */}
          {/* =============================================================== */}
          {activeTab === 'portal' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => setPortalFilter('activos')}
                  className={`text-left rounded-xl border p-5 bg-white transition-all ${
                    portalFilter === 'activos' ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-neutral-200 hover:border-neutral-400'
                  }`}
                >
                  <p className="text-xs font-semibold text-neutral-500">Trabajos activos</p>
                  <p className="font-mono text-3xl font-bold text-emerald-700 mt-2 tabular-nums">
                    {activeServices.length}
                  </p>
                  <p className="text-xs text-neutral-500 mt-1">Clic para ver listado</p>
                </button>

                <button
                  type="button"
                  onClick={() => setPortalFilter('pendientes')}
                  className={`text-left rounded-xl border p-5 bg-white transition-all ${
                    portalFilter === 'pendientes' ? 'border-neutral-950 ring-1 ring-neutral-950' : 'border-neutral-200 hover:border-neutral-400'
                  }`}
                >
                  <p className="text-xs font-semibold text-neutral-500">Trabajos pendientes</p>
                  <p className="font-mono text-3xl font-bold text-neutral-950 mt-2 tabular-nums">
                    {pendingServices.length}
                  </p>
                  <p className="text-xs text-neutral-500 mt-1">Solicitudes o autorizaciones</p>
                </button>

                <button
                  type="button"
                  onClick={() => setPortalFilter('urgentes')}
                  className={`text-left rounded-xl border p-5 bg-white transition-all ${
                    portalFilter === 'urgentes' ? 'border-red-600 ring-1 ring-red-600 bg-red-50/40' : 'border-red-200 hover:border-red-400'
                  }`}
                >
                  <p className="text-xs font-bold text-red-700">Trabajos urgentes</p>
                  <p className="font-mono text-3xl font-bold text-red-600 mt-2 tabular-nums">
                    {urgentServices.length}
                  </p>
                  <p className="text-xs text-red-700 mt-1">Atención prioritaria mismo día</p>
                </button>

                <button
                  type="button"
                  onClick={() => setPortalFilter('terminados')}
                  className={`text-left rounded-xl border p-5 bg-white transition-all ${
                    portalFilter === 'terminados' ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-neutral-200 hover:border-neutral-400'
                  }`}
                >
                  <p className="text-xs font-semibold text-neutral-500">Terminados y entregas</p>
                  <p className="font-mono text-3xl font-bold text-neutral-950 mt-2 tabular-nums">
                    {finishedServices.length}
                  </p>
                  <p className="text-xs text-neutral-500 mt-1">Listas, entregadas o cerradas</p>
                </button>
              </div>

              {/* Filtered Portal Service List */}
              <div className="rounded-xl border border-neutral-200 bg-white overflow-hidden">
                <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200">
                  <h2 className="text-sm font-bold text-neutral-950">
                    Listado: {portalFilter === 'activos' ? 'Trabajos activos' : portalFilter === 'pendientes' ? 'Trabajos pendientes' : portalFilter === 'urgentes' ? 'Trabajos urgentes' : 'Terminados y entregas'} ({portalList.length})
                  </h2>
                </div>
                {portalList.length === 0 ? (
                  <p className="p-6 text-sm text-neutral-500">No hay servicios en esta categoría actualmente.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-600">
                        <tr>
                          <th className="p-3.5">Servicio</th>
                          <th className="p-3.5">Cliente</th>
                          <th className="p-3.5">Máquina</th>
                          <th className="p-3.5">Modalidad</th>
                          <th className="p-3.5">Estado</th>
                          <th className="p-3.5 text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {portalList.map((svc) => (
                          <tr key={svc.id} className={svc.isUrgent ? 'bg-red-50/50' : 'hover:bg-neutral-50'}>
                            <td className="p-3.5 font-mono font-bold tabular-nums">
                              #{svc.serviceNumber}{' '}
                              {svc.isUrgent && <span className="ml-1 text-xs font-bold text-red-600">URGENTE</span>}
                            </td>
                            <td className="p-3.5">
                              <p className="font-semibold text-neutral-900">{svc.clientName}</p>
                              <p className="text-xs text-neutral-500 font-mono">{svc.clientPhone}</p>
                            </td>
                            <td className="p-3.5 text-neutral-700">
                              {svc.machineType} · {svc.machineBrand}
                            </td>
                            <td className="p-3.5 text-xs text-neutral-700">
                              {svc.modality === 'domicilio' ? `Domicilio (${svc.appointmentDate || 'Por agendar'})` : 'En taller'}
                            </td>
                            <td className="p-3.5">
                              <span
                                className={`text-xs font-semibold ${
                                  svc.isRejected || svc.status === 'Servicio rechazado'
                                    ? 'text-red-700'
                                    : FINISHED_STATUSES.has(svc.status)
                                      ? 'text-emerald-700'
                                      : 'text-neutral-800'
                                }`}
                              >
                                {svc.status}
                              </span>
                            </td>
                            <td className="p-3.5 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedService(svc)}
                                className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-900 hover:bg-neutral-100"
                              >
                                Abrir expediente
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Recent Alerts */}
              {unreadNotifs.length > 0 && (
                <div className="rounded-xl border border-neutral-200 bg-white p-5 space-y-3">
                  <h3 className="text-sm font-bold text-neutral-950">Avisos recientes sin leer</h3>
                  <div className="space-y-2">
                    {unreadNotifs.slice(0, 5).map((n) => (
                      <div key={n.id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 border border-neutral-200 p-3 text-xs">
                        <div>
                          <p className="font-bold text-neutral-900">{n.title}</p>
                          <p className="text-neutral-600">{n.message}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className="rounded border border-neutral-300 bg-white px-2.5 py-1 font-semibold text-neutral-700 hover:bg-neutral-100 shrink-0"
                        >
                          Marcar leído
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: REGISTRO Y SEGUIMIENTO DE MÁQUINAS */}
          {/* =============================================================== */}
          {activeTab === 'seguimiento' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[240px] max-w-md">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={serviceSearch}
                    onChange={(e) => setServiceSearch(e.target.value)}
                    placeholder="Buscar por #1324, cliente, teléfono, marca o estado..."
                    className="w-full rounded-lg border border-neutral-300 bg-white pl-9 pr-3 py-2 text-sm"
                  />
                </div>
                <span className="text-xs text-neutral-500">Mostrando {filteredServices.length} registros</span>
              </div>

              <div className="rounded-xl border border-neutral-200 bg-white overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-neutral-50 border-b border-neutral-200 text-xs text-neutral-600">
                    <tr>
                      <th className="p-3.5">N.º Servicio</th>
                      <th className="p-3.5">Cliente / Tel.</th>
                      <th className="p-3.5">Máquina</th>
                      <th className="p-3.5">Servicio / Modalidad</th>
                      <th className="p-3.5">Fecha solicitud</th>
                      <th className="p-3.5">Total / Pago</th>
                      <th className="p-3.5">Estado actual</th>
                      <th className="p-3.5 text-right">Expediente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredServices.map((svc) => (
                      <tr key={svc.id} className={svc.isUrgent ? 'bg-red-50/40' : 'hover:bg-neutral-50'}>
                        <td className="p-3.5 font-mono font-bold tabular-nums">
                          #{svc.serviceNumber}
                          {svc.isUrgent && <span className="block text-[11px] font-bold text-red-600">URGENTE</span>}
                        </td>
                        <td className="p-3.5">
                          <p className="font-semibold text-neutral-900">{svc.clientName}</p>
                          <p className="text-xs text-neutral-500 font-mono">{svc.clientPhone}</p>
                        </td>
                        <td className="p-3.5">
                          <p className="font-medium">{svc.machineType}</p>
                          <p className="text-xs text-neutral-500">
                            {svc.machineBrand} {svc.machineModel || ''}
                          </p>
                        </td>
                        <td className="p-3.5 text-xs">
                          <p className="font-medium">{svc.requestedServiceType}</p>
                          <p className="text-neutral-500">{svc.modality === 'domicilio' ? 'A domicilio' : 'En taller'}</p>
                        </td>
                        <td className="p-3.5 font-mono text-xs text-neutral-600">
                          {new Date(svc.createdAt).toLocaleDateString('es-MX')}
                        </td>
                        <td className="p-3.5 font-mono text-xs tabular-nums">
                          <p className="font-semibold">${(svc.totalCost ?? (svc.isUrgent ? 200 : 0)).toFixed(2)}</p>
                          <p className={svc.paymentStatus === 'pagado' ? 'text-emerald-700 font-semibold' : 'text-neutral-500'}>
                            {svc.paymentStatus === 'pagado' ? `Pagado (${svc.paymentMethod})` : 'Pendiente'}
                          </p>
                        </td>
                        <td className="p-3.5 text-xs font-semibold">
                          <span className={svc.isRejected ? 'text-red-700' : 'text-neutral-900'}>{svc.status}</span>
                        </td>
                        <td className="p-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedService(svc)}
                            className="rounded-lg bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800"
                          >
                            Gestionar
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredServices.length === 0 && (
                      <tr>
                        <td colSpan={8} className="p-8 text-center text-neutral-500">
                          No hay servicios registrados con ese criterio.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: MÁQUINAS Y CONTROL DE ESTADOS */}
          {/* =============================================================== */}
          {activeTab === 'estados' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-neutral-200 bg-white p-5">
                <h2 className="text-base font-bold text-neutral-950">Control rápido de estados y movimientos</h2>
                <p className="text-xs text-neutral-500 mt-1">
                  Cada acción actualiza las estadísticas del Portal Principal y el seguimiento en tiempo real del cliente.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {services.map((svc) => (
                  <div
                    key={svc.id}
                    className={`rounded-xl border bg-white p-5 space-y-4 ${
                      svc.isUrgent ? 'border-red-300' : 'border-neutral-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-base font-bold tabular-nums">#{svc.serviceNumber}</span>
                          {svc.isUrgent && <span className="text-xs font-bold text-red-600">URGENTE</span>}
                        </div>
                        <p className="text-sm font-semibold text-neutral-900 mt-0.5">
                          {svc.clientName} · {svc.machineBrand} {svc.machineType}
                        </p>
                        <p className="text-xs text-neutral-500">
                          Estado: <strong className="text-neutral-900">{svc.status}</strong> · Actualizado:{' '}
                          {new Date(svc.updatedAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteService(svc)}
                        className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                        title="Eliminar registro permanentemente"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void updateServiceOrderAdmin(
                            svc,
                            { status: 'Máquina recibida' },
                            'Máquina recibida en taller.',
                          )
                        }
                        className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        Máquina recibida
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateServiceOrderAdmin(
                            svc,
                            { status: 'Máquina entregada', deliveryDate: new Date().toISOString() },
                            'Máquina entregada al cliente.',
                          )
                        }
                        className="rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        Máquina entregada
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateServiceOrderAdmin(
                            svc,
                            { isUrgent: !svc.isUrgent, urgentSurcharge: !svc.isUrgent ? 200 : 0 },
                            !svc.isUrgent ? 'Marcado como trabajo urgente.' : 'Urgencia retirada.',
                          )
                        }
                        className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                      >
                        {svc.isUrgent ? 'Quitar urgente' : 'Máquina urgente'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectModalService(svc);
                          setRejectReasonInput(svc.rejectionReason || '');
                        }}
                        className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        Máquina rechazada
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedService(svc)}
                      className="w-full rounded-lg border border-neutral-300 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
                    >
                      Ver historial completo, fotos y 18 etapas
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 4: COTIZACIONES */}
          {/* =============================================================== */}
          {activeTab === 'cotizaciones' && (
            <QuotesModule
              services={services}
              quotes={quotes}
              catalogItems={catalogItems}
              settings={settings}
              adminBearerToken={adminBearerToken}
            />
          )}

          {/* =============================================================== */}
          {/* TAB 5: AGENDA Y BLOQUEOS */}
          {/* =============================================================== */}
          {activeTab === 'agenda' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 rounded-xl border border-neutral-200 bg-white p-5 space-y-4">
                <h2 className="text-base font-bold text-neutral-950">Bloquear días u horarios no disponibles</h2>
                <p className="text-xs text-neutral-500">
                  Los horarios bloqueados desaparecerán automáticamente del calendario del Portal de Clientes.
                </p>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Fecha</label>
                    <input
                      type="date"
                      value={blockDate}
                      onChange={(e) => setBlockDate(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Horario</label>
                    <select
                      value={blockSlot}
                      onChange={(e) => setBlockSlot(e.target.value)}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    >
                      <option value="all">Todo el día</option>
                      {NORMAL_TIME_SLOTS.map((t) => (
                        <option key={t} value={t}>
                          {t} hrs
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Motivo (interno)</label>
                    <input
                      type="text"
                      value={blockReason}
                      onChange={(e) => setBlockReason(e.target.value)}
                      placeholder="Ej. Visita industrial fuera de ruta"
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void createBlockedSlot({
                        date: blockDate,
                        timeSlot: blockSlot,
                        reason: blockReason,
                        createdByUid: 'admin',
                      }).then(() => setBlockReason(''))
                    }
                    className="w-full rounded-lg bg-neutral-950 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
                  >
                    Bloquear disponibilidad
                  </button>
                </div>

                <div className="pt-3 border-t border-neutral-200 space-y-2">
                  <h3 className="text-xs font-bold text-neutral-700">Bloqueos activos ({blockedSlots.length})</h3>
                  {blockedSlots.map((b) => (
                    <div key={b.id} className="flex items-center justify-between rounded-lg border border-neutral-200 p-2.5 text-xs">
                      <div>
                        <p className="font-mono font-bold text-neutral-900">
                          {b.date} · {b.timeSlot === 'all' ? 'Día completo' : `${b.timeSlot} hrs`}
                        </p>
                        {b.reason && <p className="text-neutral-500">{b.reason}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => void deleteBlockedSlot(b.id)}
                        className="text-red-600 hover:text-red-800 font-semibold"
                      >
                        Desbloquear
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7 rounded-xl border border-neutral-200 bg-white p-5 space-y-4">
                <h2 className="text-base font-bold text-neutral-950">Citas a domicilio programadas ({appointments.length})</h2>
                {appointments.length === 0 ? (
                  <p className="text-sm text-neutral-500">No hay citas a domicilio agendadas aún.</p>
                ) : (
                  <div className="space-y-3">
                    {appointments.map((appt) => {
                      const svc = services.find((s) => s.id === appt.serviceId);
                      return (
                        <div
                          key={appt.id}
                          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
                            appt.isUrgent ? 'border-red-300 bg-red-50/40' : 'border-neutral-200'
                          }`}
                        >
                          <div>
                            <p className="font-mono text-sm font-bold text-neutral-950">
                              {appt.date} · {appt.timeSlot} hrs · Servicio #{appt.serviceNumber}
                              {appt.isUrgent && <span className="ml-2 text-xs text-red-600">URGENTE</span>}
                            </p>
                            {svc && (
                              <p className="text-xs text-neutral-600 mt-0.5">
                                {svc.clientName} ({svc.clientPhone}) — {svc.machineBrand} {svc.machineType}
                              </p>
                            )}
                            <p className="text-xs font-semibold mt-1 text-neutral-800">Estado cita: {appt.status}</p>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {appt.status === 'solicitada' && svc && (
                              <button
                                type="button"
                                onClick={() => {
                                  void updateDoc(doc(db, 'appointments', appt.id), {
                                    status: 'confirmada',
                                    updatedAt: new Date().toISOString(),
                                  });
                                  void updateServiceOrderAdmin(
                                    svc,
                                    { appointmentConfirmed: true, status: 'Cita programada' },
                                    `Cita confirmada para ${appt.date} ${appt.timeSlot} hrs.`,
                                  );
                                }}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                Confirmar cita
                              </button>
                            )}
                            {svc && (
                              <button
                                type="button"
                                onClick={() => setSelectedService(svc)}
                                className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-semibold hover:bg-neutral-50"
                              >
                                Ver servicio
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 6: CLIENTES */}
          {/* =============================================================== */}
          {activeTab === 'clientes' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[240px] max-w-md">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder="Buscar cliente por nombre o teléfono..."
                    className="w-full rounded-lg border border-neutral-300 bg-white pl-9 pr-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowNewClientModal(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-neutral-950 px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800"
                >
                  <Plus className="w-4 h-4" />
                  Agregar cliente manual
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredClients.map((client) => {
                  const cMachines = machines.filter((m) => m.clientId === client.id);
                  const cServices = services.filter((s) => s.clientId === client.id);
                  const cQuotes = quotes.filter((q) => q.clientId === client.id);
                  return (
                    <div key={client.id} className="rounded-xl border border-neutral-200 bg-white p-5 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-bold text-neutral-950 flex items-center gap-2">
                            {client.name}
                            {client.isPremium && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                <Award className="w-3 h-3" />
                                CLIENTE PREMIUM
                              </span>
                            )}
                          </h3>
                          <p className="font-mono text-xs text-neutral-600 mt-0.5">{client.phone}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-center bg-neutral-50 rounded-lg p-2 text-xs">
                        <div>
                          <p className="font-mono font-bold text-neutral-900">{cMachines.length}</p>
                          <p className="text-neutral-500 text-[11px]">Máquinas</p>
                        </div>
                        <div>
                          <p className="font-mono font-bold text-neutral-900">{cServices.length}</p>
                          <p className="text-neutral-500 text-[11px]">Servicios</p>
                        </div>
                        <div>
                          <p className="font-mono font-bold text-neutral-900">{cQuotes.length}</p>
                          <p className="text-neutral-500 text-[11px]">Cotizaciones</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setSelectedClientDetail(client)}
                          className="flex-1 rounded-lg border border-neutral-300 py-1.5 text-xs font-semibold hover:bg-neutral-50"
                        >
                          Expediente
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingClient(client)}
                          className="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-semibold hover:bg-neutral-50"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteClient(client)}
                          className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 7: WHATSAPP Y NOTIFICACIONES EN TIEMPO REAL */}
          {/* =============================================================== */}
          {/* TAB: BLOG Y OFERTAS (REELS) PRIVADO ADMIN                       */}
          {/* =============================================================== */}
          {activeTab === 'blog' && <BlogManagerModule />}

          {/* =============================================================== */}
          {activeTab === 'whatsapp' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={(e) => void handleSaveWorkshopSettings(e)} className="rounded-xl border border-neutral-200 bg-white p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-neutral-950 flex items-center gap-2">
                    <Settings className="w-4 h-4" />
                    Configuración de WhatsApp y Taller
                  </h2>
                  {settingsSavedMsg && <span className="text-xs font-semibold text-emerald-700">{settingsSavedMsg}</span>}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">Número de WhatsApp del Administrador</label>
                  <input
                    type="tel"
                    value={wsForm.adminWhatsapp || ''}
                    onChange={(e) => setWsForm({ ...wsForm, adminWhatsapp: e.target.value })}
                    placeholder="Ej. 525512345678"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Teléfono público en PDF</label>
                    <input
                      type="text"
                      value={wsForm.phone || ''}
                      onChange={(e) => setWsForm({ ...wsForm, phone: e.target.value })}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Dirección del taller en PDF</label>
                    <input
                      type="text"
                      value={wsForm.address || ''}
                      onChange={(e) => setWsForm({ ...wsForm, address: e.target.value })}
                      className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-neutral-200">
                  <p className="text-xs font-bold text-neutral-800">Avisos automáticos del sistema</p>
                  {[
                    { key: 'notifyOnNewRequest', label: 'Recibir avisos de nuevas solicitudes' },
                    { key: 'notifyOnNewQuote', label: 'Recibir avisos de nuevas cotizaciones' },
                    { key: 'notifyOnAppointment', label: 'Recibir avisos de citas solicitadas' },
                    { key: 'notifyOnQuoteAccepted', label: 'Recibir avisos de aceptación de cotizaciones' },
                    { key: 'notifyOnDelivery', label: 'Recibir avisos de entregas y conformidades' },
                  ].map((opt) => (
                    <label key={opt.key} className="flex items-center gap-2.5 text-sm text-neutral-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(wsForm[opt.key as keyof WorkshopSettings])}
                        onChange={(e) => setWsForm({ ...wsForm, [opt.key]: e.target.checked })}
                        className="rounded border-neutral-300"
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>

                <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs text-neutral-700 space-y-1">
                  <p className="font-bold">Estado de integración WhatsApp Business Platform:</p>
                  <p>{waApiStatus?.provider || 'Verificando...'}</p>
                  {!waApiStatus?.configured && (
                    <p className="text-neutral-500">
                      Cuando no estén configuradas las credenciales oficiales de Meta Cloud API en el servidor, el sistema prepara los mensajes profesionales y abre WhatsApp para que los envíes directamente sin simular envíos.
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Guardar número y preferencias
                </button>
              </form>

              <div className="rounded-xl border border-neutral-200 bg-white p-6 space-y-5">
                <h2 className="text-base font-bold text-neutral-950 flex items-center gap-2">
                  <Volume2 className="w-4 h-4" />
                  Notificaciones del dispositivo y PWA
                </h2>

                <div className="rounded-lg border border-neutral-200 p-4 space-y-2 text-xs">
                  <p>
                    <strong>Permiso del navegador:</strong>{' '}
                    <span
                      className={
                        browserPerm === 'granted'
                          ? 'text-emerald-700 font-bold'
                          : browserPerm === 'denied'
                            ? 'text-red-700 font-bold'
                            : 'text-amber-700 font-bold'
                      }
                    >
                      {browserPerm === 'granted'
                        ? 'Permitidas'
                        : browserPerm === 'denied'
                          ? 'Bloqueadas por el navegador'
                          : 'Pendiente de autorizar'}
                    </span>
                  </p>
                  {browserPerm === 'denied' && (
                    <p className="text-red-700">
                      Las notificaciones están bloqueadas en este navegador. Para activarlas, haz clic en el icono de candado/configuración junto a la barra de dirección y cambia "Notificaciones" a "Permitir", luego recarga la app (funciona también instalada como PWA).
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void handleEnableDeviceNotifications()}
                    className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                      notifPrefs.enabled && browserPerm === 'granted'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-neutral-900 hover:bg-neutral-800'
                    }`}
                  >
                    {notifPrefs.enabled && browserPerm === 'granted'
                      ? 'Notificaciones activadas (clic para pausar)'
                      : 'Activar notificaciones del dispositivo'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void triggerDeviceNotification(
                        'Prueba de aviso · Talleres Medina CM',
                        'Las notificaciones en tiempo real y sonido están funcionando correctamente.',
                      )
                    }
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-100"
                  >
                    Probar notificación y sonido
                  </button>
                </div>

                <div className="border-t border-neutral-200 pt-4 space-y-3">
                  <p className="text-xs font-bold text-neutral-800">Sonido de notificación personalizado</p>
                  <p className="text-xs text-neutral-600">
                    Sonido actual: <strong>{notifPrefs.soundName}</strong>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs font-semibold text-neutral-800 cursor-pointer hover:bg-neutral-50">
                      Seleccionar audio desde mis archivos
                      <input type="file" accept="audio/*" className="hidden" onChange={(e) => void handleUploadSound(e)} />
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        void clearCustomNotificationSound();
                        const next = { ...notifPrefs, soundName: 'Tono Clásico Taller' };
                        setNotifPrefs(next);
                        saveNotificationPrefs(next);
                      }}
                      className="rounded-lg border border-neutral-300 px-3 py-2 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
                    >
                      Restablecer sonido predeterminado
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 8: ESTADÍSTICAS Y REPORTES FINANCIEROS (PRIVADO ADMIN) */}
          {/* =============================================================== */}
          {activeTab === 'reportes' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-neutral-200 bg-white p-5 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Desde</label>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 mb-1">Hasta</label>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                    />
                  </div>
                  {(dateFrom || dateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setDateFrom('');
                        setDateTo('');
                      }}
                      className="rounded-lg border border-neutral-300 px-3 py-2 text-xs font-medium hover:bg-neutral-50"
                    >
                      Limpiar fechas
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void exportStatsReportPdf({
                      dateFrom,
                      dateTo,
                      metrics: reportMetrics,
                      settings,
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-neutral-950 px-4 py-2.5 text-xs font-semibold text-white hover:bg-neutral-800"
                >
                  <Download className="w-4 h-4" />
                  Exportar reporte en PDF
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {[
                  ['Solicitudes recibidas', reportMetrics.totalRequests, 'text-neutral-950'],
                  ['Trabajos activos', reportMetrics.activeJobs, 'text-emerald-700'],
                  ['Pendientes', reportMetrics.pendingJobs, 'text-neutral-950'],
                  ['Urgentes', reportMetrics.urgentJobs, 'text-red-600'],
                  ['Rechazados', reportMetrics.rejectedJobs, 'text-red-700'],
                  ['Terminados', reportMetrics.finishedJobs, 'text-emerald-700'],
                  ['Entregados', reportMetrics.deliveredJobs, 'text-emerald-700'],
                  ['Cotizaciones pendientes', reportMetrics.pendingQuotes, 'text-neutral-950'],
                  ['Cotizaciones aceptadas', reportMetrics.acceptedQuotes, 'text-emerald-700'],
                  ['Ingresos cobrados', `$${reportMetrics.revenue.toFixed(2)}`, 'text-emerald-700'],
                  ['Gastos (privado)', `$${reportMetrics.expensesTotal.toFixed(2)}`, 'text-red-700'],
                  ['Refacciones', `$${reportMetrics.partsTotal.toFixed(2)}`, 'text-neutral-950'],
                  ['Mano de obra', `$${reportMetrics.laborTotal.toFixed(2)}`, 'text-neutral-950'],
                ].map(([label, val, cls]) => (
                  <div key={String(label)} className="rounded-xl border border-neutral-200 bg-white p-4">
                    <p className="text-xs text-neutral-500">{label}</p>
                    <p className={`font-mono text-xl font-bold mt-1 tabular-nums ${cls}`}>{val}</p>
                  </div>
                ))}
              </div>

              {/* Private Expenses Section */}
              <div className="rounded-xl border border-neutral-200 bg-white p-5 space-y-4">
                <h3 className="text-sm font-bold text-neutral-950">Registro privado de gastos</h3>
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as Expense['category'])}
                    className="rounded-lg border border-neutral-300 px-3 py-2 text-xs"
                  >
                    <option value="refacciones">Refacciones</option>
                    <option value="insumos">Insumos</option>
                    <option value="traslado">Traslado</option>
                    <option value="operacion">Operación</option>
                  </select>
                  <input
                    type="text"
                    value={expDesc}
                    onChange={(e) => setExpDesc(e.target.value)}
                    placeholder="Descripción del gasto..."
                    className="sm:col-span-2 rounded-lg border border-neutral-300 px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="Importe MXN"
                    className="rounded-lg border border-neutral-300 px-3 py-2 text-xs font-mono"
                  />
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={expDate}
                      onChange={(e) => setExpDate(e.target.value)}
                      className="flex-1 rounded-lg border border-neutral-300 px-2 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!expDesc.trim() || !expAmount) return;
                        void createExpense({
                          category: expCategory,
                          description: expDesc,
                          amount: Number(expAmount),
                          date: expDate,
                        }).then(() => {
                          setExpDesc('');
                          setExpAmount('');
                        });
                      }}
                      className="rounded-lg bg-neutral-950 px-3 py-2 text-xs font-semibold text-white"
                    >
                      Agregar
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-neutral-100">
                  {reportMetrics.filteredExpenses.map((e) => (
                    <div key={e.id} className="flex items-center justify-between py-2.5 text-xs">
                      <div>
                        <span className="font-semibold text-neutral-900">{e.description}</span>{' '}
                        <span className="text-neutral-500">({e.category} · {e.date})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-red-700">-${e.amount.toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => void deleteExpense(e.id)}
                          className="text-neutral-400 hover:text-red-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* =================================================================== */}
      {/* MODALS & CONFIRMATION DIALOGS */}
      {/* =================================================================== */}
      {selectedService && (
        <ServiceDetailModal
          service={selectedService}
          quote={quotes.find((q) => q.id === selectedService.quoteId) || null}
          settings={settings}
          adminBearerToken={adminBearerToken}
          onClose={() => setSelectedService(null)}
          onRequestDeleteService={(svc) => setConfirmDeleteService(svc)}
        />
      )}

      {/* Confirm Delete Client */}
      {confirmDeleteClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4 border border-red-200">
            <div className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-base font-bold">Eliminar cliente permanentemente</h3>
            </div>
            <p className="text-sm text-neutral-700 leading-relaxed">
              Estás a punto de eliminar permanentemente a <strong>{confirmDeleteClient.name}</strong> ({confirmDeleteClient.phone}).
              Esta acción eliminará también todas sus <strong>máquinas, servicios, cotizaciones, fotografías, citas e historial</strong> asociados para evitar inconsistencias. Esta operación es irreversible.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteClient(null)}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteClient;
                  setConfirmDeleteClient(null);
                  void deleteClientWithRelations(target.id);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Confirmar eliminación permanente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Service */}
      {confirmDeleteService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4 border border-red-200">
            <div className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-base font-bold">Eliminar servicio #{confirmDeleteService.serviceNumber}</h3>
            </div>
            <p className="text-sm text-neutral-700">
              Se eliminarán el registro del servicio, sus fotografías, historial, cotizaciones vinculadas y cita asociada de forma permanente.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteService(null)}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = confirmDeleteService;
                  setConfirmDeleteService(null);
                  setSelectedService(null);
                  void deleteServiceWithRelations(target.id);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Eliminar permanentemente
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectModalService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4">
            <h3 className="text-base font-bold text-red-700">
              Rechazar servicio #{rejectModalService.serviceNumber}
            </h3>
            <textarea
              rows={3}
              value={rejectReasonInput}
              onChange={(e) => setRejectReasonInput(e.target.value)}
              placeholder="Escribe el motivo del rechazo para notificar al cliente..."
              className="w-full rounded-lg border border-neutral-300 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectModalService(null)}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!rejectReasonInput.trim()) return;
                  const target = rejectModalService;
                  setRejectModalService(null);
                  void updateServiceOrderAdmin(
                    target,
                    { status: 'Servicio rechazado', isRejected: true, rejectionReason: rejectReasonInput.trim() },
                    `Servicio rechazado: ${rejectReasonInput.trim()}`,
                  );
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Confirmar rechazo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Client Detail Modal */}
      {selectedClientDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">
                Expediente: {selectedClientDetail.name} ({selectedClientDetail.phone})
              </h3>
              <button type="button" onClick={() => setSelectedClientDetail(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <p className="font-bold text-neutral-700">MÁQUINAS REGISTRADAS</p>
              {machines
                .filter((m) => m.clientId === selectedClientDetail.id)
                .map((m) => (
                  <div key={m.id} className="rounded-lg border border-neutral-200 p-3">
                    <p className="font-semibold text-sm">
                      {m.machineType} · {m.brand} {m.model || ''}
                    </p>
                  </div>
                ))}
              <p className="font-bold text-neutral-700 pt-2">HISTORIAL DE SERVICIOS</p>
              {services
                .filter((s) => s.clientId === selectedClientDetail.id)
                .map((s) => (
                  <div key={s.id} className="flex items-center justify-between rounded-lg border border-neutral-200 p-3">
                    <div>
                      <p className="font-mono font-bold">#{s.serviceNumber} · {s.status}</p>
                      <p className="text-neutral-600">{s.requestedServiceType} — {s.faultDescription}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClientDetail(null);
                        setSelectedService(s);
                      }}
                      className="rounded border border-neutral-300 px-2.5 py-1 font-semibold"
                    >
                      Abrir
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Edit Client Modal */}
      {editingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4">
            <h3 className="text-base font-bold">Editar datos de contacto</h3>
            <input
              type="text"
              value={editingClient.name}
              onChange={(e) => setEditingClient({ ...editingClient, name: e.target.value })}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            <input
              type="tel"
              value={editingClient.phone}
              onChange={(e) => setEditingClient({ ...editingClient, phone: e.target.value })}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono"
            />
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editingClient.isPremium}
                onChange={(e) => setEditingClient({ ...editingClient, isPremium: e.target.checked })}
              />
              Insignia Cliente Premium
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingClient(null)}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = editingClient;
                  setEditingClient(null);
                  void updateClientProfile(target.id, {
                    name: target.name,
                    phone: target.phone,
                    isPremium: target.isPremium,
                  });
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Guardar cambios
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual New Client Modal */}
      {showNewClientModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={(e) => void handleCreateManualClient(e)} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Agregar cliente manualmente</h3>
              <button type="button" onClick={() => setShowNewClientModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              placeholder="Nombre completo del cliente"
              value={ncName}
              onChange={(e) => setNcName(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            <input
              type="tel"
              required
              placeholder="Número de teléfono / WhatsApp"
              value={ncPhone}
              onChange={(e) => setNcPhone(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Tipo de máquina"
                value={ncMachineType}
                onChange={(e) => setNcMachineType(e.target.value)}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Marca (ej. Juki, Brother)"
                value={ncMachineBrand}
                onChange={(e) => setNcMachineBrand(e.target.value)}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
            <input
              type="text"
              placeholder="Modelo (opcional)"
              value={ncMachineModel}
              onChange={(e) => setNcMachineModel(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-xs font-medium">
              <input type="checkbox" checked={ncPremium} onChange={(e) => setNcPremium(e.target.checked)} />
              El cliente aceptó recibir insignia Cliente Premium
            </label>
            <button type="submit" className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white">
              Guardar cliente
            </button>
          </form>
        </div>
      )}

      {/* Manual New Service Modal */}
      {showNewServiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form onSubmit={(e) => void handleCreateManualService(e)} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Registrar nueva orden de servicio</h3>
              <button type="button" onClick={() => setShowNewServiceModal(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <select
              required
              value={nsClientId}
              onChange={(e) => {
                setNsClientId(e.target.value);
                setNsMachineId('');
              }}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            >
              <option value="">Selecciona cliente...</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone})
                </option>
              ))}
            </select>
            <select
              required
              value={nsMachineId}
              onChange={(e) => setNsMachineId(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            >
              <option value="">Selecciona máquina...</option>
              {machines
                .filter((m) => m.clientId === nsClientId)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.machineType} · {m.brand} {m.model || ''}
                  </option>
                ))}
            </select>
            <input
              type="text"
              required
              value={nsServiceType}
              onChange={(e) => setNsServiceType(e.target.value)}
              placeholder="Tipo de servicio"
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={3}
              value={nsFault}
              onChange={(e) => setNsFault(e.target.value)}
              placeholder="Descripción de la falla..."
              className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            <div className="flex items-center justify-between">
              <select
                value={nsModality}
                onChange={(e) => setNsModality(e.target.value as Modality)}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-xs"
              >
                <option value="taller">En taller</option>
                <option value="domicilio">A domicilio</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700">
                <input type="checkbox" checked={nsUrgent} onChange={(e) => setNsUrgent(e.target.checked)} />
                Urgente (+$200 MXN)
              </label>
            </div>
            <button type="submit" className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-semibold text-white">
              Generar servicio (#1324+)
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
