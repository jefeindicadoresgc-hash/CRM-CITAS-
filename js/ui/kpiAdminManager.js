// =====================================================================
// ARCHIVO: /js/ui/kpiAdminManager.js
// OBJETIVO: Tablero Directivo de KPIs (Solo Admin 0520) + Impresión
// OPTIMIZACIÓN: Lecturas bajo demanda con caché en RAM
// =====================================================================
import { doc, getDoc, collection, getDocs } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { db } from '../config/firebaseConfig.js?v=4.0';
import { esClienteRezagado, toISODate, escapeHtml } from '../utils/pipelineRules.js?v=4.0';

//#region SECCIÓN 1: ESTADO, CACHÉ EN RAM Y UTILIDADES DE FECHA
const auditCache = new Map(); // Cachea auditoria_citas/{YYYY-MM-DD} en RAM
let perdidosDefCache = null;  // Cachea perdidos_definitivos en RAM (1 lectura por sesión)
let kpiViewMode = 'semana';   // 'semana' | 'mes'
let weekOffset = 0;           // 0 = semana actual, -1 = anterior, etc.
let dbRef = [];
let currentMesFiltro = '';

function formatShortDate(iso) {
    const [y, m, d] = iso.split('-');
    const meses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return `${d} ${meses[parseInt(m, 10) - 1]}`;
}

function getDayNameES(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const dias = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    return dias[date.getDay()];
}

function getWeekDates(offset = 0) {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const day = hoy.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(hoy);
    monday.setDate(hoy.getDate() + diffToMonday + (offset * 7));

    const dates = [];
    for (let i = 0; i < 6; i++) {
        const d = new Date(monday);
        d.setDate(monday.getDate() + i);
        dates.push(toISODate(d));
    }
    return dates;
}

function getMonthWorkDates(mesAnio) {
    if (!mesAnio || !mesAnio.includes('-')) return [];
    const [y, m] = mesAnio.split('-').map(Number);
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);

    const lastDay = new Date(y, m, 0).getDate();
    const dates = [];
    for (let day = 1; day <= lastDay; day++) {
        const d = new Date(y, m - 1, day);
        if (d > hoy) break;
        if (d.getDay() !== 0) dates.push(toISODate(d));
    }
    return dates;
}

function formatDurationMs(ms) {
    if (!ms || ms <= 0) return 'N/D';
    const totalSecs = Math.round(ms / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    if (mins === 0) return `${secs}s`;
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

// Calcula tiempo promedio entre contactos de un día (excluye pausas > 45 min como comida)
function calcularTiempoPromedioEventos(eventos) {
    if (!Array.isArray(eventos) || eventos.length < 2) return { avgMs: 0, countGaps: 0, first: '-', last: '-' };
    const sorted = [...eventos].filter(e => e.ts).sort((a, b) => a.ts - b.ts);
    if (sorted.length < 2) return { avgMs: 0, countGaps: 0, first: sorted[0]?.hora?.slice(0, 5) || '-', last: sorted[0]?.hora?.slice(0, 5) || '-' };

    let sumMs = 0;
    let countGaps = 0;
    const MAX_GAP_MS = 45 * 60 * 1000;

    for (let i = 1; i < sorted.length; i++) {
        const diff = sorted[i].ts - sorted[i - 1].ts;
        if (diff > 0 && diff <= MAX_GAP_MS) {
            sumMs += diff;
            countGaps++;
        }
    }

    return {
        avgMs: countGaps > 0 ? sumMs / countGaps : 0,
        countGaps,
        first: sorted[0].hora ? sorted[0].hora.slice(0, 5) : '-',
        last: sorted[sorted.length - 1].hora ? sorted[sorted.length - 1].hora.slice(0, 5) : '-'
    };
}
//#endregion

//#region SECCIÓN 2: DESCARGA BAJO DEMANDA CON CACHÉ EN RAM
async function fetchAuditDays(isoDates) {
    const todayISO = toISODate(new Date());
    const toFetch = isoDates.filter(iso => {
        if (iso > todayISO) return false;
        if (iso === todayISO) return true;
        return !auditCache.has(iso);
    });

    if (toFetch.length > 0) {
        await Promise.all(toFetch.map(async (iso) => {
            try {
                const snap = await getDoc(doc(db, "auditoria_citas", iso));
                auditCache.set(iso, snap.exists() ? snap.data() : null);
            } catch (err) {
                console.warn(`No se pudo leer auditoria_citas/${iso}:`, err);
                auditCache.set(iso, null);
            }
        }));
    }

    return isoDates.map(iso => ({
        iso,
        data: auditCache.get(iso) || null
    }));
}

async function fetchPerdidosDefinitivos() {
    if (Array.isArray(perdidosDefCache)) return perdidosDefCache;
    try {
        const snap = await getDocs(collection(db, "perdidos_definitivos"));
        perdidosDefCache = [];
        snap.forEach(d => perdidosDefCache.push({ firebaseId: d.id, ...d.data() }));
        perdidosDefCache.sort((a, b) => String(b.fecha_perdido_definitivo || '').localeCompare(String(a.fecha_perdido_definitivo || '')));
    } catch (err) {
        console.warn("No se pudo leer perdidos_definitivos:", err);
        perdidosDefCache = [];
    }
    return perdidosDefCache;
}
//#endregion

//#region SECCIÓN 3: RENDER PRINCIPAL DEL TABLERO DE KPIs
export async function renderKpiAdminDashboard(database, mesFiltro) {
    dbRef = database;
    currentMesFiltro = mesFiltro;

    const container = document.getElementById('kpi-admin-section');
    if (!container) return;

    container.innerHTML = `<div style="text-align:center; padding:40px; color:var(--am-muted); font-weight:600;">Cargando indicadores directivos... ⏳</div>`;

    const fechas = kpiViewMode === 'semana' ? getWeekDates(weekOffset) : getMonthWorkDates(mesFiltro);
    const [auditRows, perdidosDefList] = await Promise.all([
        fetchAuditDays(fechas),
        fetchPerdidosDefinitivos()
    ]);

    // 1. Consolidar métricas de actividad (auditoria_citas)
    let totalGestiones = 0;
    let totalCitasPeriodo = 0;
    let totalPerdidosPeriodo = 0;
    let totalAlertas = 0;
    let totalMeta = 0;
    let totalContactadosMeta = 0;
    let diasActivos = 0;
    let sumTiempoMs = 0;
    let totalGapsTiempo = 0;

    const filasDiarias = auditRows.map(({ iso, data }) => {
        if (!data) {
            return { iso, activo: false, meta: 0, metaDone: 0, pctMeta: 0, gestiones: 0, citas: 0, perdidos: 0, alertas: 0, alertasLista: [], avgMs: 0, first: '-', last: '-' };
        }
        const gestiones = data.total_gestiones || 0;
        const citas = data.citas_agendadas || 0;
        const perdidos = data.perdidos || 0;
        const alertas = data.total_alertas || 0;
        const alertasLista = Array.isArray(data.alertas) ? data.alertas : [];
        const meta = Array.isArray(data.meta_ids) ? data.meta_ids.length : 0;
        const metaDone = Array.isArray(data.contactados_meta_ids) ? data.contactados_meta_ids.length : 0;
        const pctMeta = meta > 0 ? Math.min(100, Math.round((metaDone / meta) * 100)) : 0;
        const tiempos = calcularTiempoPromedioEventos(data.eventos || []);

        if (gestiones > 0) diasActivos++;
        totalGestiones += gestiones;
        totalCitasPeriodo += citas;
        totalPerdidosPeriodo += perdidos;
        totalAlertas += alertas;
        totalMeta += meta;
        totalContactadosMeta += metaDone;
        if (tiempos.countGaps > 0) {
            sumTiempoMs += tiempos.avgMs * tiempos.countGaps;
            totalGapsTiempo += tiempos.countGaps;
        }

        return {
            iso,
            activo: gestiones > 0 || meta > 0,
            meta,
            metaDone,
            pctMeta,
            gestiones,
            citas,
            perdidos,
            alertas,
            alertasLista,
            avgMs: tiempos.avgMs,
            first: tiempos.first,
            last: tiempos.last
        };
    });

    const promContactosDia = diasActivos > 0 ? (totalGestiones / diasActivos).toFixed(1) : '0.0';
    const promTiempoGlobal = totalGapsTiempo > 0 ? formatDurationMs(sumTiempoMs / totalGapsTiempo) : 'N/D';
    const pctMetaGlobal = totalMeta > 0 ? Math.min(100, Math.round((totalContactadosMeta / totalMeta) * 100)) : 0;
    const tasaCitaGestiones = totalGestiones > 0 ? ((totalCitasPeriodo / totalGestiones) * 100).toFixed(1) : '0.0';

    // 2. Consolidar métricas de cartera (0 lecturas, directo de RAM)
    const esRez = (d) => Boolean(d && (d.es_rezagado || d.contactado === 'DEMORADO'));
    const delMes = database.filter(d => d && d.tab_type !== 'papelera' && d.tab_type !== 'inactivos' && d.mes_anio === mesFiltro);
    const inactivosActivos = database.filter(d => d && d.tab_type === 'inactivos');

    const grupos = {
        activos: delMes.filter(d => d.tab_type === 'activos' && !esRez(d)),
        primer: delMes.filter(d => d.tab_type === 'primer' && !esRez(d)),
        rezagados: delMes.filter(d => esRez(d)),
        inactivos: inactivosActivos
    };

    const calcResumenBase = (arr) => {
        const total = arr.length;
        const efectivas = arr.filter(d => d.contactado === 'CITA_EFECTIVA').length;
        const proactivos = arr.filter(d => d.contactado === 'PROACTIVO' || d.contactado === 'PROACTIVO_CONFIRMADO').length;
        const perdidos = arr.filter(d => d.contactado === 'PERDIDO').length;
        const citadosPend = arr.filter(d => d.agendo === 'SI' && d.contactado !== 'CITA_EFECTIVA' && d.contactado !== 'PERDIDO' && d.contactado !== 'PROACTIVO' && d.contactado !== 'PROACTIVO_CONFIRMADO').length;
        const pendientes = total - efectivas - proactivos - perdidos - citadosPend;
        const citadosTotales = citadosPend + efectivas;
        const baseContactable = Math.max(0, total - proactivos);
        const tasaCita = baseContactable > 0 ? ((citadosTotales / baseContactable) * 100).toFixed(1) : '0.0';
        const showRate = citadosTotales > 0 ? ((efectivas / citadosTotales) * 100).toFixed(1) : '0.0';
        return { total, pendientes, citadosPend, citadosTotales, efectivas, proactivos, perdidos, tasaCita, showRate };
    };

    const resActivos = calcResumenBase(grupos.activos);
    const resPrimer = calcResumenBase(grupos.primer);
    const resRezagados = calcResumenBase(grupos.rezagados);
    const resInactivos = calcResumenBase(grupos.inactivos);
    const resTotal = calcResumenBase(delMes);

    // 3. Flujo Autónomo y Reprogramaciones
    const brincosRezagadosMes = database.filter(d => esRez(d) && (String(d.fecha_ingreso_rezagado || '').startsWith(mesFiltro) || d.mes_anio === mesFiltro)).length;
    const brincosInactivosMes = inactivosActivos.filter(d => String(d.fecha_ingreso_inactivo || '').startsWith(mesFiltro)).length;
    const perdidosDefMes = perdidosDefList.filter(d => String(d.mes_perdido_definitivo || '').startsWith(mesFiltro)).length;
    const totalReprogramacionesMes = delMes.reduce((acc, d) => acc + (d.reprogramaciones || 0), 0);

    // 4. Radiografía de Perdidos (del mes seleccionado)
    const perdidosMes = delMes.filter(d => d.contactado === 'PERDIDO');
    const motivosMap = {};
    perdidosMes.forEach(c => {
        const mot = (c.motivo_pausa || 'Sin motivo especificado').trim();
        motivosMap[mot] = (motivosMap[mot] || 0) + 1;
    });
    const motivosRanking = Object.entries(motivosMap).sort((a, b) => b[1] - a[1]);
    const pctPerdidaTotal = delMes.length > 0 ? ((perdidosMes.length / delMes.length) * 100).toFixed(1) : '0.0';

    // 5. Cuello de botella: en qué paso están los pendientes del mes (Activos/Primer: 7 pasos + tolerancia)
    const pasoLabels = ['Paso 1 (45D)', 'Paso 2 (30D)', 'Paso 3 (21D)', 'Paso 4 (15D)', 'Paso 5 (11D)', 'Paso 6 (3D)', 'Paso 7 (Día Cero)', 'En Tolerancia (7/7)'];
    const pasosCount = [0, 0, 0, 0, 0, 0, 0, 0];
    delMes.forEach(d => {
        if (esClienteRezagado(d)) return;
        if (d.agendo === 'SI' || d.contactado === 'CITA_EFECTIVA' || d.contactado === 'PROACTIVO' || d.contactado === 'PROACTIVO_CONFIRMADO' || d.contactado === 'PERDIDO') return;
        const idx = Math.min(Math.max(d.paso_actual || 0, 0), 7);
        pasosCount[idx]++;
    });
    const maxPasoVal = Math.max(1, ...pasosCount);

    const rangoTexto = kpiViewMode === 'semana'
        ? `${formatShortDate(fechas[0])} — ${formatShortDate(fechas[fechas.length - 1])}`
        : `Acumulado ${mesFiltro}`;

    const filasMostrar = kpiViewMode === 'semana' ? filasDiarias : filasDiarias.filter(f => f.activo).reverse();

    // 6. Renderizado HTML
    container.innerHTML = `
        <div class="kpi-toolbar">
            <div>
                <span class="daily-goal-eyebrow">PANEL DIRECTIVO · SOLO ADMIN</span>
                <h3 class="kpi-main-title">Indicadores de Desempeño (${rangoTexto})</h3>
            </div>
            <div class="kpi-controls">
                <div class="kpi-mode-switch">
                    <button type="button" id="kpi-btn-semana" class="badge-apple ${kpiViewMode === 'semana' ? 'active' : ''}">Por Semana</button>
                    <button type="button" id="kpi-btn-mes" class="badge-apple ${kpiViewMode === 'mes' ? 'active' : ''}">Acumulado Mes</button>
                </div>
                ${kpiViewMode === 'semana' ? `
                <div class="kpi-week-nav">
                    <button type="button" id="kpi-prev-week" class="btn-corp-outline">‹ Anterior</button>
                    <button type="button" id="kpi-curr-week" class="btn-corp-outline" ${weekOffset === 0 ? 'disabled style="opacity:0.5;"' : ''}>Hoy</button>
                    <button type="button" id="kpi-next-week" class="btn-corp-outline" ${weekOffset >= 0 ? 'disabled style="opacity:0.5;"' : ''}>Siguiente ›</button>
                </div>` : ''}
                <button type="button" id="kpi-btn-print" class="btn-corp-primary" style="padding:7px 14px !important;">🖨️ Imprimir Presentación</button>
            </div>
        </div>

        <!-- FILA 1: 6 TARJETAS EJECUTIVAS -->
        <div class="kpi-cards-grid">
            <div class="kpi-card">
                <span class="kpi-card-label">PROM. CONTACTOS / DÍA</span>
                <div class="kpi-card-value">${promContactosDia}</div>
                <span class="kpi-card-sub">${totalGestiones} gestiones en ${diasActivos} días activos</span>
            </div>
            <div class="kpi-card">
                <span class="kpi-card-label">TIEMPO PROM. / CONTACTO</span>
                <div class="kpi-card-value">${promTiempoGlobal}</div>
                <span class="kpi-card-sub">Ritmo operativo (sin pausas >45m)</span>
            </div>
            <div class="kpi-card">
                <span class="kpi-card-label">CUMPLIMIENTO META DIARIA</span>
                <div class="kpi-card-value" style="color:${pctMetaGlobal >= 80 ? '#547a53' : '#c98a1c'};">${pctMetaGlobal}%</div>
                <span class="kpi-card-sub">${totalContactadosMeta} de ${totalMeta} contactos del día</span>
            </div>
            <div class="kpi-card">
                <span class="kpi-card-label">CITAS AGENDADAS (${kpiViewMode === 'semana' ? 'SEM' : 'MES'})</span>
                <div class="kpi-card-value">${totalCitasPeriodo}</div>
                <span class="kpi-card-sub">${tasaCitaGestiones}% conversión sobre gestiones</span>
            </div>
            <div class="kpi-card kpi-card-priority">
                <span class="kpi-card-label" style="color:#722227;">RESCATE REZAGADOS (MES)</span>
                <div class="kpi-card-value" style="color:#722227;">${resRezagados.efectivas} <span style="font-size:14px; font-weight:600;">en taller</span></div>
                <span class="kpi-card-sub">${resRezagados.citadosTotales} citados de ${resRezagados.total} rezagados</span>
            </div>
            <div class="kpi-card">
                <span class="kpi-card-label">ALERTAS DE CALIDAD</span>
                <div class="kpi-card-value" style="color:${totalAlertas > 0 ? '#722227' : '#547a53'};">${totalAlertas}</div>
                <span class="kpi-card-sub">Ráfagas, repetitivos o doble toque</span>
            </div>
        </div>

        <!-- FILA 1.5: FLUJO AUTÓNOMO Y FUGA DE CARTERA -->
        <div class="kpi-panel-block">
            <h4 class="kpi-block-title">Flujo Autónomo de Cartera (${mesFiltro})</h4>
            <div class="kpi-auto-grid">
                <div class="kpi-auto-item">
                    <span class="kpi-card-label">BRINCARON A REZAGADOS</span>
                    <strong style="color:#c98a1c;">${brincosRezagadosMes}</strong>
                    <small>Sin cita tras 2 días de tolerancia</small>
                </div>
                <div class="kpi-auto-item">
                    <span class="kpi-card-label">BRINCARON A INACTIVOS</span>
                    <strong style="color:#231f1c;">${brincosInactivosMes} <span style="font-size:12px; font-weight:500;">(${inactivosActivos.length} activos)</span></strong>
                    <small>Tras agotar 3 pasos en Rezagados</small>
                </div>
                <div class="kpi-auto-item">
                    <span class="kpi-card-label">PERDIDOS DEFINITIVOS</span>
                    <strong style="color:#722227;">${perdidosDefMes} <span style="font-size:12px; font-weight:500;">(${perdidosDefList.length} histórico)</span></strong>
                    <small>Agotaron 8 contactos en Inactivos</small>
                </div>
                <div class="kpi-auto-item">
                    <span class="kpi-card-label">REPROGRAMACIONES (*)</span>
                    <strong style="color:#c98a1c;">${totalReprogramacionesMes}</strong>
                    <small>Cambios de fecha detectados en Prepiking</small>
                </div>
            </div>
        </div>

        <!-- FILA 2: PULSO DIARIO -->
        <div class="kpi-panel-block">
            <h4 class="kpi-block-title">Pulso Diario de Operación (${kpiViewMode === 'semana' ? 'Lunes a Sábado' : 'Días con actividad en el mes'})</h4>
            <div class="table-responsive">
                <table class="corp-table">
                    <thead>
                        <tr>
                            <th>DÍA</th>
                            <th>META HOY</th>
                            <th>CUMPLIMIENTO</th>
                            <th>GESTIONES</th>
                            <th>TIEMPO PROM.</th>
                            <th>CITAS</th>
                            <th>PERDIDOS</th>
                            <th>HORARIO</th>
                            <th>ALERTAS</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${filasMostrar.length === 0
                            ? `<tr><td colspan="9" style="text-align:center; color:var(--am-muted); padding:24px;">Sin actividad registrada en este periodo.</td></tr>`
                            : filasMostrar.map(f => `
                                <tr>
                                    <td><strong>${getDayNameES(f.iso)}</strong> <span style="color:var(--am-muted); font-size:11px;">${formatShortDate(f.iso)}</span></td>
                                    <td>${f.metaDone} / ${f.meta}</td>
                                    <td>
                                        <div style="display:flex; align-items:center; gap:8px;">
                                            <div class="kpi-mini-bar"><div style="width:${f.pctMeta}%; background:${f.pctMeta >= 80 ? '#547a53' : '#c98a1c'};"></div></div>
                                            <span style="font-weight:700; font-size:11px;">${f.pctMeta}%</span>
                                        </div>
                                    </td>
                                    <td><strong>${f.gestiones}</strong></td>
                                    <td>${formatDurationMs(f.avgMs)}</td>
                                    <td style="color:#547a53; font-weight:700;">${f.citas}</td>
                                    <td style="color:#722227;">${f.perdidos}</td>
                                    <td style="font-size:11px; color:var(--am-muted);">${f.first} - ${f.last}</td>
                                    <td>${f.alertas > 0
                                        ? `<details class="kpi-alert-details">
                                                <summary style="color:#722227; font-weight:700; cursor:pointer;">⚠️ ${f.alertas}</summary>
                                                <div class="kpi-alert-list">
                                                    ${f.alertasLista.length === 0
                                                        ? '<em>Sin detalle guardado</em>'
                                                        : f.alertasLista.map(a => `
                                                            <div class="kpi-alert-row">
                                                                <span class="kpi-alert-chip">${escapeHtml(a.codigo || 'ALERTA')}</span>
                                                                <span><strong>${escapeHtml((a.hora || '').slice(0, 5))}</strong> · ${escapeHtml(a.cliente || 'N/D')}</span>
                                                                <small>${escapeHtml(a.detalle || '')}</small>
                                                            </div>
                                                        `).join('')
                                                    }
                                                </div>
                                           </details>`
                                        : '<span style="color:#547a53;">OK</span>'
                                    }</td>
                                </tr>
                            `).join('')
                        }
                    </tbody>
                </table>
            </div>
        </div>

        <!-- FILA 3: EMBUDO POR BASE -->
        <div class="kpi-panel-block">
            <h4 class="kpi-block-title">Embudo de Conversión por Base (${mesFiltro})</h4>
            <div class="table-responsive">
                <table class="corp-table">
                    <thead>
                        <tr>
                            <th>BASE</th>
                            <th>ASIGNADOS</th>
                            <th>PENDIENTES</th>
                            <th>CITADOS TOTALES</th>
                            <th>CITAS EFECTIVAS</th>
                            <th>TASA CITA %</th>
                            <th>ASISTENCIA (SHOW-RATE)</th>
                            <th>PERDIDOS</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td><strong>Base Activos</strong></td>
                            <td>${resActivos.total}</td>
                            <td>${resActivos.pendientes}</td>
                            <td>${resActivos.citadosTotales}</td>
                            <td style="color:#547a53; font-weight:700;">${resActivos.efectivas}</td>
                            <td><strong>${resActivos.tasaCita}%</strong></td>
                            <td><strong>${resActivos.showRate}%</strong></td>
                            <td style="color:#722227;">${resActivos.perdidos}</td>
                        </tr>
                        <tr>
                            <td><strong>Primer Servicio</strong></td>
                            <td>${resPrimer.total}</td>
                            <td>${resPrimer.pendientes}</td>
                            <td>${resPrimer.citadosTotales}</td>
                            <td style="color:#547a53; font-weight:700;">${resPrimer.efectivas}</td>
                            <td><strong>${resPrimer.tasaCita}%</strong></td>
                            <td><strong>${resPrimer.showRate}%</strong></td>
                            <td style="color:#722227;">${resPrimer.perdidos}</td>
                        </tr>
                        <tr style="background:rgba(114,34,39,0.05);">
                            <td><strong style="color:#722227;">Base Rezagados</strong></td>
                            <td>${resRezagados.total}</td>
                            <td>${resRezagados.pendientes}</td>
                            <td style="color:#722227; font-weight:700;">${resRezagados.citadosTotales}</td>
                            <td style="color:#547a53; font-weight:700;">${resRezagados.efectivas}</td>
                            <td><strong>${resRezagados.tasaCita}%</strong></td>
                            <td><strong>${resRezagados.showRate}%</strong></td>
                            <td style="color:#722227;">${resRezagados.perdidos}</td>
                        </tr>
                        <tr>
                            <td><strong>Base Inactivos (Continua)</strong></td>
                            <td>${resInactivos.total}</td>
                            <td>${resInactivos.pendientes}</td>
                            <td>${resInactivos.citadosTotales}</td>
                            <td style="color:#547a53; font-weight:700;">${resInactivos.efectivas}</td>
                            <td><strong>${resInactivos.tasaCita}%</strong></td>
                            <td><strong>${resInactivos.showRate}%</strong></td>
                            <td style="color:#722227;">${resInactivos.perdidos}</td>
                        </tr>
                        <tr style="border-top:2px solid var(--am-ink); font-weight:700;">
                            <td>TOTAL MES (Sin Inactivos)</td>
                            <td>${resTotal.total}</td>
                            <td>${resTotal.pendientes}</td>
                            <td>${resTotal.citadosTotales}</td>
                            <td style="color:#547a53;">${resTotal.efectivas}</td>
                            <td>${resTotal.tasaCita}%</td>
                            <td>${resTotal.showRate}%</td>
                            <td style="color:#722227;">${resTotal.perdidos}</td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>

        <!-- FILA 4: RADIOGRAFÍA DE PERDIDOS + CUELLO DE BOTELLA -->
        <div class="kpi-two-col" style="margin-bottom:18px;">
            <div class="kpi-panel-block">
                <h4 class="kpi-block-title">Motivos de Pérdida (${perdidosMes.length} clientes · ${pctPerdidaTotal}% de la base)</h4>
                ${motivosRanking.length === 0
                    ? `<p style="font-size:12px; color:var(--am-muted); padding:10px 0;">Sin clientes perdidos registrados en este mes.</p>`
                    : motivosRanking.map(([motivo, cant]) => {
                        const pct = Math.round((cant / perdidosMes.length) * 100);
                        return `
                            <div class="kpi-bar-row">
                                <div class="kpi-bar-head">
                                    <span>${escapeHtml(motivo)}</span>
                                    <strong>${cant} (${pct}%)</strong>
                                </div>
                                <div class="kpi-bar-track"><div class="kpi-bar-fill danger" style="width:${pct}%;"></div></div>
                            </div>
                        `;
                    }).join('')
                }
            </div>

            <div class="kpi-panel-block">
                <h4 class="kpi-block-title">Cuello de Botella: Pendientes por Paso (${mesFiltro})</h4>
                ${pasosCount.map((cant, idx) => {
                    const pct = Math.round((cant / maxPasoVal) * 100);
                    return `
                        <div class="kpi-bar-row">
                            <div class="kpi-bar-head">
                                <span>${pasoLabels[idx]}</span>
                                <strong>${cant} clientes</strong>
                            </div>
                            <div class="kpi-bar-track"><div class="kpi-bar-fill" style="width:${pct}%;"></div></div>
                        </div>
                    `;
                }).join('')}
            </div>
        </div>

        <!-- FILA 5: HISTORIAL DE PERDIDOS DEFINITIVOS (8 CONTACTOS AGOTADOS) -->
        <div class="kpi-panel-block">
            <h4 class="kpi-block-title">Archivo Histórico: Perdidos Definitivos (${perdidosDefList.length})</h4>
            ${perdidosDefList.length === 0
                ? `<p style="font-size:12px; color:var(--am-muted);">Aún no hay clientes que hayan completado los 8 contactos de Inactivos sin asistir.</p>`
                : `<div class="table-responsive">
                    <table class="corp-table">
                        <thead>
                            <tr>
                                <th>FECHA BAJA</th>
                                <th>CLIENTE</th>
                                <th>VIN / VEHÍCULO</th>
                                <th>TELÉFONO</th>
                                <th>HISTORIAL COMPLETO</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${perdidosDefList.map(c => `
                                <tr>
                                    <td><strong>${escapeHtml(c.fecha_perdido_definitivo || 'N/D')}</strong></td>
                                    <td><strong>${escapeHtml(c.cliente || 'Sin Nombre')}</strong></td>
                                    <td style="font-size:11px;">${escapeHtml(c.vin || 'N/D')}<br><span style="color:var(--am-muted);">${escapeHtml(c.auto || '')} ${escapeHtml(c.modelo_anio || '')}</span></td>
                                    <td>${escapeHtml(c.telefono || 'N/D')}</td>
                                    <td>
                                        <details class="kpi-def-details">
                                            <summary>Ver ${(c.llamadas || []).length} registros</summary>
                                            <div class="kpi-def-history">
                                                ${(c.llamadas || []).slice().reverse().map(l => `<div>${escapeHtml(l)}</div>`).join('') || '<em>Sin historial</em>'}
                                            </div>
                                        </details>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>`
            }
        </div>
    `;

    // Listeners de navegación interna e impresión
    document.getElementById('kpi-btn-semana')?.addEventListener('click', () => {
        kpiViewMode = 'semana';
        renderKpiAdminDashboard(dbRef, currentMesFiltro);
    });
    document.getElementById('kpi-btn-mes')?.addEventListener('click', () => {
        kpiViewMode = 'mes';
        renderKpiAdminDashboard(dbRef, currentMesFiltro);
    });
    document.getElementById('kpi-prev-week')?.addEventListener('click', () => {
        weekOffset--;
        renderKpiAdminDashboard(dbRef, currentMesFiltro);
    });
    document.getElementById('kpi-curr-week')?.addEventListener('click', () => {
        weekOffset = 0;
        renderKpiAdminDashboard(dbRef, currentMesFiltro);
    });
    document.getElementById('kpi-next-week')?.addEventListener('click', () => {
        if (weekOffset < 0) {
            weekOffset++;
            renderKpiAdminDashboard(dbRef, currentMesFiltro);
        }
    });
    document.getElementById('kpi-btn-print')?.addEventListener('click', () => {
        window.print();
    });
}
//#endregion