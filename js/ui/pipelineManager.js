// =====================================================================
// ARCHIVO: /js/ui/pipelineManager.js
// OBJETIVO: Gestión Visual del Embudo (Normal 6 pasos / Rezagados 3 pasos)
// =====================================================================
import { db, doc, updateDoc } from '../config/firebaseConfig.js';
import { registrarAuditoriaSilenciosa } from '../logic/auditoriaLogic.js?v=2.9';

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

function getStepsForClient(client) {
    return client && (client.es_rezagado || client.contactado === 'DEMORADO') ? TIMELINE_STEPS_REZAGADOS : TIMELINE_STEPS;
}

let editingIndex = null;
let activeDatabase = [];
let syncCallback = null;
let renderCallback = null;
let viewingStep = 0;
let proactivoIndex = null;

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
            const updateObj = { contactado: 'PENDIENTE', paso_actual: 0 };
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
}
//#endregion

//#region SECCIÓN 2: LÓGICA DE INTERFAZ Y MÁQUINA DE ESTADOS
window.jumpToStep = function (stepIndex) {
    viewingStep = stepIndex;
    renderTimelineUI(activeDatabase[editingIndex]);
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

    let importeFormat = 'No registrado';
    if (d.importe && !isNaN(parseFloat(d.importe))) {
        importeFormat = '$' + parseFloat(d.importe).toLocaleString('es-MX', { minimumFractionDigits: 2 });
    }
    document.getElementById('modal-importe').textContent = importeFormat;

    document.getElementById('timeline-reason').value = "";
    document.getElementById('pause-reason').value = "";
    document.getElementById('cita-date').value = "";
    document.getElementById('pause-reason-container').classList.add('hidden');
    document.getElementById('cita-date-container').classList.add('hidden');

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

        circlesHtml += `<div class="${circleClass}" style="cursor:pointer;" onclick="jumpToStep(${i})">
            ${i < actualStep ? '✓' : i + 1}
            <div class="step-label">${step.name}</div>
        </div>`;
    });
    stepsContainer.innerHTML = circlesHtml;
    document.getElementById('timeline-fill').style.width = `${(actualStep / finalIdx) * 100}%`;

    const title = document.getElementById('action-title');
    const desc = document.getElementById('action-desc');
    const buttons = document.getElementById('action-buttons');

    if (viewingStep < finalIdx) {
        title.textContent = `Gestión: ${steps[viewingStep].name}`;
        desc.textContent = "Registra la interacción con el cliente:";

        if (stateOverride === 'DEFAULT') {
            document.getElementById('pause-reason-container').classList.add('hidden');
            document.getElementById('cita-date-container').classList.add('hidden');
            document.getElementById('timeline-reason').classList.remove('hidden');
            buttons.innerHTML = `
                <button class="btn-corp-primary" onclick="cambiarEstadoTimeline('AGENDANDO')">Agendar Cita</button>
                <button class="btn-corp-outline" onclick="procesarTimeline('AVANZAR')">Guardar y Avanzar</button>
                <button class="btn-corp-danger" onclick="cambiarEstadoTimeline('PAUSANDO')">Marcar como Perdido</button>
            `;
        } else if (stateOverride === 'AGENDANDO') {
            document.getElementById('timeline-reason').classList.add('hidden');
            document.getElementById('cita-date-container').classList.remove('hidden');
            buttons.innerHTML = `
                <button class="btn-corp-primary" onclick="procesarTimeline('EXITO_CITA')">Confirmar Cita</button>
                <button class="btn-corp-outline" onclick="cambiarEstadoTimeline('DEFAULT')">Cancelar</button>
            `;
        } else if (stateOverride === 'PAUSANDO') {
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
        } else {
            desc.textContent = client.contactado === 'PERDIDO' ? `Perdido por: ${client.motivo_pausa}` : "Ciclo de contactos completado.";
            buttons.innerHTML = `<button class="btn-corp-outline" onclick="document.getElementById('client-modal').classList.add('hidden')">Cerrar Ventana</button>`;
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

    const now = new Date();
    const fechaLog = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let updateObj = {};
    let logMsg = "";
    let comentarioAuditoria = selectedReason;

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
        if (!selectedReason) return alert("Selecciona un motivo del listado superior.");
        let nextStep = viewingStep + 1;

        if (client.agendo === 'SI' || client.contactado === 'PERDIDO' || client.paso_actual >= finalIdx) {
            updateObj.agendo = 'NO';
            updateObj.contactado = esRezagado ? 'DEMORADO' : 'PENDIENTE';
            updateObj.motivo_pausa = '';
        }

        updateObj.paso_actual = nextStep;
        logMsg = `${fechaLog} | Paso ${viewingStep + 1}: ${selectedReason}`;
        document.getElementById('timeline-reason').value = "";
    }

    const nuevasLlamadas = [...(client.llamadas || []), logMsg];
    updateObj.llamadas = nuevasLlamadas;

    document.getElementById('action-desc').textContent = "Guardando en la nube...";
    document.getElementById('action-buttons').innerHTML = "";

    await updateDoc(doc(db, "clientes", client.firebaseId), updateObj);

    registrarAuditoriaSilenciosa({
        client,
        tipoAccion,
        pasoPrevio,
        comentario: comentarioAuditoria
    });

    Object.assign(client, updateObj);
    viewingStep = Math.min(client.paso_actual || 0, finalIdx);
    renderTimelineUI(client);
    renderModalHistory(client);
    renderCallback();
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