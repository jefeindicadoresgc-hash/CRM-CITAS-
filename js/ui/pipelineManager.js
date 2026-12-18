// =====================================================================
// ARCHIVO: /js/ui/pipelineManager.js
// OBJETIVO: Gestión Visual del Embudo (Normal 7+Cierre / Rezagados 3+Cierre / Inactivos 8+Cierre)
// =====================================================================
import { arrayUnion, writeBatch } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { db, doc, updateDoc } from '../config/firebaseConfig.js?v=4.0';
import { registrarAuditoriaSilenciosa } from '../logic/auditoriaLogic.js?v=4.0';
import { adminMode } from '../auth/accessController.js?v=4.0';
import { generarSpeechPrimerServicio, limpiarTelefonoWhatsApp } from '../logic/speechPrimerServicio.js?v=4.0';
import {
    MODELOS_CATALOGO,
    KM_OPCIONES,
    detectarModeloCatalogo,
    detectarSiguienteServicioKm,
    obtenerPreciosServicio
} from '../logic/preciosServicio.js?v=4.0';
import {
    TIMELINE_STEPS,
    TIMELINE_STEPS_REZAGADOS,
    TIMELINE_STEPS_INACTIVOS,
    esClienteRezagado,
    getStepsForClient,
    getFinalStepIndex,
    getContactDateForStep,
    toISODate,
    formatLogTimestamp,
    escapeHtml,
    showToast
} from '../utils/pipelineRules.js?v=4.0';

export { TIMELINE_STEPS, TIMELINE_STEPS_REZAGADOS, TIMELINE_STEPS_INACTIVOS };

function estaPasoBloqueado(client, step) {
    if (adminMode) return { bloqueado: false, fechaTxt: '' };
    const fechaPaso = getContactDateForStep(client, step);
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

let editingClientId = null;
let proactivoClientId = null;
let activeDatabase = [];
let syncCallback = null;
let renderCallback = null;
let viewingStep = 0;
let selectedModeloKey = '';
let selectedKm = 10;
let selectedPaqueteKey = 'oro';
let isSavingTimeline = false;

function resolveClient(clientRef) {
    if (clientRef === null || clientRef === undefined) return null;
    if (typeof clientRef === 'string') {
        return activeDatabase.find(c => c && c.firebaseId === clientRef) || null;
    }
    if (typeof clientRef === 'number') {
        return activeDatabase[clientRef] || null;
    }
    return null;
}

function getEditingClient() {
    return resolveClient(editingClientId);
}

function getProactivoClient() {
    return resolveClient(proactivoClientId);
}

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

    const btnModalMsgArea = document.getElementById('btn-modal-msg-area');
    if (btnModalMsgArea) {
        btnModalMsgArea.addEventListener('click', () => {
            const client = getEditingClient();
            if (typeof window.abrirMensajeClienteCrm === 'function') {
                window.abrirMensajeClienteCrm(client);
            } else {
                showToast('Mensajería cargando, intenta en un segundo.', 'info');
            }
        });
    }

    // Copiar teléfono desde el modal
    const btnCopyTel = document.getElementById('btn-copy-tel');
    if (btnCopyTel) {
        btnCopyTel.addEventListener('click', async () => {
            const client = getEditingClient();
            const tel = String(client?.telefono || '').trim();
            if (!tel || tel === 'Pendiente' || tel === 'N/D') {
                return showToast('Este cliente no tiene teléfono registrado.', 'warn');
            }
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(tel);
                }
                showToast(`Teléfono copiado: ${tel}`, 'success', 2200);
            } catch (_) {
                showToast('No se pudo copiar al portapapeles.', 'warn');
            }
        });
    }

    // Editar teléfono directo en el modal (guarda en Firebase y refresca WhatsApp)
    const btnEditTel = document.getElementById('btn-edit-tel');
    if (btnEditTel) {
        btnEditTel.addEventListener('click', async () => {
            const client = getEditingClient();
            if (!client || !client.firebaseId) return;
            const actual = (client.telefono && client.telefono !== 'Pendiente' && client.telefono !== 'N/D') ? client.telefono : '';
            const nuevoTel = prompt(`Actualizar teléfono de ${client.cliente}:`, actual);
            if (nuevoTel === null) return;

            const limpio = nuevoTel.trim() || 'Pendiente';
            if (limpio === client.telefono) return;

            try {
                await updateDoc(doc(db, "clientes", client.firebaseId), { telefono: limpio });
                client.telefono = limpio;
                document.getElementById('modal-tel').textContent = limpio;
                renderSpeechWhatsAppBox(client, 'DEFAULT');
                renderCallback();
                showToast('Teléfono actualizado correctamente.', 'success');
            } catch (err) {
                console.error('Error al actualizar teléfono:', err);
                showToast('No se pudo guardar el teléfono en la nube.', 'error');
            }
        });
    }

    const btnProactivoYes = document.getElementById('btn-proactivo-yes');
    if (btnProactivoYes) {
        btnProactivoYes.addEventListener('click', async () => {
            const client = getProactivoClient();
            if (!client || !client.firebaseId) return;
            btnProactivoYes.disabled = true;
            try {
                const finalIdx = getFinalStepIndex(client);
                const updateObj = { contactado: 'PROACTIVO_CONFIRMADO', agendo: 'SI', paso_actual: finalIdx };
                await updateDoc(doc(db, "clientes", client.firebaseId), updateObj);
                Object.assign(client, updateObj);
                document.getElementById('proactivo-modal').classList.add('hidden');
                renderCallback();
                showToast('Proactivo confirmado como servicio completado.', 'success');
            } catch (err) {
                console.error('Error al confirmar proactivo:', err);
                showToast('Error al guardar en la nube. Intenta de nuevo.', 'error');
            } finally {
                btnProactivoYes.disabled = false;
            }
        });
    }

    const btnProactivoNo = document.getElementById('btn-proactivo-no');
    if (btnProactivoNo) {
        btnProactivoNo.addEventListener('click', async () => {
            const client = getProactivoClient();
            if (!client || !client.firebaseId) return;
            btnProactivoNo.disabled = true;
            try {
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
                showToast('Cliente regresado a Pendientes de Cita.', 'info');
            } catch (err) {
                console.error('Error al regresar proactivo:', err);
                showToast('Error al guardar en la nube. Intenta de nuevo.', 'error');
            } finally {
                btnProactivoNo.disabled = false;
            }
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
            const client = getEditingClient();
            const ta = document.getElementById('speech-textarea');
            if (!client || !ta || !ta.value.trim()) return;
            const waPhone = limpiarTelefonoWhatsApp(client.telefono);
            if (!waPhone) {
                return showToast('Sin teléfono válido de 10 dígitos. Edítalo o usa "Copiar Speech".', 'warn');
            }
            const url = `https://wa.me/${waPhone}?text=${encodeURIComponent(ta.value)}`;
            window.open(url, '_blank', 'noopener,noreferrer');
        });
    }

    const btnSpeechReset = document.getElementById('btn-speech-reset');
    if (btnSpeechReset) {
        btnSpeechReset.addEventListener('click', () => {
            const client = getEditingClient();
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
            MODELOS_CATALOGO.map(m => `<option value="${escapeHtml(m)}">${escapeHtml(m)}</option>`).join('');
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
    selectedPaqueteKey = 'oro';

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
                    <span class="price-pkg-name"><span>${escapeHtml(pkg.corto)}</span>${star}</span>
                    <span class="price-pkg-amount">${escapeHtml(pkg.precioTexto)}</span>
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

    const client = getEditingClient();
    if (refreshSpeech && client) {
        renderSpeechWhatsAppBox(client, 'DEFAULT');
    }
}

function renderSpeechWhatsAppBox(client, stateOverride = 'DEFAULT') {
    const box = document.getElementById('speech-whatsapp-box');
    if (!box) return;

    const esRezagado = esClienteRezagado(client);
    const esCerrado = Boolean(
        !client ||
        client.agendo === 'SI' ||
        client.contactado === 'CITA_EFECTIVA' ||
        client.contactado === 'PROACTIVO_CONFIRMADO' ||
        client.contactado === 'PERDIDO'
    );

    const enPasoContacto = viewingStep <= 6;
    const debeMostrar = client && client.tab_type === 'primer' && !esRezagado && !esCerrado && enPasoContacto && stateOverride === 'DEFAULT';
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
            : 'Sin teléfono válido de 10 dígitos — edita el teléfono o usa Copiar Speech';
    }

    box.classList.remove('hidden');
}
//#endregion

//#region SECCIÓN 2: LÓGICA DE INTERFAZ Y MÁQUINA DE ESTADOS
window.jumpToStep = function (stepIndex) {
    const client = getEditingClient();
    if (!client) return;
    const finalIdx = getFinalStepIndex(client);
    const actualStep = Math.min(client.paso_actual || 0, finalIdx);

    // Candado: si no es Admin, no puede brincar a pasos futuros en la barra
    if (!adminMode && stepIndex > actualStep) {
        return;
    }
    viewingStep = stepIndex;
    renderTimelineUI(client);
};

window.openModal = function (clientRef) {
    const d = resolveClient(clientRef);
    if (!d) return showToast('No se encontró el registro del cliente.', 'error');

    editingClientId = d.firebaseId;
    const finalIdx = getFinalStepIndex(d);

    viewingStep = Math.min(d.paso_actual || 0, finalIdx);
    if (d.agendo === 'SI' || d.contactado === 'CITA_EFECTIVA' || d.contactado === 'PROACTIVO_CONFIRMADO' || d.contactado === 'PERDIDO') {
        viewingStep = finalIdx;
    }

    document.getElementById('modal-client-name').textContent = d.cliente || 'Sin Nombre';
    document.getElementById('modal-auto').textContent = d.auto || 'N/D';
    document.getElementById('modal-anio').textContent = d.modelo_anio || 'N/D';
    document.getElementById('modal-vin').textContent = d.vin || 'N/D';
    document.getElementById('modal-tel').textContent = d.telefono || 'Pendiente';
    document.getElementById('modal-ult-servicio').textContent = d.ultimo_servicio || 'Por verificar';

    let importeFormat = 'No registrado';
    if (d.importe !== undefined && d.importe !== null && String(d.importe).trim() !== '') {
        const cleanNum = parseFloat(String(d.importe).replace(/[^0-9.-]/g, ''));
        if (!isNaN(cleanNum)) {
            importeFormat = '$' + cleanNum.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
    }
    document.getElementById('modal-importe').textContent = importeFormat;

    const reasonEl = document.getElementById('timeline-reason');
    const noteEl = document.getElementById('timeline-note');
    if (reasonEl) reasonEl.value = "";
    if (noteEl) noteEl.value = "";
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
    const client = getEditingClient();
    if (!client) return;
    renderTimelineUI(client, nuevoEstado);
};

window.renderTimelineUI = function (client, stateOverride = 'DEFAULT') {
    if (!client) return;
    const steps = getStepsForClient(client);
    const finalIdx = steps.length - 1;
    let actualStep = Math.min(client.paso_actual || 0, finalIdx);

    const isFinished = (client.contactado === 'CITA_EFECTIVA' || client.contactado === 'PROACTIVO_CONFIRMADO' || client.contactado === 'PERDIDO');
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

        const fPaso = getContactDateForStep(client, i);
        const fechaCorta = fPaso
            ? `${String(fPaso.getDate()).padStart(2, '0')}/${String(fPaso.getMonth() + 1).padStart(2, '0')}`
            : '';

        circlesHtml += `<div class="${circleClass}" style="${cursorStyle}" onclick="jumpToStep(${i})">
            ${i < actualStep ? '✓' : i + 1}
            <div class="step-label">
                ${escapeHtml(step.name)}
                ${fechaCorta ? `<br><span style="font-size:9px; font-weight:700; color:var(--am-ink); opacity:0.85;">${fechaCorta}</span>` : ''}
            </div>
        </div>`;
    });
    stepsContainer.innerHTML = circlesHtml;
    document.getElementById('timeline-fill').style.width = `${(actualStep / finalIdx) * 100}%`;

    const title = document.getElementById('action-title');
    const desc = document.getElementById('action-desc');
    const buttons = document.getElementById('action-buttons');
    const reasonEl = document.getElementById('timeline-reason');
    const noteEl = document.getElementById('timeline-note');
    const pauseBox = document.getElementById('pause-reason-container');
    const citaBox = document.getElementById('cita-date-container');

    const hideAllInputs = () => {
        reasonEl.classList.add('hidden');
        if (noteEl) noteEl.classList.add('hidden');
        pauseBox.classList.add('hidden');
        citaBox.classList.add('hidden');
    };

    renderSpeechWhatsAppBox(client, stateOverride);
    hideAllInputs();

    // Estados transversales (AGENDANDO / PAUSANDO / NOTA_EXTRA) tienen prioridad incluso en Cierre o cuando hay cita activa
    if (stateOverride === 'AGENDANDO') {
        title.textContent = "Agendar Cita";
        desc.textContent = "Selecciona la fecha programada de la cita:";
        citaBox.classList.remove('hidden');
        buttons.innerHTML = `
            <button class="btn-corp-primary" onclick="procesarTimeline('EXITO_CITA')">Confirmar Cita</button>
            <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
        `;
        return;
    }

    if (stateOverride === 'PAUSANDO') {
        title.textContent = client.agendo === 'SI' ? "Cancelar Cita y Marcar Perdido" : "Marcar como Perdido";
        desc.textContent = "Indica el motivo por el cual el cliente se marca como perdido:";
        pauseBox.classList.remove('hidden');
        buttons.innerHTML = `
            <button class="btn-corp-danger" onclick="procesarTimeline('CONFIRMAR_PAUSA')">Confirmar Pérdida</button>
            <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
        `;
        return;
    }

    if (stateOverride === 'NOTA_EXTRA') {
        title.textContent = "Registrar Intento Adicional";
        desc.textContent = "Selecciona el resultado del contacto (se guardará en el historial):";
        reasonEl.classList.remove('hidden');
        if (noteEl) noteEl.classList.remove('hidden');
        buttons.innerHTML = `
            <button class="btn-corp-primary" onclick="procesarTimeline('NOTA_EXTRA')">Guardar Comentario</button>
            <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
        `;
        return;
    }

    // Flujo de pasos activos de contacto (incluye Día Cero = índice 6 en Activos/Primer)
    if (viewingStep < finalIdx) {
        const esUltimoContactoNormal = !esClienteRezagado(client) && client.tab_type !== 'inactivos' && viewingStep === finalIdx - 1;
        title.textContent = `Gestión: ${steps[viewingStep].name}`;
        const candado = estaPasoBloqueado(client, viewingStep);

        if (candado.bloqueado) {
            desc.innerHTML = `<span style="color:#722227; font-weight:700;">🔒 Próximo contacto disponible el ${escapeHtml(candado.fechaTxt)}</span><br>Solo puedes agendar cita o marcar como perdido antes de esa fecha.`;
            buttons.innerHTML = `
                <button class="btn-corp-primary" onclick="cambiarEstadoTimeline('AGENDANDO')">Agendar Cita</button>
                <button class="btn-corp-outline" disabled style="opacity:0.45; cursor:not-allowed;" title="Disponible el ${escapeHtml(candado.fechaTxt)}">🔒 Guardar y Avanzar</button>
                <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Marcar como Perdido</button>
            `;
        } else {
            desc.textContent = esUltimoContactoNormal
                ? "Último contacto del ciclo (Día Cero). Si no lograste contactar al cliente, selecciona el comentario y guarda para cerrar el intento:"
                : "Registra la interacción con el cliente:";
            reasonEl.classList.remove('hidden');
            if (noteEl) noteEl.classList.remove('hidden');
            const labelAvanzar = esUltimoContactoNormal ? "Guardar Comentario y Cerrar Ciclo" : "Guardar y Avanzar";
            buttons.innerHTML = `
                <button class="btn-corp-primary" onclick="cambiarEstadoTimeline('AGENDANDO')">Agendar Cita</button>
                <button class="btn-corp-outline" onclick="procesarTimeline('AVANZAR')">${labelAvanzar}</button>
                <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Marcar como Perdido</button>
            `;
        }
        return;
    }

    // Nodo final ("Cierre")
    title.textContent = "Estado Final";

    if (client.agendo === 'SI' && client.contactado !== 'CITA_EFECTIVA' && client.contactado !== 'PROACTIVO_CONFIRMADO') {
        desc.textContent = "Cita programada. La asistencia se validará en automático al cargar el Excel del Taller.";
        buttons.innerHTML = `
            <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('NOTA_EXTRA')">Registrar Comentario</button>
            <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Cancelar Cita (Perdido)</button>
            <button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>
        `;
    } else if (client.contactado === 'PERDIDO') {
        desc.textContent = `Perdido por: ${client.motivo_pausa || 'Sin motivo registrado'}`;
        buttons.innerHTML = `<button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>`;
    } else if (client.contactado === 'CITA_EFECTIVA' || client.contactado === 'PROACTIVO_CONFIRMADO') {
        desc.textContent = "Ciclo de contactos completado con asistencia confirmada.";
        buttons.innerHTML = `<button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>`;
    } else {
        title.textContent = "Ciclo Completado (En Tolerancia)";
        desc.textContent = "Ya se registró el último contacto (Día Cero). Puedes agendar cita, agregar un comentario extra o esperar el pase automático a Rezagados (+2 días):";
        buttons.innerHTML = `
            <button class="btn-corp-primary" onclick="cambiarEstadoTimeline('AGENDANDO')">Agendar Cita</button>
            <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('NOTA_EXTRA')">Agregar Comentario</button>
            <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Marcar como Perdido</button>
        `;
    }
};
//#endregion

//#region SECCIÓN 3: PROCESAMIENTO Y GUARDADO A FIREBASE (ATÓMICO Y CON MANEJO DE ERRORES)
window.procesarTimeline = async function (tipoAccion) {
    if (isSavingTimeline) return;
    const client = getEditingClient();
    if (!client || !client.firebaseId) return showToast('Error: cliente no válido.', 'error');

    const reasonEl = document.getElementById('timeline-reason');
    const noteEl = document.getElementById('timeline-note');
    const selectedReason = reasonEl ? reasonEl.value : '';
    const extraNote = noteEl ? noteEl.value.trim() : '';
    const comentarioCombinado = extraNote ? `${selectedReason} — ${extraNote}` : selectedReason;

    const pasoPrevio = viewingStep;
    const finalIdx = getFinalStepIndex(client);
    const esRezagado = esClienteRezagado(client);
    const esInactivo = client.tab_type === 'inactivos';

    const now = new Date();
    const fechaHoyISO = toISODate(now);
    const fechaLog = formatLogTimestamp(now);

    const updateFirestore = {};
    const updateLocal = {};
    let logMsg = "";
    let comentarioAuditoria = comentarioCombinado;
    let brincoAInactivo = false;
    let brincoAPerdidoDefinitivo = false;

    const setField = (k, v) => {
        updateFirestore[k] = v;
        updateLocal[k] = v;
    };

    if (tipoAccion === 'EXITO_CITA') {
        const citaStr = document.getElementById('cita-date').value;
        if (!citaStr) return showToast("Por favor selecciona la fecha de la cita.", 'warn');

        if (client.agendo !== 'SI') {
            setField('paso_previo_cita', Math.min(client.paso_actual || 0, Math.max(0, finalIdx - 1)));
        }
        setField('agendo', 'SI');
        setField('contactado', 'PENDIENTE');
        setField('paso_actual', finalIdx);
        setField('fecha_cita', citaStr);
        logMsg = `${fechaLog} | CITA AGENDADA (${citaStr.replace('T', ' ')}). Acción desde paso ${viewingStep + 1}.`;
        comentarioAuditoria = `Cita: ${citaStr}`;
    }
    else if (tipoAccion === 'CONFIRMAR_PAUSA') {
        const motivo = document.getElementById('pause-reason').value;
        if (!motivo) return showToast("Selecciona un motivo de pérdida.", 'warn');

        setField('contactado', 'PERDIDO');
        setField('agendo', 'NO');
        setField('fecha_cita', null);
        setField('paso_actual', finalIdx);
        setField('motivo_pausa', motivo);
        logMsg = `${fechaLog} | CLIENTE PERDIDO: ${motivo}.`;
        comentarioAuditoria = motivo;
    }
    else if (tipoAccion === 'NOTA_EXTRA') {
        if (!selectedReason && !extraNote) {
            return showToast("Selecciona un comentario o escribe una nota antes de guardar.", 'warn');
        }
        const textoNota = selectedReason
            ? (extraNote ? `${selectedReason} — ${extraNote}` : selectedReason)
            : extraNote;
        logMsg = `${fechaLog} | Seguimiento Adicional: ${textoNota}`;
        comentarioAuditoria = textoNota;
    }
    else if (tipoAccion === 'AVANZAR') {
        const candado = estaPasoBloqueado(client, viewingStep);
        if (candado.bloqueado) {
            return showToast(`🔒 Este contacto corresponde al ${candado.fechaTxt}. No se puede adelantar.`, 'warn');
        }
        if (!selectedReason) return showToast("Selecciona un comentario del listado superior.", 'warn');
        const nextStep = viewingStep + 1;

        if (client.agendo === 'SI' || client.contactado === 'PERDIDO' || (client.paso_actual || 0) >= finalIdx) {
            setField('agendo', 'NO');
            setField('contactado', esRezagado ? 'DEMORADO' : 'PENDIENTE');
            setField('motivo_pausa', '');
        }

        // SALTO AUTOMÁTICO 1: Rezagado cumple sus 3 pasos -> Pasa a Base Inactivos (8 contactos)
        if (esRezagado && nextStep >= 3) {
            brincoAInactivo = true;
            setField('origen_inactivo', client.tab_type || 'activos');
            setField('tab_type', 'inactivos');
            setField('es_rezagado', false);
            setField('contactado', 'PENDIENTE');
            setField('agendo', 'NO');
            setField('fecha_cita', null);
            setField('paso_actual', 0);
            setField('fecha_ingreso_inactivo', fechaHoyISO);
            logMsg = `${fechaLog} | Paso 3 (Rezagado): ${comentarioCombinado} → PASE AUTOMÁTICO A INACTIVOS (8 contactos).`;
        }
        // SALTO AUTOMÁTICO 2: Inactivo cumple sus 8 pasos -> Pasa a Perdidos Definitivos y se borra de clientes
        else if (esInactivo && nextStep >= 8) {
            brincoAPerdidoDefinitivo = true;
            logMsg = `${fechaLog} | Paso 8 (Inactivo): ${comentarioCombinado} → PERDIDO DEFINITIVO (Ciclo 4 meses agotado).`;
        }
        // Último contacto normal (Día Cero = índice 6 -> Cierre = 7)
        else if (!esRezagado && !esInactivo && viewingStep === finalIdx - 1) {
            setField('paso_actual', nextStep);
            logMsg = `${fechaLog} | Paso 7 (Día Cero): ${comentarioCombinado}`;
        }
        else {
            setField('paso_actual', nextStep);
            logMsg = `${fechaLog} | Paso ${viewingStep + 1}: ${comentarioCombinado}`;
        }
    }

    const nuevasLlamadasLocal = [...(client.llamadas || []), logMsg];
    updateFirestore.llamadas = arrayUnion(logMsg);
    updateLocal.llamadas = nuevasLlamadasLocal;

    isSavingTimeline = true;
    document.getElementById('action-desc').textContent = "Guardando en la nube...";
    document.getElementById('action-buttons').innerHTML = "";

    try {
        if (brincoAPerdidoDefinitivo) {
            const recordDefinitivo = {
                ...client,
                contactado: 'PERDIDO_DEFINITIVO',
                agendo: 'NO',
                paso_actual: 8,
                llamadas: nuevasLlamadasLocal,
                fecha_perdido_definitivo: fechaHoyISO,
                mes_perdido_definitivo: fechaHoyISO.slice(0, 7)
            };
            const batch = writeBatch(db);
            batch.set(doc(db, "perdidos_definitivos", client.firebaseId), recordDefinitivo);
            batch.delete(doc(db, "clientes", client.firebaseId));
            await batch.commit();

            registrarAuditoriaSilenciosa({
                client,
                tipoAccion: 'AVANZAR',
                pasoPrevio,
                comentario: `${comentarioAuditoria} [PERDIDO DEFINITIVO]`
            });

            const idxToRemove = activeDatabase.findIndex(c => c && c.firebaseId === client.firebaseId);
            if (idxToRemove !== -1) activeDatabase.splice(idxToRemove, 1);
            editingClientId = null;

            if (reasonEl) reasonEl.value = "";
            if (noteEl) noteEl.value = "";
            document.getElementById('client-modal').classList.add('hidden');
            renderCallback();
            showToast(`${client.cliente} completó 8 contactos en Inactivos y pasó a Perdidos Definitivos.`, 'info', 5200);
            return;
        }

        await updateDoc(doc(db, "clientes", client.firebaseId), updateFirestore);

        registrarAuditoriaSilenciosa({
            client,
            tipoAccion: tipoAccion === 'NOTA_EXTRA' ? 'AVANZAR' : tipoAccion,
            pasoPrevio: tipoAccion === 'NOTA_EXTRA' ? Math.max(0, finalIdx - 1) : pasoPrevio,
            comentario: comentarioAuditoria
        });

        Object.assign(client, updateLocal);
        if (reasonEl) reasonEl.value = "";
        if (noteEl) noteEl.value = "";

        const newFinalIdx = getFinalStepIndex(client);
        viewingStep = Math.min(client.paso_actual || 0, newFinalIdx);
        renderTimelineUI(client);
        renderModalHistory(client);
        renderCallback();

        if (brincoAInactivo) {
            showToast(`${client.cliente} pasó automáticamente a BASE INACTIVOS (8 contactos cada 15 días).`, 'info', 5000);
        } else if (tipoAccion === 'EXITO_CITA') {
            showToast(`Cita agendada para ${client.cliente}.`, 'success');
        } else if (tipoAccion === 'CONFIRMAR_PAUSA') {
            showToast(`Cliente marcado como perdido.`, 'warn');
        } else {
            showToast(`Gestión guardada correctamente.`, 'success', 2400);
        }
    } catch (err) {
        console.error("Error al guardar gestión en Firebase:", err);
        renderTimelineUI(client);
        showToast("Error de conexión al guardar. Revisa tu internet o cuota de Firebase e intenta de nuevo.", 'error', 5000);
    } finally {
        isSavingTimeline = false;
    }
};
//#endregion

//#region SECCIÓN 4: FUNCIONES GLOBALES DE MODALES EXTRAS
function renderModalHistory(client) {
    const historyEl = document.getElementById('modal-history');
    if (!historyEl) return;
    const items = Array.isArray(client.llamadas) ? client.llamadas : [];
    historyEl.innerHTML = items.length === 0
        ? "<em>Sin historial previo.</em>"
        : items.slice().reverse().map((f) => `<div style="margin-bottom:8px; border-bottom: 1px solid rgba(84,74,63,0.12); padding-bottom: 5px; color:#6e655c;">${escapeHtml(f)}</div>`).join('');
}

window.abrirModalProactivo = function (clientRef) {
    const client = resolveClient(clientRef);
    if (!client) return;
    proactivoClientId = client.firebaseId;
    document.getElementById('proactivo-name').textContent = client.cliente || 'Sin Nombre';
    document.getElementById('proactivo-vin-text').textContent = client.vin || 'N/D';
    document.getElementById('proactivo-modal').classList.remove('hidden');
};
//#endregion
