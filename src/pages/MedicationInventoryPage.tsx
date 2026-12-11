import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BellRing,
  Boxes,
  CalendarClock,
  Check,
  Droplets,
  PackagePlus,
  Pill,
  Plus,
  Search,
  Settings2,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  DistributionBarsCard,
  ExcelTableCard,
  FindingsPanel,
  PageHeaderWithViewToggle,
  SortableHeader,
  TimelineProjectionChart,
  exportRowsToCsv,
  useViewDisplayMode,
  type FindingInsight,
  type TimePointSeries,
} from '../components/DataViewPrimitives';
import { ScheduleTimesEditor, SearchableResidentPicker } from '../components/FormPickers';
import {
  calculateMedicationForecast,
  getInventoryCategory,
  recordSupplyUsage,
  restockMedication,
  saveMedication,
  sendConsolidatedFamilyRestockRequest,
  subscribeMedicationLogs,
  subscribeMedications,
  subscribeMergedByTenant,
  type LogisticsUrgency,
  type MedicationForecast,
} from '../services/firestore';
import type {
  HygieneKind,
  InventoryItemCategory,
  Medication,
  MedicationLog,
  MedicationRoute,
  MedicationSupplySource,
} from '../types';
import { HYGIENE_KIND_LABELS } from '../types';

type InventorySection = 'medication' | 'hygiene' | 'family_bundle';
type LogisticsViewMode = 'by_patient' | 'consolidated';
type LogisticsFilter = 'all' | 'urgent' | 'week' | 'family' | 'pharmacy';

const HYGIENE_PRESETS: Array<{
  kind: HygieneKind;
  name: string;
  unit: string;
  unitsPerBox: number;
  frequency: string;
  estimatedDailyUnits: number;
  stock: number;
  threshold: number;
}> = [
  {
    kind: 'toilet_paper',
    name: 'Papel de baño',
    unit: 'rollos',
    unitsPerBox: 12,
    frequency: 'Cada 2 días',
    estimatedDailyUnits: 0.5,
    stock: 8,
    threshold: 4,
  },
  {
    kind: 'soap',
    name: 'Jabón de tocador',
    unit: 'piezas',
    unitsPerBox: 6,
    frequency: 'Cada 5 días',
    estimatedDailyUnits: 0.2,
    stock: 4,
    threshold: 2,
  },
  {
    kind: 'shampoo',
    name: 'Shampoo',
    unit: 'botellas',
    unitsPerBox: 1,
    frequency: 'Cada 15 días',
    estimatedDailyUnits: 0.07,
    stock: 2,
    threshold: 1,
  },
  {
    kind: 'toothpaste',
    name: 'Pasta dental',
    unit: 'tubos',
    unitsPerBox: 1,
    frequency: 'Cada 20 días',
    estimatedDailyUnits: 0.05,
    stock: 2,
    threshold: 1,
  },
  {
    kind: 'diapers',
    name: 'Pañales / Absorbentes',
    unit: 'piezas',
    unitsPerBox: 20,
    frequency: 'Diario',
    estimatedDailyUnits: 4,
    stock: 24,
    threshold: 12,
  },
  {
    kind: 'wipes',
    name: 'Toallitas húmedas',
    unit: 'paquetes',
    unitsPerBox: 1,
    frequency: 'Cada 3 días',
    estimatedDailyUnits: 0.35,
    stock: 3,
    threshold: 2,
  },
  {
    kind: 'lotion',
    name: 'Crema corporal',
    unit: 'frascos',
    unitsPerBox: 1,
    frequency: 'Cada 20 días',
    estimatedDailyUnits: 0.05,
    stock: 2,
    threshold: 1,
  },
  {
    kind: 'deodorant',
    name: 'Desodorante',
    unit: 'piezas',
    unitsPerBox: 1,
    frequency: 'Cada 30 días',
    estimatedDailyUnits: 0.03,
    stock: 1,
    threshold: 1,
  },
];
type MedSortKey =
  | 'urgency'
  | 'resident'
  | 'medication'
  | 'daily'
  | 'stock'
  | 'days'
  | 'depletion'
  | 'order';

const URGENCY_ORDER: Record<LogisticsUrgency, number> = {
  out_of_stock: 0,
  critical: 1,
  reorder_now: 2,
  upcoming: 3,
  healthy: 4,
};

const URGENCY_META: Record<
  LogisticsUrgency,
  { label: string; badgeClass: string; barClass: string }
> = {
  out_of_stock: {
    label: 'Agotado · Urgente hoy',
    badgeClass: 'bg-terracotta-600 text-white',
    barClass: 'bg-terracotta-600',
  },
  critical: {
    label: 'Crítico (≤ 2 días)',
    badgeClass: 'bg-terracotta-50 text-terracotta-700 border border-terracotta-200',
    barClass: 'bg-terracotta-500',
  },
  reorder_now: {
    label: 'Solicitar resurtido ya',
    badgeClass: 'bg-amber-100 text-amber-950 border border-amber-200',
    barClass: 'bg-amber-500',
  },
  upcoming: {
    label: 'Próximo a resurtir',
    badgeClass: 'bg-cream-100 text-ink border border-cream-200',
    barClass: 'bg-sage-500',
  },
  healthy: {
    label: 'Abasto cubierto',
    badgeClass: 'bg-sage-100 text-sage-800',
    barClass: 'bg-sage-600',
  },
};

function formatShortDate(ms: number | null): string {
  if (!ms) return 'Uso eventual (PRN)';
  return new Date(ms).toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatReorderGuidance(reorderMs: number | null, urgency: LogisticsUrgency): string {
  if (!reorderMs) return 'Revisión manual';
  const now = Date.now();
  if (urgency === 'out_of_stock' || urgency === 'critical' || reorderMs <= now) {
    return '¡Pedir hoy mismo!';
  }
  const diffDays = Math.ceil((reorderMs - now) / 86_400_000);
  const dateLabel = new Date(reorderMs).toLocaleDateString('es-MX', {
    day: 'numeric',
    month: 'short',
  });
  return `Pedir el ${dateLabel} (en ${diffDays}d)`;
}

interface EnrichedMedicationItem {
  med: Medication;
  forecast: MedicationForecast;
  roomNumber: string;
  familyUserIds: string[];
}

interface ConsolidatedMoleculeGroup {
  key: string;
  name: string;
  dosage: string;
  unit: string;
  unitsPerBox: number;
  items: EnrichedMedicationItem[];
  totalStock: number;
  totalDailyUnits: number;
  totalMonthlyUnits: number;
  totalUnitsToOrder: number;
  totalBoxesToOrder: number;
  earliestDepletionMs: number | null;
  earliestPatientName: string | null;
  worstUrgency: LogisticsUrgency;
}

export function MedicationInventoryPage() {
  const {
    activeTenant,
    profile,
    residents,
    canEdit,
    scopeTenantIds,
    isAllResidencesView,
    resolveWriteTenantId,
    tenants,
  } = useApp();
  const canEditMeds = canEdit('medications');
  const tenantNameById = useMemo(() => {
    const map = new Map<string, string>();
    tenants.forEach((t) => map.set(t.id, t.name));
    return map;
  }, [tenants]);

  const [displayMode, setDisplayMode] = useViewDisplayMode('meds_logistics', 'table');
  const [medications, setMedications] = useState<Medication[]>([]);
  const [logs, setLogs] = useState<MedicationLog[]>([]);

  const [inventorySection, setInventorySection] = useState<InventorySection>('medication');
  const [viewMode, setViewMode] = useState<LogisticsViewMode>('by_patient');
  const [filter, setFilter] = useState<LogisticsFilter>('all');
  const [targetCycleDays, setTargetCycleDays] = useState<15 | 30 | 60>(30);
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Ordenamiento para vista Lista Excel
  const [sortKey, setSortKey] = useState<MedSortKey>('urgency');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const handleSort = (key: MedSortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  // Modal de Entrada / Ajuste de Inventario
  const [restockTarget, setRestockTarget] = useState<EnrichedMedicationItem | null>(null);
  const [restockMode, setRestockMode] = useState<'add_boxes' | 'add_units' | 'set_exact'>(
    'add_boxes'
  );
  const [boxesCount, setBoxesCount] = useState('1');
  const [unitsInput, setUnitsInput] = useState('30');
  const [savingRestock, setSavingRestock] = useState(false);

  // Modal de Alta / Configuración Logística
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [formResidentId, setFormResidentId] = useState('');
  const [formCategory, setFormCategory] = useState<InventoryItemCategory>('medication');
  const [formHygieneKind, setFormHygieneKind] = useState<HygieneKind>('toilet_paper');
  const [formName, setFormName] = useState('');
  const [formDosage, setFormDosage] = useState('');
  const [formRoute, setFormRoute] = useState<MedicationRoute>('oral');
  const [formUnit, setFormUnit] = useState('tabletas');
  const [formFrequency, setFormFrequency] = useState('Cada 12 horas');
  const [formScheduleTimes, setFormScheduleTimes] = useState<string[]>(['08:00', '20:00']);
  const [formUnitsPerDose, setFormUnitsPerDose] = useState('1');
  const [formEstimatedDaily, setFormEstimatedDaily] = useState('0.5');
  const [formUnitsPerBox, setFormUnitsPerBox] = useState('30');
  const [formLeadTimeDays, setFormLeadTimeDays] = useState('5');
  const [formSupplySource, setFormSupplySource] = useState<MedicationSupplySource>('family');
  const [formStockCount, setFormStockCount] = useState('30');
  const [formReorderThreshold, setFormReorderThreshold] = useState('10');
  const [formInstructions, setFormInstructions] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [sendingBundleId, setSendingBundleId] = useState<string | null>(null);

  useEffect(() => {
    if (!scopeTenantIds.length) return;
    const u1 = subscribeMergedByTenant(
      scopeTenantIds,
      (tid, emit) => subscribeMedications(tid, null, emit),
      setMedications
    );
    const u2 = subscribeMergedByTenant(
      scopeTenantIds,
      (tid, emit) => subscribeMedicationLogs(tid, null, emit),
      setLogs
    );
    return () => {
      u1();
      u2();
    };
  }, [scopeTenantIds]);

  const enrichedItems = useMemo<EnrichedMedicationItem[]>(() => {
    const now = Date.now();
    return medications
      .filter((m) => m.active !== false)
      .map((med) => {
        const res = residents.find((r) => r.id === med.residentId);
        const forecast = calculateMedicationForecast(med, logs, targetCycleDays, now);
        return {
          med,
          forecast,
          roomNumber: res?.roomNumber || '—',
          familyUserIds: res?.familyUserIds || [],
        };
      })
      .sort((a, b) => {
        const uDiff = URGENCY_ORDER[a.forecast.urgency] - URGENCY_ORDER[b.forecast.urgency];
        if (uDiff !== 0) return uDiff;
        const aDays = a.forecast.daysRemaining ?? 9999;
        const bDays = b.forecast.daysRemaining ?? 9999;
        return aDays - bDays;
      });
  }, [medications, logs, residents, targetCycleDays]);

  const sectionItems = useMemo(() => {
    if (inventorySection === 'family_bundle') {
      return enrichedItems.filter((item) => {
        if ((item.med.supplySource || 'family') !== 'family') return false;
        return (
          item.forecast.urgency === 'out_of_stock' ||
          item.forecast.urgency === 'critical' ||
          item.forecast.urgency === 'reorder_now' ||
          item.forecast.urgency === 'upcoming'
        );
      });
    }
    return enrichedItems.filter(
      (item) => getInventoryCategory(item.med) === inventorySection
    );
  }, [enrichedItems, inventorySection]);

  const kpis = useMemo(() => {
    const urgentCount = sectionItems.filter(
      (i) =>
        i.forecast.urgency === 'out_of_stock' ||
        i.forecast.urgency === 'critical' ||
        i.forecast.urgency === 'reorder_now'
    ).length;

    const next7DaysCount = sectionItems.filter((i) => {
      if (!i.forecast.reorderDateMs) return false;
      return i.forecast.reorderDateMs <= Date.now() + 7 * 86_400_000;
    }).length;

    const totalDailyUnits = Number(
      sectionItems.reduce((sum, i) => sum + i.forecast.effectiveDailyUnits, 0).toFixed(1)
    );

    const totalBoxesForCycle = sectionItems.reduce(
      (sum, i) => sum + i.forecast.boxesNeededForCycle,
      0
    );

    return {
      urgentCount,
      next7DaysCount,
      totalDailyUnits,
      totalBoxesForCycle,
      itemCount: sectionItems.length,
    };
  }, [sectionItems]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sectionItems.filter((item) => {
      const { med, forecast } = item;
      if (filter === 'urgent') {
        if (
          forecast.urgency !== 'out_of_stock' &&
          forecast.urgency !== 'critical' &&
          forecast.urgency !== 'reorder_now'
        ) {
          return false;
        }
      } else if (filter === 'week') {
        if (!forecast.reorderDateMs || forecast.reorderDateMs > Date.now() + 7 * 86_400_000) {
          return false;
        }
      } else if (filter === 'family') {
        if ((med.supplySource || 'family') !== 'family') return false;
      } else if (filter === 'pharmacy') {
        if (med.supplySource !== 'pharmacy') return false;
      }

      if (!q) return true;
      return (
        med.name.toLowerCase().includes(q) ||
        med.residentName.toLowerCase().includes(q) ||
        (med.dosage || '').toLowerCase().includes(q) ||
        (med.hygieneKind ? HYGIENE_KIND_LABELS[med.hygieneKind].toLowerCase().includes(q) : false)
      );
    });
  }, [sectionItems, filter, search]);

  /** Listas consolidadas: todo lo pendiente de abasto familiar por adulto mayor */
  const familyRestockBundles = useMemo(() => {
    const map = new Map<
      string,
      {
        residentId: string;
        residentName: string;
        roomNumber: string;
        familyUserIds: string[];
        items: EnrichedMedicationItem[];
      }
    >();

    for (const item of enrichedItems) {
      if ((item.med.supplySource || 'family') !== 'family') continue;
      if (
        item.forecast.urgency !== 'out_of_stock' &&
        item.forecast.urgency !== 'critical' &&
        item.forecast.urgency !== 'reorder_now' &&
        item.forecast.urgency !== 'upcoming'
      ) {
        continue;
      }

      const existing = map.get(item.med.residentId);
      if (existing) {
        existing.items.push(item);
      } else {
        map.set(item.med.residentId, {
          residentId: item.med.residentId,
          residentName: item.med.residentName,
          roomNumber: item.roomNumber,
          familyUserIds: item.familyUserIds,
          items: [item],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.items.length - a.items.length);
  }, [enrichedItems]);

  const sortedTableItems = useMemo(() => {
    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filteredItems].sort((a, b) => {
      switch (sortKey) {
        case 'urgency':
          return (
            factor *
            (URGENCY_ORDER[a.forecast.urgency] - URGENCY_ORDER[b.forecast.urgency])
          );
        case 'resident':
          return factor * a.med.residentName.localeCompare(b.med.residentName);
        case 'medication':
          return factor * a.med.name.localeCompare(b.med.name);
        case 'daily':
          return factor * (a.forecast.effectiveDailyUnits - b.forecast.effectiveDailyUnits);
        case 'stock':
          return factor * (a.med.stockCount - b.med.stockCount);
        case 'days':
          return (
            factor *
            ((a.forecast.daysRemaining ?? 9999) - (b.forecast.daysRemaining ?? 9999))
          );
        case 'depletion':
          return (
            factor *
            ((a.forecast.depletionDateMs ?? Number.MAX_SAFE_INTEGER) -
              (b.forecast.depletionDateMs ?? Number.MAX_SAFE_INTEGER))
          );
        case 'order':
          return factor * (a.forecast.unitsNeededForCycle - b.forecast.unitsNeededForCycle);
      }
    });
  }, [filteredItems, sortKey, sortDir]);

  const consolidatedGroups = useMemo<ConsolidatedMoleculeGroup[]>(() => {
    const map = new Map<string, EnrichedMedicationItem[]>();
    for (const item of filteredItems) {
      const key = `${item.med.name.trim().toLowerCase()}__${item.med.dosage
        .trim()
        .toLowerCase()}__${item.med.unit.trim().toLowerCase()}`;
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    }

    const groups: ConsolidatedMoleculeGroup[] = [];
    map.forEach((items, key) => {
      const sample = items[0];
      const totalStock = Number(items.reduce((s, x) => s + x.med.stockCount, 0).toFixed(2));
      const totalDailyUnits = Number(
        items.reduce((s, x) => s + x.forecast.effectiveDailyUnits, 0).toFixed(2)
      );
      const totalMonthlyUnits = Math.ceil(totalDailyUnits * 30);
      const totalUnitsToOrder = items.reduce((s, x) => s + x.forecast.unitsNeededForCycle, 0);
      const unitsPerBox = sample.forecast.unitsPerBox;
      const totalBoxesToOrder =
        totalUnitsToOrder > 0 ? Math.max(1, Math.ceil(totalUnitsToOrder / unitsPerBox)) : 0;

      let earliestDepletionMs: number | null = null;
      let earliestPatientName: string | null = null;
      let worstUrgency: LogisticsUrgency = 'healthy';

      for (const x of items) {
        if (URGENCY_ORDER[x.forecast.urgency] < URGENCY_ORDER[worstUrgency]) {
          worstUrgency = x.forecast.urgency;
        }
        if (
          x.forecast.depletionDateMs != null &&
          (earliestDepletionMs == null || x.forecast.depletionDateMs < earliestDepletionMs)
        ) {
          earliestDepletionMs = x.forecast.depletionDateMs;
          earliestPatientName = x.med.residentName;
        }
      }

      groups.push({
        key,
        name: sample.med.name,
        dosage: sample.med.dosage,
        unit: sample.med.unit,
        unitsPerBox,
        items,
        totalStock,
        totalDailyUnits,
        totalMonthlyUnits,
        totalUnitsToOrder,
        totalBoxesToOrder,
        earliestDepletionMs,
        earliestPatientName,
        worstUrgency,
      });
    });

    return groups.sort(
      (a, b) => URGENCY_ORDER[a.worstUrgency] - URGENCY_ORDER[b.worstUrgency]
    );
  }, [filteredItems]);

  // Métricos y Proyecciones en el tiempo (curva de agotamiento semanal + hallazgos)
  const logisticsAnalytics = useMemo(() => {
    const depletionSeries: TimePointSeries[] = [];
    // Histórico últimos 14 días (dosis administradas por semana) vs próximas 5 semanas (tratamientos que se agotan)
    for (let w = 1; w <= 6; w++) {
      const maxDays = w * 7;
      const minDays = (w - 1) * 7;
      const countInWeek = sectionItems.filter((item) => {
        const d = item.forecast.daysRemaining;
        if (d == null) return false;
        return w === 1 ? d <= maxDays : d > minDays && d <= maxDays;
      }).length;
      depletionSeries.push({
        label: w === 1 ? 'Hoy - 7d' : `Semana ${w}`,
        value: countInWeek,
        projected: w > 1,
        hint: `${minDays}-${maxDays}d`,
      });
    }

    const urgencyBreakdown = [
      {
        label: 'Agotados / Críticos (≤ 2 días)',
        value: sectionItems.filter(
          (i) => i.forecast.urgency === 'out_of_stock' || i.forecast.urgency === 'critical'
        ).length,
        tone: 'terracotta' as const,
      },
      {
        label: 'En ventana de pedido inmediato',
        value: sectionItems.filter((i) => i.forecast.urgency === 'reorder_now').length,
        tone: 'amber' as const,
      },
      {
        label: 'Próximo ciclo (7 a 12 días)',
        value: sectionItems.filter((i) => i.forecast.urgency === 'upcoming').length,
        tone: 'sage' as const,
      },
      {
        label: 'Abasto holgado (> 12 días)',
        value: sectionItems.filter((i) => i.forecast.urgency === 'healthy').length,
        tone: 'sage' as const,
      },
    ];

    const sourceBreakdown = [
      {
        label: 'Abasto provisto por Familiar',
        value: sectionItems.filter((i) => (i.med.supplySource || 'family') === 'family')
          .length,
        tone: 'sage' as const,
      },
      {
        label: 'Compra directa del Asilo / Farmacia',
        value: sectionItems.filter((i) => i.med.supplySource === 'pharmacy').length,
        tone: 'amber' as const,
      },
    ];

    // Polifarmacia por paciente
    const byResidentCount = new Map<string, { name: string; count: number; dailyUnits: number }>();
    for (const i of sectionItems) {
      const cur = byResidentCount.get(i.med.residentId) || {
        name: i.med.residentName,
        count: 0,
        dailyUnits: 0,
      };
      cur.count += 1;
      cur.dailyUnits += i.forecast.effectiveDailyUnits;
      byResidentCount.set(i.med.residentId, cur);
    }
    const topPolypharmacy = Array.from(byResidentCount.values()).sort(
      (a, b) => b.count - a.count || b.dailyUnits - a.dailyUnits
    )[0];

    const topMolecule = [...consolidatedGroups].sort(
      (a, b) => b.totalDailyUnits - a.totalDailyUnits
    )[0];

    const findings: FindingInsight[] = [
      {
        title:
          kpis.urgentCount > 0
            ? `${kpis.urgentCount} tratamiento(s) requieren solicitud de resurtido hoy`
            : 'Cero tratamientos en riesgo inmediato de desabasto',
        detail:
          kpis.urgentCount > 0
            ? 'Revisa la lista urgente y envía aviso automático a los familiares vinculados para evitar omisión de dosis.'
            : 'Todos los esquemas activos superan el margen mínimo de días de anticipación.',
        tone: kpis.urgentCount > 0 ? 'critical' : 'positive',
      },
      {
        title: `Proyección de consumo mensual: ${Math.ceil(
          kpis.totalDailyUnits * 30
        )} unidades`,
        detail: `Para garantizar ${targetCycleDays} días continuos de tratamiento en toda la sede se requieren adquirir/recibir aproximadamente ${kpis.totalBoxesForCycle} cajas comerciales.`,
        tone: 'projection',
      },
      ...(topMolecule
        ? [
            {
              title: `Fármaco de mayor rotación: ${topMolecule.name} (${topMolecule.dosage})`,
              detail: `Consumido por ${topMolecule.items.length} adulto(s) mayor(es) a razón de ${topMolecule.totalDailyUnits} ${topMolecule.unit}/día (${topMolecule.totalStock} en existencia).`,
              tone: 'projection' as const,
            },
          ]
        : []),
      ...(topPolypharmacy
        ? [
            {
              title: `Mayor vigilancia farmacológica: ${topPolypharmacy.name}`,
              detail: `Cuenta con ${topPolypharmacy.count} medicamentos activos (${topPolypharmacy.dailyUnits.toFixed(
                1
              )} unidades/día). Verificar interacciones y calendario unificado de resurtido.`,
              tone: topPolypharmacy.count >= 5 ? ('warning' as const) : ('positive' as const),
            },
          ]
        : []),
    ];

    return { depletionSeries, urgencyBreakdown, sourceBreakdown, findings };
  }, [sectionItems, consolidatedGroups, kpis, targetCycleDays]);

  const handleExportExcel = () => {
    exportRowsToCsv(
      `inventario_botiquin_${activeTenant?.code || 'asilo'}_${new Date()
        .toISOString()
        .slice(0, 10)}`,
      [
        'Estado Logístico',
        'Categoría',
        'Habitación',
        'Adulto Mayor',
        'Ítem',
        'Detalle / Dosis',
        'Origen Abasto',
        'Frecuencia',
        'Consumo Diario',
        'Existencia Actual',
        'Unidad',
        'Días Cobertura',
        'Fecha Estimada Agotamiento',
        'Acción Sugerida',
        `Unidades p/ ${targetCycleDays}d`,
        `Cajas p/ ${targetCycleDays}d`,
      ],
      sortedTableItems.map(({ med, forecast, roomNumber }) => [
        URGENCY_META[forecast.urgency].label,
        getInventoryCategory(med) === 'hygiene' ? 'Higiene' : 'Medicamento',
        roomNumber,
        med.residentName,
        med.name,
        med.dosage || '—',
        (med.supplySource || 'family') === 'family' ? 'Familiar' : 'Farmacia Asilo',
        med.frequency,
        forecast.effectiveDailyUnits,
        med.stockCount,
        med.unit,
        forecast.daysRemaining ?? 'PRN',
        formatShortDate(forecast.depletionDateMs),
        formatReorderGuidance(forecast.reorderDateMs, forecast.urgency),
        forecast.unitsNeededForCycle,
        forecast.boxesNeededForCycle,
      ])
    );
  };

  const applyHygienePreset = (kind: HygieneKind) => {
    const preset = HYGIENE_PRESETS.find((p) => p.kind === kind) || HYGIENE_PRESETS[0];
    setFormHygieneKind(preset.kind);
    setFormName(preset.name);
    setFormDosage('—');
    setFormUnit(preset.unit);
    setFormFrequency(preset.frequency);
    setFormScheduleTimes([]);
    setFormUnitsPerDose('1');
    setFormEstimatedDaily(String(preset.estimatedDailyUnits));
    setFormUnitsPerBox(String(preset.unitsPerBox));
    setFormStockCount(String(preset.stock));
    setFormReorderThreshold(String(preset.threshold));
    setFormSupplySource('family');
    setFormLeadTimeDays('5');
  };

  const openCreateModal = (preferredCategory: InventoryItemCategory = 'medication') => {
    setEditingMed(null);
    setFormResidentId(residents[0]?.id || '');
    setFormCategory(preferredCategory);
    if (preferredCategory === 'hygiene') {
      applyHygienePreset('toilet_paper');
      setFormInstructions('');
    } else {
      setFormHygieneKind('toilet_paper');
      setFormName('');
      setFormDosage('');
      setFormRoute('oral');
      setFormUnit('tabletas');
      setFormFrequency('Cada 12 horas');
      setFormScheduleTimes(['08:00', '20:00']);
      setFormUnitsPerDose('1');
      setFormEstimatedDaily('0');
      setFormUnitsPerBox('30');
      setFormLeadTimeDays('5');
      setFormSupplySource('family');
      setFormStockCount('30');
      setFormReorderThreshold('10');
      setFormInstructions('');
    }
    setShowConfigModal(true);
  };

  const openEditModal = (med: Medication) => {
    setEditingMed(med);
    setFormResidentId(med.residentId);
    setFormCategory(getInventoryCategory(med));
    setFormHygieneKind(med.hygieneKind || 'other');
    setFormName(med.name);
    setFormDosage(med.dosage);
    setFormRoute(med.route || 'oral');
    setFormUnit(med.unit);
    setFormFrequency(med.frequency);
    setFormScheduleTimes(
      med.scheduleTimes && med.scheduleTimes.length > 0 ? [...med.scheduleTimes] : ['08:00']
    );
    setFormUnitsPerDose(String(med.unitsPerDose || 1));
    setFormEstimatedDaily(String(med.estimatedDailyUnits ?? 0));
    setFormUnitsPerBox(String(med.unitsPerBox || 30));
    setFormLeadTimeDays(String(med.leadTimeDays ?? 5));
    setFormSupplySource(med.supplySource || 'family');
    setFormStockCount(String(med.stockCount));
    setFormReorderThreshold(String(med.reorderThreshold));
    setFormInstructions(med.instructions || '');
    setShowConfigModal(true);
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditMeds) return;
    const res = residents.find((r) => r.id === (formResidentId || residents[0]?.id));
    if (!res) return;
    const tenantId = resolveWriteTenantId(editingMed?.tenantId || res.tenantId);
    if (!tenantId) return;

    setSavingConfig(true);
    try {
      const isHygiene = formCategory === 'hygiene';
      const times = isHygiene
        ? []
        : formScheduleTimes.map((t) => t.trim()).filter(Boolean);
      const upd = Math.max(0.25, Number(formUnitsPerDose) || 1);
      const estimatedDaily = Math.max(0, Number(formEstimatedDaily) || 0);
      const lead = Math.max(1, Number(formLeadTimeDays) || 5);
      const dailyForThreshold = isHygiene
        ? estimatedDaily || upd / 5
        : Math.max((times.length || 1) * upd, estimatedDaily);
      const autoThreshold = Math.max(
        Number(formReorderThreshold) || 0,
        Math.ceil(dailyForThreshold * lead)
      );

      await saveMedication(
        tenantId,
        {
          residentId: res.id,
          residentName: res.fullName,
          category: formCategory,
          hygieneKind: isHygiene ? formHygieneKind : undefined,
          name: formName.trim(),
          dosage: isHygiene ? formDosage.trim() || '—' : formDosage.trim(),
          presentation: formUnit.trim(),
          route: isHygiene ? 'topical' : formRoute,
          frequency: formFrequency.trim(),
          scheduleTimes: times,
          unitsPerDose: upd,
          estimatedDailyUnits: isHygiene || estimatedDaily > 0 ? estimatedDaily : undefined,
          unitsPerBox: Math.max(1, Number(formUnitsPerBox) || 30),
          leadTimeDays: lead,
          supplySource: formSupplySource,
          stockCount: Math.max(0, Number(formStockCount) || 0),
          reorderThreshold: autoThreshold,
          unit: formUnit.trim(),
          prescribedBy: isHygiene
            ? editingMed?.prescribedBy || 'Enfermería / Cuidado diario'
            : editingMed?.prescribedBy || res.primaryDoctor || 'Médico Tratante',
          instructions: formInstructions.trim(),
          lastRestockedAt: editingMed?.lastRestockedAt,
          lastRestockedUnits: editingMed?.lastRestockedUnits,
          active: true,
        },
        editingMed?.id
      );

      setShowConfigModal(false);
      setFeedback(
        editingMed
          ? `Parámetros logísticos actualizados para ${formName}.`
          : `${formName} (${isHygiene ? 'higiene' : 'medicamento'}) registrado para ${res.fullName}.`
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const openRestockModal = (item: EnrichedMedicationItem) => {
    setRestockTarget(item);
    setRestockMode('add_boxes');
    const suggestedBoxes = Math.max(1, item.forecast.boxesNeededForCycle || 1);
    setBoxesCount(String(suggestedBoxes));
    setUnitsInput(String(suggestedBoxes * item.forecast.unitsPerBox));
  };

  const handleConfirmRestock = async () => {
    if (!restockTarget || !canEditMeds) return;
    const tenantId = resolveWriteTenantId(restockTarget.med.tenantId);
    if (!tenantId) return;
    setSavingRestock(true);
    try {
      if (restockMode === 'set_exact') {
        await restockMedication(
          tenantId,
          restockTarget.med.id,
          Math.max(0, Number(unitsInput) || 0),
          restockTarget.med.stockCount,
          'set'
        );
      } else {
        const added =
          restockMode === 'add_boxes'
            ? Math.max(1, Number(boxesCount) || 1) * restockTarget.forecast.unitsPerBox
            : Math.max(1, Number(unitsInput) || 0);
        await restockMedication(
          tenantId,
          restockTarget.med.id,
          added,
          restockTarget.med.stockCount,
          'add'
        );
      }
      setFeedback(
        `Inventario actualizado para ${restockTarget.med.name} (${restockTarget.med.residentName}).`
      );
      setRestockTarget(null);
    } finally {
      setSavingRestock(false);
    }
  };

  const handleSendConsolidatedFamilyList = async (residentId: string) => {
    if (!profile || !canEditMeds) return;

    const bundle = familyRestockBundles.find((b) => b.residentId === residentId);
    const fallbackItems = enrichedItems.filter(
      (i) =>
        i.med.residentId === residentId &&
        (i.med.supplySource || 'family') === 'family' &&
        (i.forecast.urgency === 'out_of_stock' ||
          i.forecast.urgency === 'critical' ||
          i.forecast.urgency === 'reorder_now' ||
          i.forecast.urgency === 'upcoming')
    );
    const items = bundle?.items?.length ? bundle.items : fallbackItems;
    if (!items.length) {
      setFeedback('No hay insumos pendientes de abasto familiar para este adulto mayor.');
      return;
    }
    const tenantId = resolveWriteTenantId(
      items[0].med.tenantId || residents.find((r) => r.id === residentId)?.tenantId
    );
    if (!tenantId) return;

    setSendingBundleId(residentId);
    try {
      await sendConsolidatedFamilyRestockRequest({
        tenantId,
        residentId,
        residentName: items[0].med.residentName,
        residentFamilyIds: items[0].familyUserIds,
        author: profile,
        items: items.map((i) => ({ medication: i.med, forecast: i.forecast })),
      });
      const meds = items.filter((i) => getInventoryCategory(i.med) === 'medication').length;
      const hyg = items.length - meds;
      setFeedback(
        `Lista consolidada enviada a familiares de ${items[0].med.residentName}: ${items.length} ítems` +
          (meds ? ` · ${meds} medicamento(s)` : '') +
          (hyg ? ` · ${hyg} de higiene` : '') +
          '. Una sola notificación.'
      );
    } finally {
      setSendingBundleId(null);
    }
  };

  const handleRecordHygieneUsage = async (item: EnrichedMedicationItem) => {
    if (!profile || !canEditMeds) return;
    const tenantId = resolveWriteTenantId(item.med.tenantId);
    if (!tenantId) return;
    const units = item.forecast.unitsPerDose || 1;
    await recordSupplyUsage({
      tenantId,
      item: item.med,
      unitsUsed: units,
      notes: 'Salida de higiene / consumo diario',
      author: profile,
    });
    setFeedback(
      `Se descontaron ${units} ${item.med.unit} de ${item.med.name} (${item.med.residentName}).`
    );
  };

  const medSectionCount = useMemo(
    () => enrichedItems.filter((i) => getInventoryCategory(i.med) === 'medication').length,
    [enrichedItems]
  );
  const hygieneSectionCount = useMemo(
    () => enrichedItems.filter((i) => getInventoryCategory(i.med) === 'hygiene').length,
    [enrichedItems]
  );

  const filteredFamilyBundles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return familyRestockBundles;
    return familyRestockBundles.filter(
      (b) =>
        b.residentName.toLowerCase().includes(q) ||
        b.roomNumber.toLowerCase().includes(q) ||
        b.items.some((i) => i.med.name.toLowerCase().includes(q))
    );
  }, [familyRestockBundles, search]);

  return (
    <div className="space-y-6">
      <PageHeaderWithViewToggle
        mode={displayMode}
        onModeChange={setDisplayMode}
        actions={
          canEditMeds &&
          residents.length > 0 &&
          inventorySection !== 'family_bundle' ? (
            <button
              type="button"
              onClick={() =>
                openCreateModal(inventorySection === 'hygiene' ? 'hygiene' : 'medication')
              }
              className="btn-primary shrink-0"
            >
              {inventorySection === 'hygiene' ? (
                <Droplets className="w-4 h-4" />
              ) : (
                <Plus className="w-5 h-5" />
              )}
              {inventorySection === 'hygiene' ? 'Alta Higiene' : 'Alta Medicamento'}
            </button>
          ) : undefined
        }
      />

      {feedback && (
        <div className="p-3.5 rounded-2xl bg-sage-50 border border-sage-200 text-xs font-bold text-sage-800 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-sage-700 hover:text-ink"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Secciones: Medicamento · Higiene · Consolidado familias */}
      <div className="grid grid-cols-3 gap-1.5 bg-cream-100 p-1 rounded-2xl border border-cream-200">
        {(
          [
            {
              id: 'medication' as const,
              label: 'Medicamento',
              count: medSectionCount,
              icon: Pill,
            },
            {
              id: 'hygiene' as const,
              label: 'Higiene',
              count: hygieneSectionCount,
              icon: Droplets,
            },
            {
              id: 'family_bundle' as const,
              label: 'Consolidado familias',
              count: familyRestockBundles.length,
              icon: Sparkles,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = inventorySection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setInventorySection(tab.id);
                setFilter('all');
                setSearch('');
                if (tab.id === 'family_bundle') setViewMode('by_patient');
              }}
              className={`min-h-[46px] px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 sm:gap-2 transition ${
                active
                  ? 'bg-white text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  active
                    ? tab.id === 'hygiene'
                      ? 'text-amber-700'
                      : 'text-sage-700'
                    : ''
                }`}
              />
              <span className="truncate">{tab.label}</span>
              <span
                className={`hidden sm:inline-flex min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-bold items-center justify-center ${
                  active ? 'bg-sage-100 text-sage-800' : 'bg-cream-50 text-ink-soft'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* KPIs de la sección activa */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="card-warm p-5 border-terracotta-100 bg-terracotta-50/40">
          <div className="flex items-center justify-between text-terracotta-700">
            <span className="text-xs font-bold">Resurtido Inmediato</span>
            <AlertTriangle className="w-4 h-4" />
          </div>
          <p className="text-3xl font-extrabold text-terracotta-600 mt-1">{kpis.urgentCount}</p>
          <p className="text-[11px] text-ink-muted mt-1">Agotados o en margen crítico</p>
        </div>

        <div className="card-warm p-5">
          <div className="flex items-center justify-between text-amber-800">
            <span className="text-xs font-bold">
              {inventorySection === 'family_bundle'
                ? 'Listas pendientes'
                : 'Pedidos en Próximos 7 Días'}
            </span>
            {inventorySection === 'family_bundle' ? (
              <Users className="w-4 h-4" />
            ) : (
              <CalendarClock className="w-4 h-4" />
            )}
          </div>
          <p className="text-3xl font-extrabold text-ink mt-1">
            {inventorySection === 'family_bundle'
              ? familyRestockBundles.length
              : kpis.next7DaysCount}
          </p>
          <p className="text-[11px] text-ink-muted mt-1">
            {inventorySection === 'family_bundle'
              ? 'Adultos mayores por notificar'
              : 'Tratamientos por programar compra'}
          </p>
        </div>

        <div className="card-warm p-5">
          <div className="flex items-center justify-between text-ink-muted">
            <span className="text-xs font-bold">
              {inventorySection === 'family_bundle' ? 'Ítems a resurtir' : 'Consumo Diario'}
            </span>
            <TrendingDown className="w-4 h-4 text-sage-600" />
          </div>
          <p className="text-3xl font-extrabold text-ink mt-1">
            {inventorySection === 'family_bundle' ? kpis.itemCount : kpis.totalDailyUnits}
          </p>
          <p className="text-[11px] text-ink-muted mt-1">
            {inventorySection === 'family_bundle'
              ? 'Medicamentos e higiene pendientes'
              : `Unidades/día (~${Math.ceil(kpis.totalDailyUnits * 30)} al mes)`}
          </p>
        </div>

        <div className="card-warm p-5 bg-sage-50/50 border-sage-200">
          <div className="flex items-center justify-between text-sage-800">
            <span className="text-xs font-bold">Abasto para {targetCycleDays} Días</span>
            <ShoppingCart className="w-4 h-4 text-sage-700" />
          </div>
          <p className="text-3xl font-extrabold text-sage-800 mt-1">
            {kpis.totalBoxesForCycle}{' '}
            <span className="text-sm font-bold text-ink-muted">cajas</span>
          </p>
          <p className="text-[11px] text-ink-muted mt-1">Requerimiento estimado sin faltantes</p>
        </div>
      </div>

      {/* Controles de Horizonte y Filtros */}
      <div className="card-warm p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {inventorySection !== 'family_bundle' && displayMode === 'cards' ? (
            <div className="grid grid-cols-2 gap-1.5 bg-cream-100 p-1 rounded-2xl border border-cream-200">
              <button
                type="button"
                onClick={() => setViewMode('by_patient')}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition ${
                  viewMode === 'by_patient'
                    ? 'bg-white text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Users className="w-4 h-4 text-sage-700" />
                Por paciente ({filteredItems.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('consolidated')}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition ${
                  viewMode === 'consolidated'
                    ? 'bg-white text-ink shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Boxes className="w-4 h-4 text-sage-700" />
                Por producto ({consolidatedGroups.length})
              </button>
            </div>
          ) : (
            <div className="text-xs font-bold text-ink-muted">
              {inventorySection === 'family_bundle'
                ? 'Una sola lista de resurtido por adulto mayor · sin saturar al familiar'
                : displayMode === 'table'
                  ? 'Sábana logística estilo hoja de cálculo · Ordena por columna o descarga CSV'
                  : 'Análisis predictivo de agotamiento en el tiempo y hallazgos de almacén'}
            </div>
          )}

          {inventorySection !== 'family_bundle' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-ink-muted whitespace-nowrap">
                Calcular pedido para cubrir:
              </span>
              <div className="flex items-center gap-1 bg-cream-100 p-1 rounded-xl border border-cream-200">
                {([15, 30, 60] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setTargetCycleDays(days)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition ${
                      targetCycleDays === days
                        ? 'bg-sage-600 text-white'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {days} días
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-soft absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                inventorySection === 'family_bundle'
                  ? 'Buscar adulto mayor, habitación o ítem pendiente...'
                  : inventorySection === 'hygiene'
                    ? 'Buscar insumo de higiene o adulto mayor...'
                    : 'Buscar medicamento, gramaje o adulto mayor...'
              }
              className="input-warm pl-11 !min-h-[44px] !py-2 text-sm"
            />
          </div>

          {inventorySection !== 'family_bundle' && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'urgent', label: `Urgentes (${kpis.urgentCount})` },
                  { id: 'week', label: 'Esta semana' },
                  { id: 'family', label: 'Abasto Familiar' },
                  { id: 'pharmacy', label: 'Compra Asilo' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  className={`min-h-[42px] px-3.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                    filter === f.id
                      ? 'bg-sage-600 text-white'
                      : 'bg-cream-50 text-ink-muted hover:bg-cream-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Vista dedicada: consolidado para familias (modo tarjetas) */}
      {inventorySection === 'family_bundle' && displayMode === 'cards' && (
        <section className="space-y-3">
          {filteredFamilyBundles.length === 0 ? (
            <div className="card-warm p-10 text-center text-sm text-ink-muted">
              No hay listas pendientes de resurtido familiar en este momento.
            </div>
          ) : (
            filteredFamilyBundles.map((bundle) => {
              const meds = bundle.items.filter(
                (i) => getInventoryCategory(i.med) === 'medication'
              ).length;
              const hyg = bundle.items.length - meds;
              return (
                <div
                  key={bundle.residentId}
                  className="card-warm p-5 space-y-3 border border-cream-200"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-extrabold text-ink">
                        Hab. {bundle.roomNumber} · {bundle.residentName}
                      </p>
                      <p className="text-xs text-ink-muted mt-0.5">
                        {bundle.items.length} ítems pendientes
                        {meds ? ` · ${meds} medicamento(s)` : ''}
                        {hyg ? ` · ${hyg} de higiene` : ''}
                      </p>
                    </div>
                    {canEditMeds && (
                      <button
                        type="button"
                        disabled={sendingBundleId === bundle.residentId}
                        onClick={() => handleSendConsolidatedFamilyList(bundle.residentId)}
                        className="btn-primary !min-h-[40px] !py-2 !px-4 text-xs shrink-0"
                      >
                        <BellRing className="w-4 h-4" />
                        {sendingBundleId === bundle.residentId
                          ? 'Enviando...'
                          : 'Enviar lista única'}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {bundle.items.map((item) => {
                      const isHyg = getInventoryCategory(item.med) === 'hygiene';
                      const uMeta = URGENCY_META[item.forecast.urgency];
                      return (
                        <div
                          key={item.med.id}
                          className="px-3.5 py-3 rounded-xl bg-cream-50 border border-cream-200 flex items-start gap-2.5"
                        >
                          {isHyg ? (
                            <Droplets className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                          ) : (
                            <Pill className="w-4 h-4 text-sage-700 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-ink truncate">
                              {item.med.name}
                              {item.med.dosage && item.med.dosage !== '—'
                                ? ` · ${item.med.dosage}`
                                : ''}
                            </p>
                            <p className="text-[11px] text-ink-muted mt-0.5">
                              Stock {item.med.stockCount} {item.med.unit}
                              {item.forecast.daysRemaining != null
                                ? ` · ${item.forecast.daysRemaining}d restantes`
                                : ''}
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 ${uMeta.badgeClass}`}
                          >
                            {uMeta.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </section>
      )}

      {/* MODO 1: TARJETAS (CARDS) */}
      {inventorySection !== 'family_bundle' &&
        displayMode === 'cards' &&
        viewMode === 'by_patient' && (
        <div className="space-y-3.5">
          {filteredItems.length === 0 ? (
            <div className="card-warm p-10 text-center text-sm text-ink-muted">
              {inventorySection === 'hygiene'
                ? 'No hay insumos de higiene que coincidan con este filtro.'
                : 'No hay medicamentos registrados que coincidan con este filtro logístico.'}
            </div>
          ) : (
            filteredItems.map((item) => {
              const { med, forecast, roomNumber } = item;
              const uMeta = URGENCY_META[forecast.urgency];
              const coveragePct =
                forecast.daysRemaining != null
                  ? Math.min(
                      100,
                      Math.max(4, Math.round((forecast.daysRemaining / targetCycleDays) * 100))
                    )
                  : 100;

              return (
                <div
                  key={med.id}
                  className="card-warm p-5 sm:p-6 flex flex-col gap-4 hover:border-sage-300 transition"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${uMeta.badgeClass}`}
                        >
                          {uMeta.label}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-xs font-bold ${
                            getInventoryCategory(med) === 'hygiene'
                              ? 'bg-amber-50 text-amber-900 border border-amber-200'
                              : 'bg-sage-50 text-sage-800 border border-sage-200'
                          }`}
                        >
                          {getInventoryCategory(med) === 'hygiene' ? 'Higiene' : 'Medicamento'}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-cream-100 text-ink text-xs font-bold">
                          {(med.supplySource || 'family') === 'family'
                            ? 'Abasto Familiar'
                            : 'Farmacia / Asilo'}
                        </span>
                        <Link
                          to={`/residents/${med.residentId}`}
                          className="text-xs font-extrabold text-sage-700 hover:underline"
                        >
                          Hab. {roomNumber} · {med.residentName} →
                        </Link>
                        {isAllResidencesView && (
                          <span className="text-[11px] font-bold text-ink-soft">
                            {tenantNameById.get(med.tenantId) || 'Sede'}
                          </span>
                        )}
                      </div>

                      <h3 className="text-lg font-extrabold text-ink flex items-center gap-2">
                        {getInventoryCategory(med) === 'hygiene' ? (
                          <Droplets className="w-4 h-4 text-amber-700 shrink-0" />
                        ) : (
                          <Pill className="w-4 h-4 text-sage-600 shrink-0" />
                        )}
                        <span>
                          {med.name}
                          {med.dosage && med.dosage !== '—' ? (
                            <>
                              {' '}
                              · <span className="text-sage-700">{med.dosage}</span>
                            </>
                          ) : null}
                        </span>
                      </h3>

                      <p className="text-xs text-ink-muted">
                        Pauta: <strong>{med.frequency}</strong>
                        {(med.scheduleTimes || []).length > 0
                          ? ` (${med.scheduleTimes.join(', ')})`
                          : ''}
                        {' · '}
                        <strong>
                          {forecast.unitsPerDose} {med.unit}
                        </strong>{' '}
                        por toma ={' '}
                        <strong className="text-ink">
                          {forecast.effectiveDailyUnits} {med.unit}/día
                        </strong>{' '}
                        (~{forecast.monthlyUnits}/mes)
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:min-w-[410px]">
                      <div className="p-3 rounded-2xl bg-cream-50 border border-cream-200">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                          Existencia Actual
                        </p>
                        <p className="text-lg font-extrabold text-ink mt-0.5">
                          {med.stockCount}{' '}
                          <span className="text-xs font-semibold text-ink-muted">{med.unit}</span>
                        </p>
                        <p className="text-[11px] font-bold text-sage-800 mt-0.5">
                          {forecast.daysRemaining != null
                            ? `${forecast.daysRemaining} días restantes`
                            : 'Según razón necesaria'}
                        </p>
                      </div>

                      <div className="p-3 rounded-2xl bg-cream-50 border border-cream-200">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                          Se Agota Aprox.
                        </p>
                        <p className="text-sm font-extrabold text-ink mt-1">
                          {formatShortDate(forecast.depletionDateMs)}
                        </p>
                        <p className="text-[11px] font-bold text-terracotta-600 mt-0.5">
                          {formatReorderGuidance(forecast.reorderDateMs, forecast.urgency)}
                        </p>
                      </div>

                      <div className="p-3 rounded-2xl bg-sage-50/70 border border-sage-200">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-sage-800">
                          Resurtir ({targetCycleDays}d)
                        </p>
                        <p className="text-base font-extrabold text-sage-900 mt-0.5">
                          {forecast.unitsNeededForCycle > 0
                            ? `+${forecast.unitsNeededForCycle} ${med.unit}`
                            : 'Cubierto'}
                        </p>
                        <p className="text-[11px] text-ink-muted mt-0.5">
                          {forecast.boxesNeededForCycle > 0
                            ? `≈ ${forecast.boxesNeededForCycle} caja(s) de ${forecast.unitsPerBox}`
                            : `Meta ${targetCycleDays}d completa`}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="w-full h-2.5 rounded-full bg-cream-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${uMeta.barClass}`}
                        style={{ width: `${coveragePct}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[11px] text-ink-soft">
                      <span>
                        Anticipación configurada: avisar {forecast.leadTimeDays} días antes de agotarse
                      </span>
                      <span>
                        Cobertura actual sobre meta de {targetCycleDays} días: {coveragePct}%
                      </span>
                    </div>
                  </div>

                  {canEditMeds && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-cream-100">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openRestockModal(item)}
                          className="btn-primary !min-h-[38px] !py-1.5 !px-3.5 text-xs"
                        >
                          <PackagePlus className="w-4 h-4" />
                          Registrar Entrada / Conteo
                        </button>

                        {getInventoryCategory(med) === 'hygiene' && (
                          <button
                            type="button"
                            onClick={() => handleRecordHygieneUsage(item)}
                            className="btn-secondary !min-h-[38px] !py-1.5 !px-3.5 text-xs"
                          >
                            <Droplets className="w-3.5 h-3.5 text-sage-700" />
                            Registrar consumo
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => openEditModal(med)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-ink-muted hover:bg-cream-100 hover:text-ink transition"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        Ajustar Consumo / Caja
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {inventorySection !== 'family_bundle' &&
        displayMode === 'cards' &&
        viewMode === 'consolidated' && (
        <div className="space-y-4">
          {consolidatedGroups.length === 0 ? (
            <div className="card-warm p-10 text-center text-sm text-ink-muted">
              No hay productos para agrupar con este criterio.
            </div>
          ) : (
            consolidatedGroups.map((group) => {
              const uMeta = URGENCY_META[group.worstUrgency];
              return (
                <div key={group.key} className="card-warm p-5 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${uMeta.badgeClass}`}
                        >
                          {uMeta.label}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-sage-50 text-sage-800 text-xs font-bold">
                          {group.items.length} paciente(s) activos
                        </span>
                      </div>
                      <h3 className="text-lg font-extrabold text-ink mt-1">
                        {group.name} · <span className="text-sage-700">{group.dosage}</span>
                      </h3>
                      <p className="text-xs text-ink-muted mt-0.5">
                        Consumo global en residencia:{' '}
                        <strong className="text-ink">
                          {group.totalDailyUnits} {group.unit}/día
                        </strong>{' '}
                        (~{group.totalMonthlyUnits} {group.unit} al mes)
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <div className="px-4 py-2.5 rounded-2xl bg-cream-50 border border-cream-200 text-right">
                        <p className="text-[10px] font-bold uppercase text-ink-soft">
                          Existencia Total Sede
                        </p>
                        <p className="text-lg font-extrabold text-ink">
                          {group.totalStock} {group.unit}
                        </p>
                        {group.earliestDepletionMs && (
                          <p className="text-[11px] text-terracotta-600 font-semibold">
                            1er agotamiento: {formatShortDate(group.earliestDepletionMs)}
                          </p>
                        )}
                      </div>

                      <div className="px-4 py-2.5 rounded-2xl bg-sage-50 border border-sage-200 text-right">
                        <p className="text-[10px] font-bold uppercase text-sage-800">
                          Orden Sugerida ({targetCycleDays}d)
                        </p>
                        <p className="text-lg font-extrabold text-sage-900">
                          {group.totalBoxesToOrder} caja(s)
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          {group.totalUnitsToOrder} {group.unit} requeridas
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="bg-cream-50/70 rounded-2xl border border-cream-200 divide-y divide-cream-200/80">
                    {group.items.map((it) => (
                      <div
                        key={it.med.id}
                        className="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-ink">
                            Hab. {it.roomNumber} · {it.med.residentName}
                          </span>
                          <span className="text-ink-muted">
                            ({it.forecast.effectiveDailyUnits} {it.med.unit}/día)
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className="font-bold text-ink">
                            Stock: {it.med.stockCount} {it.med.unit}
                          </span>
                          <span className="text-ink-muted">
                            Agota: <strong>{formatShortDate(it.forecast.depletionDateMs)}</strong>
                          </span>
                          {canEditMeds && (
                            <button
                              type="button"
                              onClick={() => openRestockModal(it)}
                              className="text-sage-700 font-extrabold hover:underline"
                            >
                              + Abastecer
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* MODO 2: LISTA TIPO EXCEL DE INVENTARIO Y RESURTIDO */}
      {displayMode === 'table' && (
        <ExcelTableCard
          title={
            inventorySection === 'family_bundle'
              ? 'Pendientes de resurtido familiar'
              : inventorySection === 'hygiene'
                ? 'Inventario de higiene'
                : 'Inventario de medicamentos'
          }
          subtitle={
            inventorySection === 'family_bundle'
              ? 'Ítems a incluir en la lista única que se envía al familiar.'
              : 'Vista compacta tipo Excel con proyección de días restantes, fecha de agotamiento y pedido sugerido.'
          }
          rowCount={sortedTableItems.length}
          onExportCsv={handleExportExcel}
        >
          <thead>
            <tr>
              <SortableHeader
                label="Semáforo"
                sortKey="urgency"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Residente / Hab."
                sortKey="resident"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Medicamento"
                sortKey="medication"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label="Consumo/Día"
                sortKey="daily"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="right"
              />
              <SortableHeader
                label="Existencia"
                sortKey="stock"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="right"
              />
              <SortableHeader
                label="Autonomía"
                sortKey="days"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="right"
              />
              <SortableHeader
                label="Se Agota"
                sortKey="depletion"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
              />
              <SortableHeader
                label={`Pedir (${targetCycleDays}d)`}
                sortKey="order"
                activeKey={sortKey}
                direction={sortDir}
                onSort={handleSort}
                align="right"
              />
              {canEditMeds && (
                <th className="px-3 py-2.5 bg-cream-100/90 border-b border-cream-200 font-extrabold text-[11px] uppercase tracking-wider text-ink text-right">
                  Acciones
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200/80">
            {sortedTableItems.map((item, idx) => {
              const { med, forecast, roomNumber } = item;
              const uMeta = URGENCY_META[forecast.urgency];
              return (
                <tr
                  key={med.id}
                  className={`hover:bg-sage-50/60 transition ${
                    idx % 2 === 1 ? 'bg-cream-50/40' : 'bg-white'
                  }`}
                >
                  <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${uMeta.badgeClass}`}
                    >
                      {uMeta.label}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                    <Link
                      to={`/residents/${med.residentId}`}
                      className="font-bold text-ink hover:text-sage-700 hover:underline"
                    >
                      {med.residentName}
                    </Link>
                    <span className="text-ink-muted ml-1">(Hab. {roomNumber})</span>
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                    <span className="font-extrabold text-ink">{med.name}</span>{' '}
                    <span className="text-sage-700 font-bold">{med.dosage}</span>
                    <span className="block text-[10px] text-ink-soft">
                      {(med.supplySource || 'family') === 'family'
                        ? 'Abasto Familiar'
                        : 'Compra Asilo'}{' '}
                      · {med.frequency}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-right font-bold text-ink whitespace-nowrap">
                    {forecast.effectiveDailyUnits} {med.unit}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-right font-extrabold text-ink whitespace-nowrap">
                    {med.stockCount} {med.unit}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-right font-bold text-sage-800 whitespace-nowrap">
                    {forecast.daysRemaining != null ? `${forecast.daysRemaining} d` : 'PRN'}
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 whitespace-nowrap">
                    <span className="font-bold text-ink block">
                      {formatShortDate(forecast.depletionDateMs)}
                    </span>
                    <span className="text-[10px] font-bold text-terracotta-600">
                      {formatReorderGuidance(forecast.reorderDateMs, forecast.urgency)}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 border-r border-cream-100 text-right whitespace-nowrap">
                    {forecast.unitsNeededForCycle > 0 ? (
                      <>
                        <span className="font-extrabold text-sage-900 block">
                          +{forecast.unitsNeededForCycle} {med.unit}
                        </span>
                        <span className="text-[10px] text-ink-muted">
                          ({forecast.boxesNeededForCycle} cajas)
                        </span>
                      </>
                    ) : (
                      <span className="text-sage-700 font-bold">Cubierto</span>
                    )}
                  </td>
                  {canEditMeds && (
                    <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openRestockModal(item)}
                        className="px-2.5 py-1 rounded-lg bg-sage-600 text-white text-[11px] font-bold hover:bg-sage-700"
                      >
                        + Stock
                      </button>
                      {inventorySection === 'family_bundle' &&
                        (med.supplySource || 'family') === 'family' && (
                          <button
                            type="button"
                            onClick={() => handleSendConsolidatedFamilyList(med.residentId)}
                            className="px-2 py-1 rounded-lg bg-cream-100 text-ink text-[11px] font-bold hover:bg-cream-200"
                            title="Enviar lista consolidada al familiar"
                          >
                            Lista
                          </button>
                        )}
                      {inventorySection !== 'family_bundle' && (
                        <button
                          type="button"
                          onClick={() => openEditModal(med)}
                          className="px-2 py-1 rounded-lg text-ink-muted hover:bg-cream-100 text-[11px] font-bold"
                        >
                          Editar
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </ExcelTableCard>
      )}

      {/* MODO 3: MÉTRICOS Y PROYECCIONES DE LOGÍSTICA EN EL TIEMPO */}
      {displayMode === 'metrics' && (
        <div className="space-y-5">
          <TimelineProjectionChart
            title="Curva Proyectada de Agotamiento de Tratamientos (Próximas 6 Semanas)"
            subtitle="Cantidad de medicamentos que llegarán a existencia cero en cada semana si no se reabastecen."
            points={logisticsAnalytics.depletionSeries}
            unit="meds"
            primaryLabel="Vencen esta semana"
            projectedLabel="Agotamiento proyectado"
          />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <DistributionBarsCard
              title="Estado de Cobertura del Botiquín"
              subtitle="Distribución de tratamientos activos según autonomía restante."
              items={logisticsAnalytics.urgencyBreakdown}
              unit="meds"
            />
            <DistributionBarsCard
              title="Origen Logístico de Abastecimiento"
              subtitle="Proporción entre entrega por familiares y adquisición directa de la sede."
              items={logisticsAnalytics.sourceBreakdown}
              unit="meds"
            />
          </div>

          <FindingsPanel
            title="Hallazgos de Consumo y Proyecciones de Almacén"
            findings={logisticsAnalytics.findings}
          />
        </div>
      )}

      {/* MODAL DE ENTRADA DE CAJAS / CONTEO FÍSICO */}
      {restockTarget && canEditMeds && (
        <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 space-y-4 shadow-warm-lg">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-ink">
                  Abastecimiento y Ajuste de Stock
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  {restockTarget.med.name} ({restockTarget.med.dosage}) ·{' '}
                  <strong>{restockTarget.med.residentName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="p-1.5 rounded-xl hover:bg-cream-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-2xl bg-cream-50 border border-cream-200 text-xs space-y-1">
              <p>
                Existencia actual: <strong>{restockTarget.med.stockCount}</strong>{' '}
                {restockTarget.med.unit} (
                {restockTarget.forecast.daysRemaining != null
                  ? `${restockTarget.forecast.daysRemaining} días de cobertura`
                  : 'uso eventual'}
                )
              </p>
              <p className="text-sage-800 font-semibold">
                Sugerencia para {targetCycleDays} días: +
                {restockTarget.forecast.unitsNeededForCycle} {restockTarget.med.unit} (
                {restockTarget.forecast.boxesNeededForCycle} caja(s) de{' '}
                {restockTarget.forecast.unitsPerBox})
              </p>
            </div>

            <div className="grid grid-cols-3 gap-1.5 bg-cream-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setRestockMode('add_boxes')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  restockMode === 'add_boxes' ? 'bg-white text-ink shadow-xs' : 'text-ink-muted'
                }`}
              >
                + Por Cajas
              </button>
              <button
                type="button"
                onClick={() => setRestockMode('add_units')}
                className={`py-2 rounded-lg text-xs font-bold ${
                  restockMode === 'add_units' ? 'bg-white text-ink shadow-xs' : 'text-ink-muted'
                }`}
              >
                + Unidades
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestockMode('set_exact');
                  setUnitsInput(String(restockTarget.med.stockCount));
                }}
                className={`py-2 rounded-lg text-xs font-bold ${
                  restockMode === 'set_exact' ? 'bg-white text-ink shadow-xs' : 'text-ink-muted'
                }`}
              >
                Conteo Físico
              </button>
            </div>

            {restockMode === 'add_boxes' ? (
              <div>
                <label className="label-warm">
                  Número de cajas recibidas ({restockTarget.forecast.unitsPerBox}{' '}
                  {restockTarget.med.unit} c/u)
                </label>
                <input
                  type="number"
                  min={1}
                  value={boxesCount}
                  onChange={(e) => setBoxesCount(e.target.value)}
                  className="input-warm"
                />
                <p className="text-xs text-sage-800 font-semibold mt-1.5">
                  Se sumarán{' '}
                  {Math.max(1, Number(boxesCount) || 1) * restockTarget.forecast.unitsPerBox}{' '}
                  {restockTarget.med.unit} al inventario del adulto mayor.
                </p>
              </div>
            ) : (
              <div>
                <label className="label-warm">
                  {restockMode === 'add_units'
                    ? `Unidades sueltas a ingresar (${restockTarget.med.unit})`
                    : `Existencia física real en botiquín (${restockTarget.med.unit})`}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  value={unitsInput}
                  onChange={(e) => setUnitsInput(e.target.value)}
                  className="input-warm"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestockTarget(null)}
                className="btn-secondary"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingRestock}
                onClick={handleConfirmRestock}
                className="btn-primary"
              >
                <Check className="w-4 h-4" />
                {savingRestock ? 'Actualizando...' : 'Confirmar Inventario'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE ALTA O CONFIGURACIÓN LOGÍSTICA DE MEDICAMENTO */}
      {showConfigModal && canEditMeds && (
        <div className="fixed inset-0 z-50 bg-ink/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl max-h-[92vh] overflow-y-auto p-6 space-y-4 shadow-warm-lg">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-ink">
                  {editingMed
                    ? 'Configuración Logística de Inventario'
                    : formCategory === 'hygiene'
                    ? 'Registrar Insumo de Higiene'
                    : 'Registrar Medicamento en Inventario'}
                </h3>
                <p className="text-xs text-ink-muted">
                  Vinculado al adulto mayor. Define consumo, empaque y anticipación para proyectar el resurtido.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="p-2 rounded-xl hover:bg-cream-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveConfig} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <SearchableResidentPicker
                  residents={residents}
                  value={formResidentId}
                  onChange={setFormResidentId}
                  disabled={Boolean(editingMed)}
                  required
                />
                <div>
                  <label className="label-warm">Categoría</label>
                  <div className="grid grid-cols-2 gap-1.5 bg-cream-100 p-1 rounded-xl border border-cream-200">
                    <button
                      type="button"
                      disabled={Boolean(editingMed)}
                      onClick={() => {
                        setFormCategory('medication');
                        setFormUnit('tabletas');
                        setFormFrequency('Cada 12 horas');
                        setFormScheduleTimes(['08:00', '20:00']);
                        setFormDosage('');
                        setFormEstimatedDaily('0');
                      }}
                      className={`min-h-[40px] rounded-lg text-xs font-extrabold ${
                        formCategory === 'medication'
                          ? 'bg-white text-ink shadow-xs'
                          : 'text-ink-muted'
                      }`}
                    >
                      Medicamento
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(editingMed)}
                      onClick={() => {
                        setFormCategory('hygiene');
                        applyHygienePreset(formHygieneKind);
                      }}
                      className={`min-h-[40px] rounded-lg text-xs font-extrabold ${
                        formCategory === 'hygiene'
                          ? 'bg-white text-ink shadow-xs'
                          : 'text-ink-muted'
                      }`}
                    >
                      Higiene
                    </button>
                  </div>
                </div>
              </div>

              {formCategory === 'hygiene' && (
                <div>
                  <label className="label-warm">Tipo de higiene (atajo)</label>
                  <select
                    value={formHygieneKind}
                    onChange={(e) => applyHygienePreset(e.target.value as HygieneKind)}
                    className="input-warm font-bold"
                  >
                    {(Object.keys(HYGIENE_KIND_LABELS) as HygieneKind[]).map((k) => (
                      <option key={k} value={k}>
                        {HYGIENE_KIND_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="label-warm">
                    {formCategory === 'hygiene' ? 'Nombre del insumo' : 'Nombre del medicamento'}
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={
                      formCategory === 'hygiene'
                        ? 'Ej. Papel de baño / Shampoo'
                        : 'Ej. Losartán / Apixabán'
                    }
                    className="input-warm"
                  />
                </div>
                <div>
                  <label className="label-warm">
                    {formCategory === 'hygiene' ? 'Presentación' : 'Gramaje / Dosis'}
                  </label>
                  <input
                    type="text"
                    value={formDosage}
                    onChange={(e) => setFormDosage(e.target.value)}
                    placeholder={formCategory === 'hygiene' ? 'Ej. rollo doble hoja' : '50 mg'}
                    className="input-warm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="label-warm">
                    {formCategory === 'hygiene' ? 'Ritmo de consumo' : 'Frecuencia'}
                  </label>
                  <input
                    type="text"
                    value={formFrequency}
                    onChange={(e) => setFormFrequency(e.target.value)}
                    placeholder={
                      formCategory === 'hygiene' ? 'Cada 2 días / Diario' : 'Cada 12 horas'
                    }
                    className="input-warm"
                  />
                </div>
                {formCategory === 'hygiene' ? (
                  <div>
                    <label className="label-warm">Consumo estimado / día</label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={formEstimatedDaily}
                      onChange={(e) => setFormEstimatedDaily(e.target.value)}
                      className="input-warm"
                    />
                  </div>
                ) : null}
                <div className={formCategory === 'hygiene' ? 'col-span-2 sm:col-span-1' : 'col-span-2 sm:col-span-1'}>
                  <label className="label-warm">Unidad de control</label>
                  <input
                    type="text"
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    placeholder={
                      formCategory === 'hygiene'
                        ? 'rollos / piezas / botellas'
                        : 'tabletas / cápsulas / ml'
                    }
                    className="input-warm"
                  />
                </div>
              </div>

              {formCategory === 'medication' && (
                <ScheduleTimesEditor
                  value={formScheduleTimes}
                  onChange={setFormScheduleTimes}
                  label="Horarios de administración"
                  hint="Un horario por casilla. Así se proyecta con claridad cuándo se dará cada dosis."
                />
              )}

              <div className="p-4 rounded-2xl bg-sage-50/70 border border-sage-200 space-y-3">
                <p className="text-xs font-extrabold uppercase tracking-wider text-sage-900">
                  Parámetros de Cálculo Logístico
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="label-warm">Unid. por toma</label>
                    <input
                      type="number"
                      step="0.25"
                      min={0.25}
                      value={formUnitsPerDose}
                      onChange={(e) => setFormUnitsPerDose(e.target.value)}
                      className="input-warm bg-white"
                    />
                  </div>
                  <div>
                    <label className="label-warm">Unid. por caja</label>
                    <input
                      type="number"
                      min={1}
                      value={formUnitsPerBox}
                      onChange={(e) => setFormUnitsPerBox(e.target.value)}
                      className="input-warm bg-white"
                    />
                  </div>
                  <div>
                    <label className="label-warm">Anticipación (días)</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={formLeadTimeDays}
                      onChange={(e) => setFormLeadTimeDays(e.target.value)}
                      className="input-warm bg-white"
                    />
                  </div>
                  <div>
                    <label className="label-warm">Stock actual</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      value={formStockCount}
                      onChange={(e) => setFormStockCount(e.target.value)}
                      className="input-warm bg-white"
                    />
                  </div>
                </div>

                <div
                  className={`grid grid-cols-1 ${
                    formCategory === 'medication' ? 'sm:grid-cols-2' : ''
                  } gap-3`}
                >
                  <div>
                    <label className="label-warm">Responsable de abasto</label>
                    <select
                      value={formSupplySource}
                      onChange={(e) =>
                        setFormSupplySource(e.target.value as MedicationSupplySource)
                      }
                      className="input-warm bg-white"
                    >
                      <option value="family">Provisto por Familiar</option>
                      <option value="pharmacy">Compra directa del Asilo / Farmacia</option>
                    </select>
                  </div>
                  {formCategory === 'medication' && (
                    <div>
                      <label className="label-warm">Vía de administración</label>
                      <select
                        value={formRoute}
                        onChange={(e) => setFormRoute(e.target.value as MedicationRoute)}
                        className="input-warm bg-white"
                      >
                        <option value="oral">Oral</option>
                        <option value="sublingual">Sublingual</option>
                        <option value="topical">Tópica</option>
                        <option value="injectable">Inyectable / SC</option>
                        <option value="inhaled">Inhalada</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="label-warm">Instrucciones / Notas de almacén</label>
                <input
                  type="text"
                  value={formInstructions}
                  onChange={(e) => setFormInstructions(e.target.value)}
                  placeholder="Conservar en lugar fresco, marca patente o genérico..."
                  className="input-warm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConfigModal(false)}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={savingConfig} className="btn-primary">
                  <Check className="w-4 h-4" />
                  {savingConfig ? 'Guardando...' : 'Guardar en Inventario'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
