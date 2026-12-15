// =====================================================================
// ARCHIVO: /js/ui/pipelineManager.js
// OBJETIVO: Gestión Visual del Embudo (Normal 6 / Rezagados 3 / Inactivos 8)
// =====================================================================
import { setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { db, doc, updateDoc } from '../config/firebaseConfig.js';
import { registrarAuditoriaSilenciosa } from '../logic/auditoriaLogic.js?v=2.9';
import { adminMode } from '../auth/accessController.js?v=2.9';
import { generarSpeechPrimerServicio, limpiarTelefonoWhatsApp } from '../logic/speechPrimerServicio.js?v=3.2';
import {
    MODELOS_CATALOGO,
    KM_OPCIONES,
    detectarModeloCatalogo,
    detectarSiguienteServicioKm,
    obtenerPreciosServicio
} from '../logic/preciosServicio.js?v=3.2';

export const TIMELINE_STEPS = [
    { name: "Inv. (45D)", action: "Invitación Inicial (45 días antes)" },
    { name: "Seg 1 (30D)", action: "1er Seguimiento (30 días antes)" },
    { name: "Seg 2 (21D)", action: "2do Seguimiento (21 días antes)" },
    { name: "Seg 3 (15D)", action: "3er Seguimiento (15 días antes)" },
    { name: "Seg 4 (11D)", action: "4to Seguimiento (11 días antes)" },
    { name: "Aviso (3D)", action: "Aviso Urgente (3 días antes)" },
    { name: "Día Cero", action: "Día del Servicio" }
];

export const TIMELINE_STEPS_REZAGADOS = [
    { name: "Seg 1 (+7D)", action: "1er Contacto Rezagado (+7 días)" },
    { name: "Seg 2 (+15D)", action: "2do Contacto Rezagado (+15 días)" },
    { name: "Último (+25D)", action: "3er Contacto Rezagado (+25 días)" },
    { name: "Cierre", action: "Estado Final" }
];

export const TIMELINE_STEPS_INACTIVOS = [
    { name: "C1 (+15D)", action: "1er Contacto Inactivo (+15 días)" },
    { name: "C2 (+30D)", action: "2do Contacto Inactivo (+30 días)" },
    { name: "C3 (+45D)", action: "3er Contacto Inactivo (+45 días)" },
    { name: "C4 (+60D)", action: "4to Contacto Inactivo (+60 días)" },
    { name: "C5 (+75D)", action: "5to Contacto Inactivo (+75 días)" },
    { name: "C6 (+90D)", action: "6to Contacto Inactivo (+90 días)" },
    { name: "C7 (+105D)", action: "7mo Contacto Inactivo (+105 días)" },
    { name: "C8 (+120D)", action: "8vo Contacto Inactivo (+120 días)" },
    { name: "Cierre", action: "Estado Final" }
];

function getStepsForClient(client) {
    if (!client) return TIMELINE_STEPS;
    if (client.tab_type === 'inactivos') return TIMELINE_STEPS_INACTIVOS;
    if (client.es_rezagado || client.contactado === 'DEMORADO') return TIMELINE_STEPS_REZAGADOS;
    return TIMELINE_STEPS;
}

function getFechaContactoPaso(client, step) {
    if (!client) return null;

    // 1. Base Inactivos: 8 contactos cada 15 días a partir de su ingreso a Inactivos
    if (client.tab_type === 'inactivos') {
        const diasSumar = [15, 30, 45, 60, 75, 90, 105, 120];
        if (step < 0 || step >= diasSumar.length) return null;

        let baseDate = null;
        if (client.fecha_ingreso_inactivo && String(client.fecha_ingreso_inactivo).includes('-')) {
            const [y, m, d] = String(client.fecha_ingreso_inactivo).split('-').map(Number);
            baseDate = new Date(y, m - 1, d);
        } else if (client.proximo_servicio && String(client.proximo_servicio).includes('/')) {
            const p = String(client.proximo_servicio).split('/');
            if (p.length === 3) baseDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
        }
        if (!baseDate || isNaN(baseDate.getTime())) return null;

        baseDate.setDate(baseDate.getDate() + diasSumar[step]);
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
        if (step < 0 || step >= diasSumar.length) return null;
        targetDate.setDate(targetDate.getDate() + diasSumar[step]);
    } else {
        const diasRestar = [45, 30, 21, 15, 11, 3, 0];
        const daysToSub = (step >= 0 && step < diasRestar.length) ? diasRestar[step] : 0;
        targetDate.setDate(targetDate.getDate() - daysToSub);
    }

    if (targetDate.getDay() === 0) targetDate.setDate(targetDate.getDate() + 1);
    targetDate.setHours(0, 0, 0, 0);
    return targetDate;
}

function estaPasoBloqueado(client, step) {
    if (adminMode) return { bloqueado: false, fechaTxt: '' };
    const fechaPaso = getFechaContactoPaso(client, step);
    if (!fechaPaso) return { bloqueado: false, fechaTxt: '' };

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    if (fechaPaso > hoy) {
        const dd = String(fechaPaso.getDate()).padStart(2, '0');
        const mm = String(fechaPaso.getMonth() + 1).padStart(2, '0');
        return { bloqueado: true, fechaTxt: `${dd}/${mm}/${fechaPaso.getFullYear()}` };
    }
    return { bloqueado: false, fechaTxt: '' };
}

let editingIndex = null;
let activeDatabase = [];
let syncCallback = null;
let renderCallback = null;
let viewingStep = 0;
let proactivoIndex = null;
let selectedModeloKey = '';
let selectedKm = 10;
let selectedPaqueteKey = 'oro';

//#region SECCIÓN 1: INICIALIZADOR PROTEGIDO
export function initPipelineManager(dbRef, syncFn, renderFn) {
    activeDatabase = dbRef;
    syncCallback = syncFn;
    renderCallback = renderFn;

    const btnClose = document.getElementById('btn-close-x');
    if (btnClose) {
        btnClose.addEventListener('click', () => {
            document.getElementById('client-modal').classList.add('hidden');
            renderCallback();
        });
    }

    const btnProactivoYes = document.getElementById('btn-proactivo-yes');
    if (btnProactivoYes) {
        btnProactivoYes.addEventListener('click', async () => {
            const client = activeDatabase[proactivoIndex];
            const updateObj = { contactado: 'PROACTIVO_CONFIRMADO', agendo: 'SI', paso_actual: 6 };
            await updateDoc(doc(db, "clientes", client.firebaseId), updateObj);
            Object.assign(client, updateObj);
            document.getElementById('proactivo-modal').classList.add('hidden');
            renderCallback();
        });
    }

    const btnProactivoNo = document.getElementById('btn-proactivo-no');
    if (btnProactivoNo) {
        btnProactivoNo.addEventListener('click', async () => {
            const client = activeDatabase[proactivoIndex];
            const updateObj = {
                contactado: 'PENDIENTE',
                paso_actual: 0,
                servicio_proactivo: null,
                orden_proactivo: null,
                fecha_proactivo: null,
                asesor_proactivo: null
            };
            await updateDoc(doc(db, "clientes", client.firebaseId), updateObj);
            Object.assign(client, updateObj);
            document.getElementById('proactivo-modal').classList.add('hidden');
            renderCallback();
        });
    }

    const btnProactivoCancel = document.getElementById('btn-proactivo-cancel');
    if (btnProactivoCancel) {
        btnProactivoCancel.addEventListener('click', () => {
            document.getElementById('proactivo-modal').classList.add('hidden');
        });
    }

    // Controles del Speech WhatsApp (Primer Servicio)
    const btnCopySpeech = document.getElementById('btn-copy-speech');
    if (btnCopySpeech) {
        btnCopySpeech.addEventListener('click', async () => {
            const ta = document.getElementById('speech-textarea');
            if (!ta || !ta.value.trim()) return;
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(ta.value);
                } else {
                    ta.select();
                    document.execCommand('copy');
                }
                const origText = btnCopySpeech.textContent;
                btnCopySpeech.textContent = '✅ ¡Copiado!';
                setTimeout(() => { btnCopySpeech.textContent = origText; }, 1800);
            } catch (err) {
                console.warn('Error al copiar speech:', err);
                ta.select();
                document.execCommand('copy');
            }
        });
    }

    const btnSendWhatsapp = document.getElementById('btn-send-whatsapp');
    if (btnSendWhatsapp) {
        btnSendWhatsapp.addEventListener('click', () => {
            const client = activeDatabase[editingIndex];
            const ta = document.getElementById('speech-textarea');
            if (!client || !ta || !ta.value.trim()) return;
            const waPhone = limpiarTelefonoWhatsApp(client.telefono);
            if (!waPhone) {
                return alert('Este cliente no tiene un teléfono válido de 10 dígitos. Usa "Copiar Speech" para enviarlo manualmente.');
            }
            const url = `https://wa.me/${waPhone}?text=${encodeURIComponent(ta.value)}`;
            window.open(url, '_blank', 'noopener,noreferrer');
        });
    }

    const btnSpeechReset = document.getElementById('btn-speech-reset');
    if (btnSpeechReset) {
        btnSpeechReset.addEventListener('click', () => {
            const client = activeDatabase[editingIndex];
            if (!client) return;
            const speech = generarSpeechPrimerServicio(client, viewingStep, getCurrentCotizacion());
            const ta = document.getElementById('speech-textarea');
            if (ta) ta.value = speech.texto;
        });
    }

    // Inicializar selectores del Cotizador de Paquetes (1 sola vez)
    const modelSel = document.getElementById('price-model-select');
    if (modelSel && modelSel.options.length === 0) {
        modelSel.innerHTML = `<option value="">-- Seleccionar modelo --</option>` +
            MODELOS_CATALOGO.map(m => `<option value="${m}">${m}</option>`).join('');
        modelSel.addEventListener('change', () => {
            selectedModeloKey = modelSel.value;
            renderPricePackagesGrid(true);
        });
    }

    const kmSel = document.getElementById('price-km-select');
    if (kmSel && kmSel.options.length === 0) {
        kmSel.innerHTML = KM_OPCIONES.map(k => `<option value="${k}">${k},000 km</option>`).join('');
        kmSel.addEventListener('change', () => {
            selectedKm = parseInt(kmSel.value, 10) || 10;
            renderPricePackagesGrid(true);
        });
    }
}

function getCurrentCotizacion() {
    if (!selectedModeloKey) return null;
    const paquetes = obtenerPreciosServicio(selectedModeloKey, selectedKm);
    if (!paquetes) return null;
    const elegido = paquetes.find(p => p.key === selectedPaqueteKey) || paquetes[0];
    if (!elegido || !elegido.precio) return null;
    return {
        modelo: selectedModeloKey,
        km: selectedKm,
        kmTexto: `${selectedKm.toLocaleString('es-MX')},000 km`,
        paqueteKey: elegido.key,
        paqueteNombre: elegido.nombre,
        precio: elegido.precio,
        precioTexto: elegido.precioTexto
    };
}

function initPriceEstimatorForClient(client) {
    selectedModeloKey = detectarModeloCatalogo(client?.auto, client?.modelo_anio) || '';
    const kmInfo = detectarSiguienteServicioKm(client);
    selectedKm = kmInfo.km;
    selectedPaqueteKey = 'oro'; // Preferente: Paquete Oro

    const modelSel = document.getElementById('price-model-select');
    const kmSel = document.getElementById('price-km-select');
    const hintEl = document.getElementById('price-km-hint');

    if (modelSel) modelSel.value = selectedModeloKey;
    if (kmSel) kmSel.value = String(selectedKm);
    if (hintEl) {
        hintEl.textContent = selectedModeloKey
            ? kmInfo.origen
            : `${kmInfo.origen} · Selecciona el modelo Hyundai`;
    }

    renderPricePackagesGrid(false);
}

function renderPricePackagesGrid(refreshSpeech = false) {
    const grid = document.getElementById('price-packages-grid');
    if (!grid) return;

    const paquetes = selectedModeloKey ? obtenerPreciosServicio(selectedModeloKey, selectedKm) : null;
    if (!paquetes) {
        grid.innerHTML = `<div class="price-pkg-empty">Selecciona un modelo Hyundai arriba para calcular los 4 paquetes de ${selectedKm},000 km.</div>`;
    } else {
        grid.innerHTML = paquetes.map(pkg => {
            const isSel = pkg.key === selectedPaqueteKey;
            const goldClass = pkg.recomendado ? 'is-gold' : '';
            const selClass = isSel ? 'is-selected' : '';
            const star = pkg.recomendado ? '<span class="price-pkg-star" title="Paquete recomendado">★ Oro</span>' : '';
            return `
                <button type="button" class="price-pkg-card ${goldClass} ${selClass}" data-pkg-key="${pkg.key}">
                    <span class="price-pkg-name"><span>${pkg.corto}</span>${star}</span>
                    <span class="price-pkg-amount">${pkg.precioTexto}</span>
                </button>
            `;
        }).join('');

        grid.querySelectorAll('.price-pkg-card').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedPaqueteKey = btn.getAttribute('data-pkg-key') || 'oro';
                renderPricePackagesGrid(true);
            });
        });
    }

    if (refreshSpeech && editingIndex !== null && activeDatabase[editingIndex]) {
        renderSpeechWhatsAppBox(activeDatabase[editingIndex], 'DEFAULT');
    }
}

function renderSpeechWhatsAppBox(client, stateOverride = 'DEFAULT') {
    const box = document.getElementById('speech-whatsapp-box');
    if (!box) return;

    const esRezagado = Boolean(client && (client.es_rezagado || client.contactado === 'DEMORADO'));
    const esCerrado = Boolean(
        !client ||
        client.agendo === 'SI' ||
        client.contactado === 'CITA_EFECTIVA' ||
        client.contactado === 'PROACTIVO_CONFIRMADO' ||
        client.contactado === 'PERDIDO'
    );

    const debeMostrar = client && client.tab_type === 'primer' && !esRezagado && !esCerrado && stateOverride === 'DEFAULT';
    if (!debeMostrar) {
        box.classList.add('hidden');
        return;
    }

    const speech = generarSpeechPrimerServicio(client, viewingStep, getCurrentCotizacion());
    const labelEl = document.getElementById('speech-step-label');
    const taEl = document.getElementById('speech-textarea');
    const btnWa = document.getElementById('btn-send-whatsapp');

    if (labelEl) labelEl.textContent = speech.titulo;
    if (taEl) taEl.value = speech.texto;

    if (btnWa) {
        const waPhone = limpiarTelefonoWhatsApp(client.telefono);
        btnWa.disabled = !waPhone;
        btnWa.title = waPhone
            ? `Abrir WhatsApp para ${client.telefono}`
            : 'Sin teléfono válido de 10 dígitos — usa Copiar Speech';
    }

    box.classList.remove('hidden');
}
//#endregion

//#region SECCIÓN 2: LÓGICA DE INTERFAZ Y MÁQUINA DE ESTADOS
window.jumpToStep = function (stepIndex) {
    const client = activeDatabase[editingIndex];
    const finalIdx = getStepsForClient(client).length - 1;
    const actualStep = Math.min(client.paso_actual || 0, finalIdx);

    // Candado: si no es Admin, no puede brincar a pasos futuros en la barra
    if (!adminMode && stepIndex > actualStep) {
        return;
    }
    viewingStep = stepIndex;
    renderTimelineUI(client);
};

window.openModal = function (index) {
    editingIndex = index;
    const d = activeDatabase[index];
    const finalIdx = getStepsForClient(d).length - 1;

    viewingStep = Math.min(d.paso_actual || 0, finalIdx);
    if (d.agendo === 'SI' || d.contactado === 'CITA_EFECTIVA' || d.contactado === 'PROACTIVO_CONFIRMADO' || d.contactado === 'PERDIDO') {
        viewingStep = finalIdx;
    }

    document.getElementById('modal-client-name').textContent = d.cliente;
    document.getElementById('modal-auto').textContent = d.auto || 'N/D';
    document.getElementById('modal-anio').textContent = d.modelo_anio || 'N/D';
    document.getElementById('modal-vin').textContent = d.vin || 'N/D';
    document.getElementById('modal-tel').textContent = d.telefono || 'N/D';
    document.getElementById('modal-ult-servicio').textContent = d.ultimo_servicio || 'Por verificar';

    // Corrección de importe: elimina comas y signos de pesos antes de convertir a número
    let importeFormat = 'No registrado';
    if (d.importe !== undefined && d.importe !== null && String(d.importe).trim() !== '') {
        const cleanNum = parseFloat(String(d.importe).replace(/[^0-9.-]/g, ''));
        if (!isNaN(cleanNum)) {
            importeFormat = '$' + cleanNum.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
    }
    document.getElementById('modal-importe').textContent = importeFormat;

    document.getElementById('timeline-reason').value = "";
    document.getElementById('pause-reason').value = "";
    document.getElementById('cita-date').value = "";
    document.getElementById('pause-reason-container').classList.add('hidden');
    document.getElementById('cita-date-container').classList.add('hidden');

    initPriceEstimatorForClient(d);
    renderTimelineUI(d);
    renderModalHistory(d);
    document.getElementById('client-modal').classList.remove('hidden');
};

window.cambiarEstadoTimeline = function (nuevoEstado) {
    renderTimelineUI(activeDatabase[editingIndex], nuevoEstado);
};

window.renderTimelineUI = function (client, stateOverride = 'DEFAULT') {
    const steps = getStepsForClient(client);
    const finalIdx = steps.length - 1;
    let actualStep = Math.min(client.paso_actual || 0, finalIdx);

    let isFinished = (client.contactado === 'CITA_EFECTIVA' || client.contactado === 'PROACTIVO_CONFIRMADO' || client.contactado === 'PERDIDO');
    if (client.agendo === 'SI' || isFinished) actualStep = finalIdx;

    const stepsContainer = document.getElementById('timeline-steps-container');
    let circlesHtml = '';

    steps.forEach((step, i) => {
        let circleClass = 'step-circle';
        if (i < actualStep) circleClass += ' completed';
        if (i === viewingStep) circleClass += ' active';

        if (i === finalIdx && actualStep === finalIdx) {
            if (client.contactado === 'CITA_EFECTIVA' || client.contactado === 'PROACTIVO_CONFIRMADO') circleClass += ' success-end';
            else if (client.contactado === 'PERDIDO') circleClass += ' danger-end';
            else if (client.agendo === 'SI') circleClass += ' active';
        }

        const canClick = adminMode || i <= actualStep;
        const cursorStyle = canClick ? 'cursor:pointer;' : 'cursor:not-allowed; opacity:0.65;';

        const fPaso = getFechaContactoPaso(client, i);
        const fechaCorta = fPaso
            ? `${String(fPaso.getDate()).padStart(2, '0')}/${String(fPaso.getMonth() + 1).padStart(2, '0')}`
            : '';

        circlesHtml += `<div class="${circleClass}" style="${cursorStyle}" onclick="jumpToStep(${i})">
            ${i < actualStep ? '✓' : i + 1}
            <div class="step-label">
                ${step.name}
                ${fechaCorta ? `<br><span style="font-size:9px; font-weight:700; color:var(--am-ink); opacity:0.85;">${fechaCorta}</span>` : ''}
            </div>
        </div>`;
    });
    stepsContainer.innerHTML = circlesHtml;
    document.getElementById('timeline-fill').style.width = `${(actualStep / finalIdx) * 100}%`;

    const title = document.getElementById('action-title');
    const desc = document.getElementById('action-desc');
    const buttons = document.getElementById('action-buttons');

    renderSpeechWhatsAppBox(client, stateOverride);

    if (viewingStep < finalIdx) {
        title.textContent = `Gestión: ${steps[viewingStep].name}`;
        const candado = estaPasoBloqueado(client, viewingStep);

        if (stateOverride === 'DEFAULT') {
            document.getElementById('pause-reason-container').classList.add('hidden');
            document.getElementById('cita-date-container').classList.add('hidden');

            if (candado.bloqueado) {
                desc.innerHTML = `<span style="color:#722227; font-weight:700;">🔒 Próximo contacto disponible el ${candado.fechaTxt}</span><br>Solo puedes agendar cita o marcar como perdido antes de esa fecha.`;
                document.getElementById('timeline-reason').classList.add('hidden');
                buttons.innerHTML = `
                    <button class="btn-corp-primary" onclick="cambiarEstadoTimeline('AGENDANDO')">Agendar Cita</button>
                    <button class="btn-corp-outline" disabled style="opacity:0.45; cursor:not-allowed;" title="Disponible el ${candado.fechaTxt}">🔒 Guardar y Avanzar</button>
                    <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Marcar como Perdido</button>
                `;
            } else {
                desc.textContent = "Registra la interacción con el cliente:";
                document.getElementById('timeline-reason').classList.remove('hidden');
                buttons.innerHTML = `
                    <button class="btn-corp-primary" onclick="cambiarEstadoTimeline('AGENDANDO')">Agendar Cita</button>
                    <button class="btn-corp-outline" onclick="procesarTimeline('AVANZAR')">Guardar y Avanzar</button>
                    <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Marcar como Perdido</button>
                `;
            }
        } else if (stateOverride === 'AGENDANDO') {
            desc.textContent = "Selecciona la fecha programada de la cita:";
            document.getElementById('timeline-reason').classList.add('hidden');
            document.getElementById('cita-date-container').classList.remove('hidden');
            buttons.innerHTML = `
                <button class="btn-corp-primary" onclick="procesarTimeline('EXITO_CITA')">Confirmar Cita</button>
                <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
            `;
        } else if (stateOverride === 'PAUSANDO') {
            desc.textContent = "Indica el motivo por el cual el cliente se marca como perdido:";
            document.getElementById('timeline-reason').classList.add('hidden');
            document.getElementById('pause-reason-container').classList.remove('hidden');
            buttons.innerHTML = `
                <button class="btn-corp-danger" onclick="procesarTimeline('CONFIRMAR_PAUSA')">Confirmar Pérdida</button>
                <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
            `;
        }
    } else {
        title.textContent = "Estado Final";
        document.getElementById('timeline-reason').classList.add('hidden');
        document.getElementById('pause-reason-container').classList.add('hidden');
        document.getElementById('cita-date-container').classList.add('hidden');

        if (client.agendo === 'SI' && client.contactado !== 'CITA_EFECTIVA') {
            desc.textContent = "Cita programada. La asistencia se validará en automático al cargar el Excel del Taller.";
            buttons.innerHTML = `
                <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Cancelar Cita (Perdido)</button>
                <button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>
            `;
        } else if (client.contactado === 'PERDIDO') {
            desc.textContent = `Perdido por: ${client.motivo_pausa}`;
            buttons.innerHTML = `<button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>`;
        } else if (client.contactado === 'CITA_EFECTIVA' || client.contactado === 'PROACTIVO_CONFIRMADO') {
            desc.textContent = "Ciclo de contactos completado.";
            buttons.innerHTML = `<button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>`;
        } else if (stateOverride === 'AGENDANDO') {
            desc.textContent = "Selecciona la fecha programada de la cita:";
            document.getElementById('cita-date-container').classList.remove('hidden');
            buttons.innerHTML = `
                <button class="btn-corp-primary" onclick="procesarTimeline('EXITO_CITA')">Confirmar Cita</button>
                <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
            `;
        } else if (stateOverride === 'PAUSANDO') {
            desc.textContent = "Indica el motivo por el cual el cliente se marca como perdido:";
            document.getElementById('pause-reason-container').classList.remove('hidden');
            buttons.innerHTML = `
                <button class="btn-corp-danger" onclick="procesarTimeline('CONFIRMAR_PAUSA')">Confirmar Pérdida</button>
                <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
            `;
        } else {
            title.textContent = `Gestión: ${steps[finalIdx].name}`;
            desc.textContent = "Último contacto del ciclo (Día Cero). Puedes enviar recordatorio, agendar cita o marcar perdido:";
            buttons.innerHTML = `
                <button class="btn-corp-primary" onclick="cambiarEstadoTimeline('AGENDANDO')">Agendar Cita</button>
                <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Marcar como Perdido</button>
                <button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>
            `;
        }
    }
};
//#endregion

//#region SECCIÓN 3: PROCESAMIENTO Y GUARDADO A FIREBASE (CERO RE-DESCARGAS)
window.procesarTimeline = async function (tipoAccion) {
    const client = activeDatabase[editingIndex];
    const selectedReason = document.getElementById('timeline-reason').value;
    const pasoPrevio = viewingStep;
    const finalIdx = getStepsForClient(client).length - 1;
    const esRezagado = Boolean(client.es_rezagado || client.contactado === 'DEMORADO');
    const esInactivo = client.tab_type === 'inactivos';

    const now = new Date();
    const fechaHoyISO = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const fechaLog = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let updateObj = {};
    let logMsg = "";
    let comentarioAuditoria = selectedReason;
    let brincoAInactivo = false;
    let brincoAPerdidoDefinitivo = false;

    if (tipoAccion === 'EXITO_CITA') {
        const citaStr = document.getElementById('cita-date').value;
        if (!citaStr) return alert("Por favor selecciona la fecha de la cita.");

        updateObj.agendo = 'SI';
        updateObj.contactado = 'PENDIENTE';
        updateObj.paso_actual = finalIdx;
        updateObj.fecha_cita = citaStr;
        logMsg = `${fechaLog} | CITA AGENDADA (${citaStr.replace('T', ' ')}). Acción desde paso ${viewingStep + 1}.`;
        comentarioAuditoria = `Cita: ${citaStr}`;
    }
    else if (tipoAccion === 'CONFIRMAR_PAUSA') {
        const motivo = document.getElementById('pause-reason').value;
        if (!motivo) return alert("Selecciona un motivo.");

        updateObj.contactado = 'PERDIDO';
        updateObj.agendo = 'NO';
        updateObj.paso_actual = finalIdx;
        updateObj.motivo_pausa = motivo;
        logMsg = `${fechaLog} | CLIENTE PERDIDO: ${motivo}.`;
        comentarioAuditoria = motivo;
    }
    else if (tipoAccion === 'AVANZAR') {
        const candado = estaPasoBloqueado(client, viewingStep);
        if (candado.bloqueado) {
            return alert(`🔒 Este contacto corresponde al ${candado.fechaTxt}. No se puede adelantar.`);
        }
        if (!selectedReason) return alert("Selecciona un motivo del listado superior.");
        let nextStep = viewingStep + 1;

        if (client.agendo === 'SI' || client.contactado === 'PERDIDO' || client.paso_actual >= finalIdx) {
            updateObj.agendo = 'NO';
            updateObj.contactado = esRezagado ? 'DEMORADO' : 'PENDIENTE';
            updateObj.motivo_pausa = '';
        }

        // SALTO AUTOMÁTICO 1: Rezagado cumple sus 3 pasos -> Pasa a Base Inactivos (8 contactos)
        if (esRezagado && nextStep >= 3) {
            brincoAInactivo = true;
            updateObj.origen_inactivo = client.tab_type || 'activos';
            updateObj.tab_type = 'inactivos';
            updateObj.es_rezagado = false;
            updateObj.contactado = 'PENDIENTE';
            updateObj.agendo = 'NO';
            updateObj.fecha_cita = null;
            updateObj.paso_actual = 0;
            updateObj.fecha_ingreso_inactivo = fechaHoyISO;
            logMsg = `${fechaLog} | Paso 3 (Rezagado): ${selectedReason} → PASE AUTOMÁTICO A INACTIVOS (8 contactos).`;
        }
        // SALTO AUTOMÁTICO 2: Inactivo cumple sus 8 pasos -> Pasa a Perdidos Definitivos y se borra de clientes
        else if (esInactivo && nextStep >= 8) {
            brincoAPerdidoDefinitivo = true;
            logMsg = `${fechaLog} | Paso 8 (Inactivo): ${selectedReason} → PERDIDO DEFINITIVO (Ciclo 4 meses agotado).`;
        }
        else {
            updateObj.paso_actual = nextStep;
            logMsg = `${fechaLog} | Paso ${viewingStep + 1}: ${selectedReason}`;
        }
        document.getElementById('timeline-reason').value = "";
    }

    const nuevasLlamadas = [...(client.llamadas || []), logMsg];
    updateObj.llamadas = nuevasLlamadas;

    document.getElementById('action-desc').textContent = "Guardando en la nube...";
    document.getElementById('action-buttons').innerHTML = "";

    if (brincoAPerdidoDefinitivo) {
        const recordDefinitivo = {
            ...client,
            contactado: 'PERDIDO_DEFINITIVO',
            agendo: 'NO',
            paso_actual: 8,
            llamadas: nuevasLlamadas,
            fecha_perdido_definitivo: fechaHoyISO,
            mes_perdido_definitivo: fechaHoyISO.slice(0, 7)
        };
        await setDoc(doc(db, "perdidos_definitivos", client.firebaseId), recordDefinitivo);
        await deleteDoc(doc(db, "clientes", client.firebaseId));

        registrarAuditoriaSilenciosa({
            client,
            tipoAccion: 'AVANZAR',
            pasoPrevio,
            comentario: `${comentarioAuditoria} [PERDIDO DEFINITIVO]`
        });

        activeDatabase.splice(editingIndex, 1);
        document.getElementById('client-modal').classList.add('hidden');
        renderCallback();
        alert(`📦 ${client.cliente} completó sus 8 contactos en Inactivos.\n\nFue movido al historial de Perdidos Definitivos (visible en KPIs Admin) y retirado de la base activa.`);
        return;
    }

    await updateDoc(doc(db, "clientes", client.firebaseId), updateObj);

    registrarAuditoriaSilenciosa({
        client,
        tipoAccion,
        pasoPrevio,
        comentario: comentarioAuditoria
    });

    Object.assign(client, updateObj);
    const newFinalIdx = getStepsForClient(client).length - 1;
    viewingStep = Math.min(client.paso_actual || 0, newFinalIdx);
    renderTimelineUI(client);
    renderModalHistory(client);
    renderCallback();

    if (brincoAInactivo) {
        alert(`🔄 ${client.cliente} completó sus 3 contactos en Rezagados.\n\nSe transfirió automáticamente a BASE INACTIVOS con ciclo de 8 contactos (cada 15 días).`);
    }
};
//#endregion

//#region SECCIÓN 4: FUNCIONES GLOBALES DE MODALES EXTRAS
function renderModalHistory(client) {
    document.getElementById('modal-history').innerHTML = (client.llamadas || []).length === 0
        ? "<em>Sin historial previo.</em>"
        : (client.llamadas || []).slice().reverse().map((f) => `<div style="margin-bottom:8px; border-bottom: 1px solid rgba(84,74,63,0.12); padding-bottom: 5px; color:#6e655c;">${f}</div>`).join('');
}

window.abrirModalProactivo = function (index) {
    proactivoIndex = index;
    document.getElementById('proactivo-name').textContent = activeDatabase[index].cliente;
    document.getElementById('proactivo-vin-text').textContent = activeDatabase[index].vin || 'N/D';
    document.getElementById('proactivo-modal').classList.remove('hidden');
};
//#endregion