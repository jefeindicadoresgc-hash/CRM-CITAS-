// =====================================================================
// ARCHIVO: /js/logic/auditoriaLogic.js
// OBJETIVO: Auditor silencioso + Meta Diaria + Rezagados (+7, +15, +25)
// COLECCIÓN FIRESTORE: auditoria_citas / {YYYY-MM-DD}
// =====================================================================
import { doc, setDoc, increment, arrayUnion } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { db } from '../config/firebaseConfig.js';

//#region SECCIÓN 1: UTILIDADES DE FECHA Y MEMORIA DE SESIÓN
const STORAGE_KEY = 'crm_auditor_session_v1';

function getFechaHoyISO(now) {
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

function getHoraStr(now) {
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
}

function getSessionState(fechaHoy) {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed.fecha === fechaHoy) return parsed;
        }
    } catch (_) {}
    return {
        fecha: fechaHoy,
        lastTs: null,
        touchedClients: {},
        recentComments: []
    };
}

function saveSessionState(state) {
    try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
}

function calcularFechaContactoEsperada(client, pasoEvaluado) {
    if (!client) return null;

    // 1. Base Inactivos: 8 contactos cada 15 días (+15 a +120) desde fecha_ingreso_inactivo
    if (client.tab_type === 'inactivos') {
        const diasSumar = [15, 30, 45, 60, 75, 90, 105, 120];
        if (pasoEvaluado < 0 || pasoEvaluado >= diasSumar.length) return null;

        let baseDate = null;
        if (client.fecha_ingreso_inactivo && String(client.fecha_ingreso_inactivo).includes('-')) {
            const [y, m, d] = String(client.fecha_ingreso_inactivo).split('-').map(Number);
            baseDate = new Date(y, m - 1, d);
        } else if (client.proximo_servicio && String(client.proximo_servicio).includes('/')) {
            const p = String(client.proximo_servicio).split('/');
            if (p.length === 3) baseDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
        }
        if (!baseDate || isNaN(baseDate.getTime())) return null;

        baseDate.setDate(baseDate.getDate() + diasSumar[pasoEvaluado]);
        if (baseDate.getDay() === 0) baseDate.setDate(baseDate.getDate() + 1);
        baseDate.setHours(0, 0, 0, 0);
        return baseDate;
    }

    // 2. Activos, Primer Servicio y Rezagados
    if (!client.proximo_servicio || client.proximo_servicio === "Sin Fecha") return null;
    const p = String(client.proximo_servicio).split('/');
    if (p.length !== 3) return null;

    const targetDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));

    if (client.es_rezagado || client.contactado === 'DEMORADO') {
        const diasSumar = [7, 15, 25];
        const daysToAdd = (pasoEvaluado >= 0 && pasoEvaluado < diasSumar.length) ? diasSumar[pasoEvaluado] : 25;
        targetDate.setDate(targetDate.getDate() + daysToAdd);
    } else {
        const diasRestar = [45, 30, 21, 15, 11, 3, 0];
        const daysToSub = (pasoEvaluado >= 0 && pasoEvaluado < diasRestar.length) ? diasRestar[pasoEvaluado] : 0;
        targetDate.setDate(targetDate.getDate() - daysToSub);
    }

    // Si el contacto cae en domingo (0), se recorre automáticamente al lunes (+1 día)
    if (targetDate.getDay() === 0) {
        targetDate.setDate(targetDate.getDate() + 1);
    }

    targetDate.setHours(0, 0, 0, 0);
    return targetDate;
}

function esMismoDia(fechaA, fechaB) {
    if (!fechaA || !fechaB) return false;
    return (
        fechaA.getFullYear() === fechaB.getFullYear() &&
        fechaA.getMonth() === fechaB.getMonth() &&
        fechaA.getDate() === fechaB.getDate()
    );
}
//#endregion

//#region SECCIÓN 2: META DIARIA (0 LECTURAS · MÁXIMO 1 ESCRITURA POR SESIÓN)
export async function registrarMetaDiariaSilenciosa(allDatabase) {
    try {
        if (!Array.isArray(allDatabase) || allDatabase.length === 0) return;

        const now = new Date();
        const fechaHoy = getFechaHoyISO(now);
        const flagKey = `crm_meta_enviada_${fechaHoy}`;

        // Candado: si ya se envió la meta en esta sesión, no vuelve a escribir en Firebase
        if (sessionStorage.getItem(flagKey) === '1') return;

        const hoyCero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const metaIds = [];

        allDatabase.forEach((client) => {
            if (!client || client.tab_type === 'papelera') return;
            if (
                client.agendo === 'SI' ||
                client.contactado === 'CITA_EFECTIVA' ||
                client.contactado === 'PROACTIVO' ||
                client.contactado === 'PROACTIVO_CONFIRMADO' ||
                client.contactado === 'PERDIDO'
            ) {
                return;
            }

            // Si es rezagado (>=3) o inactivo (>=8), ya cerró su ciclo
            if ((client.es_rezagado || client.contactado === 'DEMORADO') && (client.paso_actual || 0) >= 3) return;
            if (client.tab_type === 'inactivos' && (client.paso_actual || 0) >= 8) return;

            const fechaEsperada = calcularFechaContactoEsperada(client, client.paso_actual || 0);
            if (esMismoDia(fechaEsperada, hoyCero)) {
                const cid = client.firebaseId || client.vin;
                if (cid) metaIds.push(cid);
            }
        });

        sessionStorage.setItem(flagKey, '1');
        if (metaIds.length === 0) return;

        await setDoc(
            doc(db, "auditoria_citas", fechaHoy),
            {
                fecha: fechaHoy,
                meta_ids: arrayUnion(...metaIds)
            },
            { merge: true }
        );
    } catch (err) {
        console.warn("Meta diaria silenciosa omitida:", err);
    }
}
//#endregion

//#region SECCIÓN 3: MOTOR DE DETECCIÓN DE ALERTAS Y REGISTRO EN FIRESTORE
export async function registrarAuditoriaSilenciosa({ client, tipoAccion, pasoPrevio, comentario }) {
    try {
        const now = new Date();
        const ts = now.getTime();
        const fechaHoy = getFechaHoyISO(now);
        const hora = getHoraStr(now);
        const hoyCero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const state = getSessionState(fechaHoy);

        const alertasDetectadas = [];
        const vin = client.vin || 'N/D';
        const nombre = client.cliente || 'Sin Nombre';
        const clientId = client.firebaseId || vin;

        const fechaEsperada = calcularFechaContactoEsperada(client, pasoPrevio);
        const fueDeLaMetaHoy = esMismoDia(fechaEsperada, hoyCero);

        // 1. ALERTA RÁFAGA: menos de 45 segundos entre un cliente y otro
        if (state.lastTs && (ts - state.lastTs) < 45000) {
            const segs = Math.max(1, Math.round((ts - state.lastTs) / 1000));
            alertasDetectadas.push({
                hora,
                ts,
                cliente: nombre,
                vin,
                codigo: 'RAFAGA',
                detalle: `Llenado rápido (${segs}s)`
            });
        }

        // 2. ALERTA DOBLE TOQUE: gestionó al mismo cliente más de 1 vez el mismo día
        if (state.touchedClients[clientId]) {
            alertasDetectadas.push({
                hora,
                ts,
                cliente: nombre,
                vin,
                codigo: 'DOBLE_TOQUE',
                detalle: `Tocado ${state.touchedClients[clientId] + 1} veces hoy`
            });
        }

        // 3. ALERTA CONTACTO ADELANTADO: avanzó un paso cuya fecha programada aún es futura
        if (tipoAccion === 'AVANZAR' && fechaEsperada && fechaEsperada > hoyCero) {
            const dd = String(fechaEsperada.getDate()).padStart(2, '0');
            const mm = String(fechaEsperada.getMonth() + 1).padStart(2, '0');
            alertasDetectadas.push({
                hora,
                ts,
                cliente: nombre,
                vin,
                codigo: 'ADELANTADO',
                detalle: `Le tocaba el ${dd}/${mm}/${fechaEsperada.getFullYear()}`
            });
        }

        // 4. ALERTA REPETITIVO: 5 comentarios idénticos seguidos en menos de 5 minutos
        if (tipoAccion === 'AVANZAR' && comentario) {
            state.recentComments.push({ text: comentario, ts });
            if (state.recentComments.length > 5) state.recentComments.shift();

            if (state.recentComments.length === 5) {
                const todosIguales = state.recentComments.every(c => c.text === comentario);
                const lapsoMs = ts - state.recentComments[0].ts;
                if (todosIguales && lapsoMs <= 5 * 60 * 1000) {
                    alertasDetectadas.push({
                        hora,
                        ts,
                        cliente: nombre,
                        vin,
                        codigo: 'REPETITIVO',
                        detalle: `5 iguales seguidos en <5 min`
                    });
                    state.recentComments = [];
                }
            }
        }

        // Actualizar memoria local de sesión
        state.lastTs = ts;
        state.touchedClients[clientId] = (state.touchedClients[clientId] || 0) + 1;
        saveSessionState(state);

        // Evento individual para bitácora unificada en main
        const evento = {
            hora,
            ts,
            cliente: nombre,
            vin,
            tab: (client.es_rezagado || client.contactado === 'DEMORADO') ? 'rezagados' : (client.tab_type || 'activos'),
            tipo: tipoAccion,
            paso: pasoPrevio + 1,
            comentario: comentario || '',
            en_meta_hoy: fueDeLaMetaHoy,
            alertas: alertasDetectadas.map(a => a.codigo),
            alertas_detalle: alertasDetectadas.map(a => a.detalle).join(' · ')
        };

        // Payload atómico (0 lecturas, 1 escritura en auditoria_citas/{YYYY-MM-DD})
        const payload = {
            fecha: fechaHoy,
            ultima_actividad: hora,
            ultima_actividad_ts: ts,
            total_gestiones: increment(1),
            seguimientos: increment(tipoAccion === 'AVANZAR' ? 1 : 0),
            citas_agendadas: increment(tipoAccion === 'EXITO_CITA' ? 1 : 0),
            perdidos: increment(tipoAccion === 'CONFIRMAR_PAUSA' ? 1 : 0),
            eventos: arrayUnion(evento)
        };

        if (fueDeLaMetaHoy && clientId) {
            payload.meta_ids = arrayUnion(clientId);
            payload.contactados_meta_ids = arrayUnion(clientId);
        }

        if (alertasDetectadas.length > 0) {
            payload.total_alertas = increment(alertasDetectadas.length);
            payload.alertas = arrayUnion(...alertasDetectadas);
        }

        await setDoc(doc(db, "auditoria_citas", fechaHoy), payload, { merge: true });
    } catch (err) {
        console.warn("Auditoría silenciosa omitida:", err);
    }
}
//#endregion