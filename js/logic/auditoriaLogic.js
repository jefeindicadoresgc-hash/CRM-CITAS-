// =====================================================================
// ARCHIVO: /js/logic/auditoriaLogic.js
// OBJETIVO: Auditor silencioso + Meta Diaria + Persistencia diaria en localStorage
// COLECCIÓN FIRESTORE: auditoria_citas / {YYYY-MM-DD}
// =====================================================================
import { doc, setDoc, increment, arrayUnion } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { db } from '../config/firebaseConfig.js?v=4.0';
import {
    esClienteRezagado,
    esClienteCerradoOCitado,
    getContactStepsCount,
    getContactDateForStep,
    esMismoDia,
    toISODate
} from '../utils/pipelineRules.js?v=4.0';

//#region SECCIÓN 1: UTILIDADES DE FECHA Y MEMORIA DIARIA PERSISTENTE
const STORAGE_KEY = 'crm_auditor_daily_v2';

function getHoraStr(now) {
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
}

function getDailyState(fechaHoy) {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.fecha === fechaHoy) return parsed;
        }
    } catch (_) {}
    return {
        fecha: fechaHoy,
        lastTs: null,
        touchedClients: {},
        recentComments: []
    };
}

function saveDailyState(state) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
}
//#endregion

//#region SECCIÓN 2: META DIARIA (0 LECTURAS · MÁXIMO 1 ESCRITURA POR SESIÓN)
export async function registrarMetaDiariaSilenciosa(allDatabase) {
    try {
        if (!Array.isArray(allDatabase) || allDatabase.length === 0) return;

        const now = new Date();
        const fechaHoy = toISODate(now);
        const flagKey = `crm_meta_enviada_${fechaHoy}`;

        if (sessionStorage.getItem(flagKey) === '1') return;

        const hoyCero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const metaIds = [];

        allDatabase.forEach((client) => {
            if (!client || client.tab_type === 'papelera') return;
            if (esClienteCerradoOCitado(client)) return;

            const maxContactos = getContactStepsCount(client);
            if ((client.paso_actual || 0) >= maxContactos) return;

            const fechaEsperada = getContactDateForStep(client, client.paso_actual || 0);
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
        const fechaHoy = toISODate(now);
        const hora = getHoraStr(now);
        const hoyCero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const state = getDailyState(fechaHoy);

        const alertasDetectadas = [];
        const vin = client.vin || 'N/D';
        const nombre = client.cliente || 'Sin Nombre';
        const clientId = client.firebaseId || vin;

        const fechaEsperada = getContactDateForStep(client, pasoPrevio);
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

        state.lastTs = ts;
        state.touchedClients[clientId] = (state.touchedClients[clientId] || 0) + 1;
        saveDailyState(state);

        const evento = {
            hora,
            ts,
            cliente: nombre,
            vin,
            tab: esClienteRezagado(client) ? 'rezagados' : (client.tab_type || 'activos'),
            tipo: tipoAccion,
            paso: pasoPrevio + 1,
            comentario: comentario || '',
            en_meta_hoy: fueDeLaMetaHoy,
            alertas: alertasDetectadas.map(a => a.codigo),
            alertas_detalle: alertasDetectadas.map(a => a.detalle).join(' · ')
        };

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
