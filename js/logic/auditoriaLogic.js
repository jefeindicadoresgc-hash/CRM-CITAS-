// =====================================================================
// ARCHIVO: /js/logic/auditoriaLogic.js
// OBJETIVO: Auditor silencioso de productividad y alertas (0 lecturas)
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
    if (!client.proximo_servicio || client.proximo_servicio === "Sin Fecha") return null;
    const p = String(client.proximo_servicio).split('/');
    if (p.length !== 3) return null;

    const targetDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
    let diasRestar = [45, 30, 21, 15, 11, 3, 0];
    if (client.tab_type === 'inactivos') diasRestar = [15, 0];

    const daysToSub = (pasoEvaluado >= 0 && pasoEvaluado < diasRestar.length) ? diasRestar[pasoEvaluado] : 0;
    targetDate.setDate(targetDate.getDate() - daysToSub);
    targetDate.setHours(0, 0, 0, 0);
    return targetDate;
}
//#endregion

//#region SECCIÓN 2: MOTOR DE DETECCIÓN DE ALERTAS Y REGISTRO EN FIRESTORE
export async function registrarAuditoriaSilenciosa({ client, tipoAccion, pasoPrevio, comentario }) {
    try {
        const now = new Date();
        const ts = now.getTime();
        const fechaHoy = getFechaHoyISO(now);
        const hora = getHoraStr(now);
        const state = getSessionState(fechaHoy);

        const alertasDetectadas = [];
        const vin = client.vin || 'N/D';
        const nombre = client.cliente || 'Sin Nombre';

        // 1. ALERTA RÁFAGA: menos de 45 segundos entre un cliente y otro
        if (state.lastTs && (ts - state.lastTs) < 45000) {
            const segs = Math.max(1, Math.round((ts - state.lastTs) / 1000));
            alertasDetectadas.push({
                hora,
                ts,
                cliente: nombre,
                vin,
                codigo: 'RAFAGA',
                detalle: `Llenado rápido: ${segs}s desde la gestión anterior.`
            });
        }

        // 2. ALERTA DOBLE TOQUE: gestionó al mismo cliente más de 1 vez el mismo día
        const clientId = client.firebaseId || vin;
        if (state.touchedClients[clientId]) {
            alertasDetectadas.push({
                hora,
                ts,
                cliente: nombre,
                vin,
                codigo: 'DOBLE_TOQUE',
                detalle: `Mismo cliente gestionado ${state.touchedClients[clientId] + 1} veces hoy.`
            });
        }

        // 3. ALERTA CONTACTO ADELANTADO: avanzó un paso cuya fecha programada aún es futura
        if (tipoAccion === 'AVANZAR') {
            const fechaEsperada = calcularFechaContactoEsperada(client, pasoPrevio);
            const hoyCero = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            if (fechaEsperada && fechaEsperada > hoyCero) {
                const dd = String(fechaEsperada.getDate()).padStart(2, '0');
                const mm = String(fechaEsperada.getMonth() + 1).padStart(2, '0');
                alertasDetectadas.push({
                    hora,
                    ts,
                    cliente: nombre,
                    vin,
                    codigo: 'ADELANTADO',
                    detalle: `Contacto adelantado: le tocaba el ${dd}/${mm}/${fechaEsperada.getFullYear()}.`
                });
            }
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
                        detalle: `5 comentarios iguales seguidos ("${comentario}") en menos de 5 min.`
                    });
                    state.recentComments = []; // Reinicia ventana para no spamear
                }
            }
        }

        // Actualizar memoria local de sesión
        state.lastTs = ts;
        state.touchedClients[clientId] = (state.touchedClients[clientId] || 0) + 1;
        saveSessionState(state);

        // Evento individual para trazabilidad en tu otro tablero
        const evento = {
            hora,
            ts,
            cliente: nombre,
            vin,
            tab: client.tab_type || 'activos',
            tipo: tipoAccion, // AVANZAR | EXITO_CITA | CONFIRMAR_PAUSA
            paso: pasoPrevio + 1,
            comentario: comentario || '',
            alertas: alertasDetectadas.map(a => a.codigo)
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

        if (alertasDetectadas.length > 0) {
            payload.total_alertas = increment(alertasDetectadas.length);
            payload.alertas = arrayUnion(...alertasDetectadas);
        }

        await setDoc(doc(db, "auditoria_citas", fechaHoy), payload, { merge: true });
    } catch (err) {
        // Silencioso: nunca interrumpe ni alerta a la chica de citas
        console.warn("Auditoría silenciosa omitida:", err);
    }
}
//#endregion
