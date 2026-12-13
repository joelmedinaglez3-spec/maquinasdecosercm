import React, { useMemo, useState } from 'react';
import { Check, Download, Plus, Save, Send, Trash2 } from 'lucide-react';
import {
  createQuoteAndNotify,
  deleteCatalogItem,
  saveCatalogItem,
} from '../../services/firestoreService';
import { generateServicePdf } from '../../services/pdfService';
import { buildWaMeLink, buildWhatsappMessage, dispatchWhatsappMessage } from '../../services/whatsappService';
import {
  CatalogCategory,
  CatalogItem,
  Quote,
  QuoteLineItem,
  ServiceOrder,
  WorkshopSettings,
} from '../../types';
import { generateSecureToken } from '../../utils/scheduling';

interface QuotesModuleProps {
  services: ServiceOrder[];
  quotes: Quote[];
  catalogItems: CatalogItem[];
  settings: WorkshopSettings | null;
  adminBearerToken: string | null;
}

const CATEGORY_TITLES: Record<CatalogCategory, string> = {
  servicios: '1. Servicios',
  traslado: '2. Traslado a domicilio',
  refacciones: '3. Refacciones',
};

export const QuotesModule: React.FC<QuotesModuleProps> = ({
  services,
  quotes,
  catalogItems,
  settings,
  adminBearerToken,
}) => {
  const [subView, setSubView] = useState<'builder' | 'servicios' | 'traslado' | 'refacciones'>('builder');

  // Catalog editing state
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState('');
  const [editingPrices, setEditingPrices] = useState<Record<string, { name: string; price: string }>>({});
  const [catalogMsg, setCatalogMsg] = useState<string | null>(null);

  // Quote Builder state
  const [selectedServiceId, setSelectedServiceId] = useState('');
  const [lineItems, setLineItems] = useState<QuoteLineItem[]>([]);
  const [pickSvcId, setPickSvcId] = useState('');
  const [pickTravelId, setPickTravelId] = useState('');
  const [pickPartId, setPickPartId] = useState('');
  const [customName, setCustomName] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [laborCost, setLaborCost] = useState('0');
  const [notes, setNotes] = useState('');
  const [conditions, setConditions] = useState(
    settings?.warrantyTerms || 'Cotización válida por 15 días naturales. Incluye revisión profesional en banco de pruebas.',
  );
  const [emitting, setEmitting] = useState(false);
  const [lastEmittedQuote, setLastEmittedQuote] = useState<{ quote: Quote; service: ServiceOrder; waUrl: string } | null>(
    null,
  );

  const pendingQuoteServices = useMemo(
    () => services.filter((s) => !s.quoteId && !s.isRejected && s.status !== 'Servicio rechazado'),
    [services],
  );

  const selectedService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || null,
    [services, selectedServiceId],
  );

  const svcCatalog = useMemo(() => catalogItems.filter((i) => i.category === 'servicios'), [catalogItems]);
  const travelCatalog = useMemo(() => catalogItems.filter((i) => i.category === 'traslado'), [catalogItems]);
  const partsCatalog = useMemo(() => catalogItems.filter((i) => i.category === 'refacciones'), [catalogItems]);

  const servicesSubtotal = lineItems
    .filter((i) => i.category === 'servicios' || i.category === 'personalizado')
    .reduce((acc, i) => acc + i.subtotal, 0);
  const travelSubtotal = lineItems.filter((i) => i.category === 'traslado').reduce((acc, i) => acc + i.subtotal, 0);
  const partsSubtotal = lineItems.filter((i) => i.category === 'refacciones').reduce((acc, i) => acc + i.subtotal, 0);
  const laborNum = Number(laborCost) || 0;
  const urgentSurcharge = selectedService?.isUrgent ? selectedService.urgentSurcharge || 200 : 0;
  const grandTotal = servicesSubtotal + travelSubtotal + partsSubtotal + laborNum + urgentSurcharge;

  const handleAddCatalogItem = async (cat: CatalogCategory) => {
    if (!newItemName.trim() || Number.isNaN(Number(newItemPrice))) return;
    await saveCatalogItem({
      category: cat,
      name: newItemName,
      price: Number(newItemPrice),
    });
    setNewItemName('');
    setNewItemPrice('');
    setCatalogMsg('Concepto agregado y guardado automáticamente.');
    setTimeout(() => setCatalogMsg(null), 2500);
  };

  const handleSaveEditedCatalogItem = async (item: CatalogItem) => {
    const draft = editingPrices[item.id];
    if (!draft) return;
    await saveCatalogItem({
      id: item.id,
      category: item.category,
      name: draft.name,
      price: Number(draft.price) || 0,
    });
    setCatalogMsg(`"${draft.name}" actualizado.`);
    setTimeout(() => setCatalogMsg(null), 2500);
  };

  const addCatalogLine = (itemId: string) => {
    const found = catalogItems.find((c) => c.id === itemId);
    if (!found) return;
    setLineItems((prev) => [
      ...prev,
      {
        id: `ln_${generateSecureToken(8)}`,
        category: found.category,
        name: found.name,
        quantity: 1,
        unitPrice: found.price,
        subtotal: found.price,
      },
    ]);
  };

  const addCustomLine = () => {
    if (!customName.trim() || Number.isNaN(Number(customPrice))) return;
    const price = Number(customPrice) || 0;
    setLineItems((prev) => [
      ...prev,
      {
        id: `ln_${generateSecureToken(8)}`,
        category: 'personalizado',
        name: customName.trim(),
        quantity: 1,
        unitPrice: price,
        subtotal: price,
      },
    ]);
    setCustomName('');
    setCustomPrice('');
  };

  const updateLine = (id: string, field: 'quantity' | 'unitPrice', value: number) => {
    setLineItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const qty = field === 'quantity' ? Math.max(1, value) : item.quantity;
        const price = field === 'unitPrice' ? Math.max(0, value) : item.unitPrice;
        return { ...item, quantity: qty, unitPrice: price, subtotal: qty * price };
      }),
    );
  };

  const handleEmitQuote = async () => {
    if (!selectedService) return;
    setEmitting(true);
    try {
      const created = await createQuoteAndNotify({
        service: selectedService,
        items: lineItems,
        laborCost: laborNum,
        notes,
        conditions,
      });
      await generateServicePdf({
        docType: 'cotizacion',
        service: selectedService,
        settings,
        quote: created,
      });
      const msg = buildWhatsappMessage('cotizacion_disponible', selectedService, { total: created.total });
      const waResult = await dispatchWhatsappMessage({
        adminBearerToken,
        to: selectedService.clientPhone,
        message: msg,
      });
      setLastEmittedQuote({
        quote: created,
        service: selectedService,
        waUrl: waResult.waMeUrl || buildWaMeLink(selectedService.clientPhone, msg),
      });
      setLineItems([]);
      setLaborCost('0');
      setNotes('');
    } finally {
      setEmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation for Quote Builder & 3 Independent Catalog Categories */}
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 pb-4">
        <button
          type="button"
          onClick={() => setSubView('builder')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            subView === 'builder' ? 'bg-neutral-950 text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
          }`}
        >
          Elaborar cotización
        </button>
        {(['servicios', 'traslado', 'refacciones'] as CatalogCategory[]).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setSubView(cat)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              subView === cat ? 'bg-neutral-950 text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
            }`}
          >
            Catálogo: {CATEGORY_TITLES[cat]}
          </button>
        ))}
      </div>

      {/* Category Catalog Management Screens */}
      {subView !== 'builder' && (
        <div className="rounded-xl border border-neutral-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-neutral-950">{CATEGORY_TITLES[subView]}</h3>
              <p className="text-xs text-neutral-500">
                Los cambios aquí no alteran cotizaciones históricas ya emitidas.
              </p>
            </div>
            {catalogMsg && <span className="text-xs font-semibold text-emerald-700">{catalogMsg}</span>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-neutral-50 p-4 rounded-xl border border-neutral-200">
            <input
              type="text"
              value={newItemName}
              onChange={(e) => setNewItemName(e.target.value)}
              placeholder="Nombre del concepto"
              className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="number"
              min={0}
              value={newItemPrice}
              onChange={(e) => setNewItemPrice(e.target.value)}
              placeholder="Precio MXN"
              className="rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-mono tabular-nums"
            />
            <button
              type="button"
              onClick={() => void handleAddCatalogItem(subView)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="w-4 h-4" />
              AGREGAR
            </button>
          </div>

          <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
            {catalogItems
              .filter((c) => c.category === subView)
              .map((item) => {
                const draft = editingPrices[item.id] || { name: item.name, price: String(item.price) };
                return (
                  <div key={item.id} className="flex flex-wrap items-center gap-3 p-3 bg-white">
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) =>
                        setEditingPrices((prev) => ({
                          ...prev,
                          [item.id]: { ...draft, name: e.target.value },
                        }))
                      }
                      className="flex-1 min-w-[180px] rounded-lg border border-neutral-300 px-3 py-1.5 text-sm"
                    />
                    <input
                      type="number"
                      min={0}
                      value={draft.price}
                      onChange={(e) =>
                        setEditingPrices((prev) => ({
                          ...prev,
                          [item.id]: { ...draft, price: e.target.value },
                        }))
                      }
                      className="w-32 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveEditedCatalogItem(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-neutral-800"
                    >
                      <Save className="w-3.5 h-3.5" />
                      GUARDAR
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteCatalogItem(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      ELIMINAR
                    </button>
                  </div>
                );
              })}
            {catalogItems.filter((c) => c.category === subView).length === 0 && (
              <p className="p-4 text-sm text-neutral-500">No hay conceptos registrados en esta categoría.</p>
            )}
          </div>
        </div>
      )}

      {/* Quote Builder & Pending List */}
      {subView === 'builder' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Pending Quote Requests */}
          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-3">
              <h3 className="text-sm font-bold text-neutral-950">
                Solicitudes pendientes de cotización ({pendingQuoteServices.length})
              </h3>
              <div className="space-y-2 max-h-[380px] overflow-y-auto">
                {pendingQuoteServices.length === 0 ? (
                  <p className="text-xs text-neutral-500">Todas las solicitudes activas ya cuentan con cotización.</p>
                ) : (
                  pendingQuoteServices.map((svc) => (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => setSelectedServiceId(svc.id)}
                      className={`w-full text-left rounded-lg border p-3 transition-colors ${
                        selectedServiceId === svc.id
                          ? 'border-neutral-950 bg-neutral-50'
                          : 'border-neutral-200 hover:bg-neutral-50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-neutral-900">#{svc.serviceNumber}</span>
                        {svc.isUrgent && <span className="text-[11px] font-bold text-red-600">URGENTE</span>}
                      </div>
                      <p className="text-sm font-semibold text-neutral-900 mt-1">{svc.clientName}</p>
                      <p className="text-xs text-neutral-600">
                        {svc.machineBrand} {svc.machineType} · {svc.requestedServiceType}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-2">
              <h3 className="text-sm font-bold text-neutral-950">Cotizaciones emitidas ({quotes.length})</h3>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {quotes.map((q) => {
                  const svc = services.find((s) => s.id === q.serviceId);
                  return (
                    <div key={q.id} className="flex items-center justify-between border-b border-neutral-100 pb-2 text-xs">
                      <div>
                        <p className="font-semibold text-neutral-900">
                          #{q.serviceNumber} · {q.clientName}
                        </p>
                        <p className="font-mono text-neutral-600">
                          ${q.total.toFixed(2)} MXN ·{' '}
                          <span
                            className={
                              q.status === 'aceptada'
                                ? 'text-emerald-700 font-semibold'
                                : q.status === 'rechazada'
                                  ? 'text-red-700 font-semibold'
                                  : 'text-amber-700 font-semibold'
                            }
                          >
                            {q.status}
                          </span>
                        </p>
                      </div>
                      {svc && (
                        <button
                          type="button"
                          onClick={() =>
                            void generateServicePdf({
                              docType: 'cotizacion',
                              service: svc,
                              settings,
                              quote: q,
                            })
                          }
                          className="rounded-md border border-neutral-300 p-1.5 hover:bg-neutral-100"
                          title="Descargar PDF"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Quote Editor */}
          <div className="lg:col-span-8 rounded-xl border border-neutral-200 bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h3 className="text-base font-bold text-neutral-950">Elaboración de Cotización</h3>
              <select
                value={selectedServiceId}
                onChange={(e) => setSelectedServiceId(e.target.value)}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm min-w-[260px]"
              >
                <option value="">Selecciona un servicio / cliente...</option>
                {services
                  .filter((s) => !s.isRejected)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      #{s.serviceNumber} — {s.clientName} ({s.machineBrand} {s.machineType})
                    </option>
                  ))}
              </select>
            </div>

            {lastEmittedQuote && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-emerald-900 space-y-0.5">
                  <p className="font-bold flex items-center gap-1.5">
                    <Check className="w-4 h-4" />
                    Cotización #{lastEmittedQuote.service.serviceNumber} guardada, PDF descargado y cliente notificado.
                  </p>
                  <p>Total histórico guardado: ${lastEmittedQuote.quote.total.toFixed(2)} MXN</p>
                </div>
                <a
                  href={lastEmittedQuote.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Enviar PDF por WhatsApp
                </a>
              </div>
            )}

            {/* Quick Catalog Pickers */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">Agregar Servicio</label>
                <div className="flex gap-1.5">
                  <select
                    value={pickSvcId}
                    onChange={(e) => setPickSvcId(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Elegir...</option>
                    {svcCatalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (${c.price})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => addCatalogLine(pickSvcId)}
                    className="rounded-lg bg-neutral-900 px-2.5 text-white text-xs font-bold"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">Agregar Traslado</label>
                <div className="flex gap-1.5">
                  <select
                    value={pickTravelId}
                    onChange={(e) => setPickTravelId(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Elegir...</option>
                    {travelCatalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (${c.price})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => addCatalogLine(pickTravelId)}
                    className="rounded-lg bg-neutral-900 px-2.5 text-white text-xs font-bold"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-neutral-700">Agregar Refacción</label>
                <div className="flex gap-1.5">
                  <select
                    value={pickPartId}
                    onChange={(e) => setPickPartId(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-2.5 py-2 text-xs"
                  >
                    <option value="">Elegir...</option>
                    {partsCatalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (${c.price})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => addCatalogLine(pickPartId)}
                    className="rounded-lg bg-neutral-900 px-2.5 text-white text-xs font-bold"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Custom Concept Row */}
            <div className="flex flex-wrap gap-2 bg-neutral-50 p-3 rounded-lg border border-neutral-200">
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Concepto personalizado..."
                className="flex-1 min-w-[200px] rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs"
              />
              <input
                type="number"
                min={0}
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
                placeholder="Precio ($)"
                className="w-32 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={addCustomLine}
                className="rounded-lg border border-neutral-900 px-3 py-1.5 text-xs font-semibold hover:bg-neutral-900 hover:text-white transition-colors"
              >
                Agregar concepto
              </button>
            </div>

            {/* Line Items Table */}
            <div className="border border-neutral-200 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-600">
                  <tr>
                    <th className="p-3">Concepto</th>
                    <th className="p-3">Categoría</th>
                    <th className="p-3 w-20">Cant.</th>
                    <th className="p-3 w-28">Precio U.</th>
                    <th className="p-3 text-right">Subtotal</th>
                    <th className="p-3 w-10"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {lineItems.map((item) => (
                    <tr key={item.id}>
                      <td className="p-3 font-medium text-neutral-900">{item.name}</td>
                      <td className="p-3 text-neutral-500">{item.category}</td>
                      <td className="p-3">
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) => updateLine(item.id, 'quantity', Number(e.target.value))}
                          className="w-16 rounded border border-neutral-300 px-2 py-1 font-mono tabular-nums"
                        />
                      </td>
                      <td className="p-3">
                        <input
                          type="number"
                          min={0}
                          value={item.unitPrice}
                          onChange={(e) => updateLine(item.id, 'unitPrice', Number(e.target.value))}
                          className="w-24 rounded border border-neutral-300 px-2 py-1 font-mono tabular-nums"
                        />
                      </td>
                      <td className="p-3 text-right font-mono font-semibold tabular-nums">${item.subtotal.toFixed(2)}</td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => setLineItems((prev) => prev.filter((x) => x.id !== item.id))}
                          className="text-red-600 hover:text-red-800"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {lineItems.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-4 text-center text-neutral-500">
                        Agrega servicios, traslado, refacciones o conceptos personalizados.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Totals & Labor */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">Mano de obra ($ MXN)</label>
                  <input
                    type="number"
                    min={0}
                    value={laborCost}
                    onChange={(e) => setLaborCost(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">Observaciones</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Notas adicionales para el cliente..."
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 mb-1">Condiciones aplicables</label>
                  <textarea
                    rows={2}
                    value={conditions}
                    onChange={(e) => setConditions(e.target.value)}
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-neutral-600">Servicios:</span>
                  <span className="font-mono tabular-nums">${servicesSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">Traslado:</span>
                  <span className="font-mono tabular-nums">${travelSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">Refacciones:</span>
                  <span className="font-mono tabular-nums">${partsSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">Mano de obra:</span>
                  <span className="font-mono tabular-nums">${laborNum.toFixed(2)}</span>
                </div>
                {urgentSurcharge > 0 && (
                  <div className="flex justify-between text-red-700 font-semibold">
                    <span>Recargo servicio urgente:</span>
                    <span className="font-mono tabular-nums">+${urgentSurcharge.toFixed(2)}</span>
                  </div>
                )}
                <div className="border-t border-neutral-300 pt-2 flex justify-between text-base font-bold text-neutral-950">
                  <span>TOTAL:</span>
                  <span className="font-mono tabular-nums">${grandTotal.toFixed(2)} MXN</span>
                </div>

                <button
                  type="button"
                  disabled={!selectedService || emitting}
                  onClick={() => void handleEmitQuote()}
                  className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {emitting ? 'Emitiendo PDF...' : 'Emitir cotización, PDF y notificar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
