//#region SECCIÓN 1: IMPORTS DE MÓDULOS Y DEPENDENCIAS
import { db, collection, getDocs, doc, writeBatch, updateDoc } from './config/firebaseConfig.js';
import { processMainBaseActivos, crossReferenceServicesActivos, enrichClientDataActivos, markEffectiveAppointments, confirmPrepikingAppointments } from './logic/activosLogic.js?v=3.3';
import { processPrimerServicioBase } from './logic/primerServicioLogic.js?v=2.9';
import { processMainBaseInactivos } from './logic/inactivosLogic.js?v=2.9';
import { initAuth, adminMode } from './auth/accessController.js?v=2.9';
import { initPipelineManager } from './ui/pipelineManager.js?v=3.3';
import { registrarMetaDiariaSilenciosa } from './logic/auditoriaLogic.js?v=2.9';
import { renderKpiAdminDashboard } from './ui/kpiAdminManager.js?v=2.9';
//#endregion

//#region SECCIÓN 2: ESTADO GLOBAL Y MEMORIA EN TIEMPO REAL
let database = []; 
let activeTab = 'activos';
let papeleraSubTab = 'activos'; 
let currentFilter = 'all'; 
let isAllMode = false;

let tempSafeDatabase = []; let tempPendingPurge = []; let tempNewRecords = [];

const tableBody = document.getElementById('table-body'); 
const uploadStatus = document.getElementById('upload-status');
const inputMesFiltro = document.getElementById('mes-filtro');

inputMesFiltro.addEventListener('change', renderTable);

function getAllModeMonths() {
    const today = new Date();
    const months = [];
    for (let i = 0; i < 3; i++) {
        const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
        months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return months;
}

function formatMesCorto(mesAnio) {
    if (!mesAnio || !mesAnio.includes('-')) return 'N/D';
    const [y, m] = mesAnio.split('-');
    const nombres = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
    return `${nombres[parseInt(m, 10) - 1] || m} ${y.slice(-2)}`;
}

// =========================================================
// SELECTOR DE MES FLOTANTE MINIMALISTA
// =========================================================
(function initCustomMonthPicker() {
    const btn = document.getElementById('month-picker-btn');
    const label = document.getElementById('month-picker-label');
    const popover = document.getElementById('month-picker-popover');
    const yearDisplay = document.getElementById('mp-year-display');
    const grid = document.getElementById('mp-months-grid');
    const prevBtn = document.getElementById('mp-prev-year');
    const nextBtn = document.getElementById('mp-next-year');
    if (!btn || !popover || !grid) return;

    const mesesCortos = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    let pickerYear = new Date().getFullYear();

    function syncLabel() {
        const val = inputMesFiltro.value || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
        const [y, m] = val.split('-');
        pickerYear = parseInt(y, 10);
        label.textContent = `${mesesCortos[parseInt(m, 10) - 1]} ${y}`;
    }

    function renderGrid() {
        yearDisplay.textContent = pickerYear;
        const currentVal = inputMesFiltro.value;
        grid.innerHTML = mesesCortos.map((name, idx) => {
            const val = `${pickerYear}-${String(idx + 1).padStart(2, '0')}`;
            const activeClass = val === currentVal ? 'active' : '';
            return `<button type="button" class="mp-month-item ${activeClass}" data-val="${val}">${name}</button>`;
        }).join('');

        grid.querySelectorAll('.mp-month-item').forEach(item => {
            item.addEventListener('click', () => {
                inputMesFiltro.value = item.getAttribute('data-val');
                syncLabel();
                popover.classList.add('hidden');
                inputMesFiltro.dispatchEvent(new Event('change'));
            });
        });
    }

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        syncLabel();
        renderGrid();
        popover.classList.toggle('hidden');
    });

    prevBtn.addEventListener('click', (e) => { e.stopPropagation(); pickerYear--; renderGrid(); });
    nextBtn.addEventListener('click', (e) => { e.stopPropagation(); pickerYear++; renderGrid(); });
    document.addEventListener('click', () => popover.classList.add('hidden'));
    popover.addEventListener('click', (e) => e.stopPropagation());

    setTimeout(syncLabel, 50);
    inputMesFiltro.addEventListener('change', syncLabel);
})();

// Mostrar nombre del Excel seleccionado en los botones minimalistas del Panel Admin
document.querySelectorAll('.custom-file-input').forEach(input => {
    input.addEventListener('change', () => {
        const lbl = document.querySelector(`label[for="${input.id}"]`);
        if (!lbl) return;
        const textSpan = lbl.querySelector('.file-label-text');
        if (input.files && input.files.length > 0) {
            textSpan.textContent = input.files.length > 1 ? `${input.files.length} archivos` : input.files[0].name;
            lbl.classList.add('has-file');
        } else {
            textSpan.textContent = lbl.getAttribute('data-default-label') || '+ Adjuntar Excel';
            lbl.classList.remove('has-file');
        }
    });
});

// Controlador del Switch MODO ALL
const modeAllToggle = document.getElementById('mode-all-toggle');
if (modeAllToggle) {
    modeAllToggle.addEventListener('change', (e) => {
        isAllMode = e.target.checked;
        const monthWrapper = document.getElementById('custom-month-wrapper');
        const badge = document.getElementById('all-months-badge');
        const btnAll = document.getElementById('filter-all');
        const btnEfectivas = document.getElementById('filter-efectivas');

        if (isAllMode) {
            const meses = getAllModeMonths();
            if (monthWrapper) monthWrapper.classList.add('hidden');
            if (badge) {
                badge.textContent = meses.map(formatMesCorto).join(' · ');
                badge.classList.remove('hidden');
            }
            if (btnAll) btnAll.classList.add('hidden');
            if (btnEfectivas) btnEfectivas.classList.add('hidden');

            currentFilter = 'reactivos';
            updateFilterButtons(document.getElementById('filter-reactivos'));
        } else {
            if (monthWrapper) monthWrapper.classList.remove('hidden');
            if (badge) badge.classList.add('hidden');
            if (btnAll) btnAll.classList.remove('hidden');
            if (btnEfectivas) btnEfectivas.classList.remove('hidden');

            currentFilter = activeTab === 'rezagados' ? 'reactivos' : 'all';
            updateFilterButtons(document.getElementById(activeTab === 'rezagados' ? 'filter-reactivos' : 'filter-all'));
        }
        renderTable();
    });
}
//#endregion

//#region SECCIÓN 3: RUTINAS DE INICIALIZACIÓN (BOOT)
document.addEventListener('DOMContentLoaded', () => {
    const today = new Date();
    const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    const uploadInput = document.getElementById('upload-mes');
    
    if(uploadInput) uploadInput.value = currentMonthStr;
    if(inputMesFiltro) inputMesFiltro.value = currentMonthStr;

    initAuth(syncWithFirebase, renderTable);
    initPipelineManager(database, syncWithFirebase, renderTable);
});
//#endregion

//#region SECCIÓN 4: CONEXIÓN A FIREBASE, MOTOR AUTÓNOMO Y DESCARGA MASIVA
async function runAutonomousTransitions() {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const currentMonthStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
    const fechaHoyISO = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const fechaLog = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const ops = [];
    const movidos = [];

    database.forEach((d) => {
        if (!d || !d.firebaseId) return;
        if (d.tab_type !== 'activos' && d.tab_type !== 'primer') return;
        if (d.es_rezagado || d.contactado === 'DEMORADO') return;
        if (
            d.agendo === 'SI' ||
            d.contactado === 'CITA_EFECTIVA' ||
            d.contactado === 'PROACTIVO' ||
            d.contactado === 'PROACTIVO_CONFIRMADO' ||
            d.contactado === 'PERDIDO'
        ) {
            return;
        }
        if (!d.proximo_servicio || d.proximo_servicio === 'Sin Fecha') return;

        const p = String(d.proximo_servicio).split('/');
        if (p.length !== 3) return;
        const proxDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
        if (isNaN(proxDate.getTime())) return;

        // 2 días de tolerancia después de su fecha de servicio
        const limite = new Date(proxDate);
        limite.setDate(limite.getDate() + 2);
        limite.setHours(0, 0, 0, 0);

        if (hoy > limite) {
            const logMsg = `${fechaLog} | PASE AUTOMÁTICO A REZAGADOS (Sin cita tras 2 días de tolerancia).`;
            const updateData = {
                contactado: 'DEMORADO',
                es_rezagado: true,
                mes_anio: currentMonthStr,
                paso_actual: 0,
                agendo: 'NO',
                fecha_cita: null,
                fecha_ingreso_rezagado: fechaHoyISO,
                llamadas: [...(d.llamadas || []), logMsg]
            };
            ops.push({ id: d.firebaseId, data: updateData });
            movidos.push({ client: d, data: updateData });
        }
    });

    if (ops.length > 0) {
        try {
            await commitBatchInChunks(ops);
            movidos.forEach(({ client, data }) => Object.assign(client, data));
            alert(`⚡ MOTOR AUTÓNOMO ACTIVADO\n\n${ops.length} cliente(s) superaron los 2 días de tolerancia sin cita y fueron transferidos automáticamente a BASE REZAGADOS (con historial guardado).`);
        } catch (err) {
            console.error("Error en motor autónomo:", err);
        }
    }
}

async function syncWithFirebase() {
    uploadStatus.textContent = "Sincronizando con la nube ☁️...";
    try {
        const querySnapshot = await getDocs(collection(db, "clientes"));
        database.length = 0; 
        querySnapshot.forEach((docSnap) => {
            database.push({ firebaseId: docSnap.id, ...docSnap.data() });
        });
        await runAutonomousTransitions();
        renderTable();
        registrarMetaDiariaSilenciosa(database);
        uploadStatus.textContent = "Nube sincronizada ✅";
        setTimeout(() => uploadStatus.textContent = "", 3000);
    } catch (e) {
        console.error("Error Firebase:", e);
        uploadStatus.textContent = "Error de conexión a la nube.";
    }
}
//#endregion

//#region SECCIÓN 5: CONTROLADORES DE PESTAÑAS (TABS)
document.querySelectorAll('.tab-btn').forEach(btn => {
    if (btn.parentElement.classList.contains('tabs-container') || btn.getAttribute('data-target')) {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tabs-container .tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            activeTab = btn.getAttribute('data-target');
            
            if (activeTab === 'papelera') {
                document.getElementById('table-title').textContent = "Papelera de Reciclaje";
                document.getElementById('view-filters').classList.add('hidden'); 
                document.getElementById('stats-panel').classList.add('hidden'); 
                document.getElementById('papelera-filters').classList.remove('hidden');
            } else {
                document.getElementById('table-title').textContent = activeTab === 'rezagados' ? "Base Rezagados (Demorados)" : "Directorio de Clientes";
                document.getElementById('stats-panel').classList.remove('hidden'); 
                document.getElementById('view-filters').classList.remove('hidden'); 
                document.getElementById('papelera-filters').classList.add('hidden');

                if (isAllMode) {
                    currentFilter = 'reactivos';
                    updateFilterButtons(document.getElementById('filter-reactivos'));
                } else {
                    currentFilter = 'all';
                    updateFilterButtons(document.getElementById('filter-all'));
                }
            }
            
            uploadStatus.textContent = ""; 
            renderTable();
        });
    }
});

document.querySelectorAll('.btn-pap-sub').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.btn-pap-sub').forEach(b => b.classList.remove('active')); 
        e.target.classList.add('active');
        papeleraSubTab = e.target.getAttribute('data-sub'); 
        renderTable();
    });
});
//#endregion

//#region SECCIÓN 6: FILTROS DEL EMBUDO (PIPELINE ESTADOS)
const filtersIds = ['filter-all', 'filter-proactivos', 'filter-reactivos', 'filter-agendados', 'filter-efectivas', 'filter-perdidos'];

filtersIds.forEach(id => {
    const el = document.getElementById(id);
    if(el) el.addEventListener('click', (e) => { 
        currentFilter = id.replace('filter-', ''); 
        updateFilterButtons(e.target); 
        renderTable(); 
    });
});

function updateFilterButtons(activeBtn) {
    if (!activeBtn) return;
    filtersIds.forEach(id => {
        const btn = document.getElementById(id);
        if(btn) btn.classList.remove('active');
    });
    activeBtn.classList.add('active');
}
let searchDebounceTimer = null;
document.getElementById('search-input').addEventListener('input', () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(renderTable, 120);
});
//#endregion

//#region SECCIÓN 7: RUTINAS DE CARGA Y LIMPIEZA (PANEL ADMIN 0520)

// =========================================================
// 7.0 AUXILIAR SEGURA DE LOTES (CHUNKS DE 400 EN FIREBASE)
// =========================================================
async function commitBatchInChunks(operations) {
    const chunkSize = 400;
    for (let i = 0; i < operations.length; i += chunkSize) {
        const batch = writeBatch(db);
        const chunk = operations.slice(i, i + chunkSize);
        chunk.forEach(op => batch.update(doc(db, "clientes", op.id), op.data));
        await batch.commit();
    }
}

// =========================================================
// 7.1 OPCIÓN 1: CARGA DE BASE INICIAL Y PREVISUALIZACIÓN
// =========================================================
document.getElementById('btn-process-excel').addEventListener('click', async () => {
    const file = document.getElementById('excel-upload').files[0];
    const mesTrabajo = document.getElementById('upload-mes').value; 
    if (!mesTrabajo || !file) return alert("Por favor, selecciona el mes destino y adjunta el archivo Excel.");
    
    uploadStatus.textContent = "Analizando archivo... ⏳"; 
    try {
        let result;
        
        // MOTOR LOCAL PARA INACTIVOS (0 FIREBASE, CREA EXCEL)
        if (activeTab === 'inactivos') {
            result = await processMainBaseInactivos(file, activeTab, mesTrabajo);
            
            if (result.newRecords.length > 0) {
                uploadStatus.textContent = "Generando Excel limpio... 📊";
                
                const ws = XLSX.utils.json_to_sheet(result.newRecords);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, "Inactivos_1a3_Anos");
                XLSX.writeFile(wb, `Base_Inactivos_Filtrada_${mesTrabajo}.xlsx`);
                
                uploadStatus.textContent = `✅ ¡Excel descargado! (${result.newRecords.length} clientes encontrados).`;
                alert(`¡Filtrado Local Exitoso!\n\nSe analizó el historial y se encontraron ${result.newRecords.length} clientes en el rango exacto de 1 a 3 años de inactividad.\n\nSe descargó el Excel a tu computadora. Tu cuota de Firebase está 100% intacta.`);
            } else {
                uploadStatus.textContent = "No se encontraron clientes en el rango de 1 a 3 años.";
                alert("No hay clientes que cumplan con la ventana de 1 a 3 años en este archivo.");
            }
            return;
        }

        // Flujo normal para Activos y Primer Servicio (Sí suben a Firebase)
        if (activeTab === 'primer') {
            result = await processPrimerServicioBase(file, activeTab, mesTrabajo);
        } else {
            result = await processMainBaseActivos(file, activeTab, mesTrabajo);
        }
        
        tempNewRecords = result.newRecords;

        if (tempNewRecords.length === 0) {
            uploadStatus.textContent = "No se encontraron registros válidos para ese mes.";
            return alert(`⚠️ No se encontraron clientes para cargar en ${activeTab.toUpperCase()} (${mesTrabajo}).\n\nVerifica que el Excel contenga el mes correcto (6 meses atrás).`);
        }

        // CANDADO DE SEGURIDAD: PREVISUALIZACIÓN OBLIGATORIA
        const totalSubir = tempNewRecords.length;
        const totalProactivos = tempNewRecords.filter(r => r.contactado === 'PROACTIVO').length;
        const totalPendientes = totalSubir - totalProactivos;
        const totalDescartados = result.discardedRecords.length;

        const alertaVolumen = totalSubir > 500
            ? `<div style="background:rgba(114,34,39,0.08); border:1px solid #722227; color:#722227; padding:10px; border-radius:10px; margin-bottom:12px; font-weight:700;">🚨 ALERTA DE VOLUMEN ALTO: Estás por subir ${totalSubir} registros. Verifica que el archivo y el mes sean correctos antes de confirmar.</div>`
            : '';

        const resumenHtml = `
            ${alertaVolumen}
            <div style="display:grid; grid-template-columns: repeat(3, 1fr); gap:10px; margin-bottom:12px; text-align:center;">
                <div style="background:#f4f2ec; padding:10px; border-radius:10px; border:1px solid rgba(84,74,63,0.15);">
                    <div style="font-size:10px; color:#6e655c; font-weight:700; letter-spacing:0.6px;">TOTAL A SUBIR</div>
                    <div style="font-size:22px; font-weight:700; color:#231f1c;">${totalSubir}</div>
                </div>
                <div style="background:#f4f2ec; padding:10px; border-radius:10px; border:1px solid rgba(84,74,63,0.15);">
                    <div style="font-size:10px; color:#6e655c; font-weight:700; letter-spacing:0.6px;">PENDIENTES DE CITA</div>
                    <div style="font-size:22px; font-weight:700; color:#c98a1c;">${totalPendientes}</div>
                </div>
                <div style="background:#f4f2ec; padding:10px; border-radius:10px; border:1px solid rgba(84,74,63,0.15);">
                    <div style="font-size:10px; color:#6e655c; font-weight:700; letter-spacing:0.6px;">PROACTIVOS</div>
                    <div style="font-size:22px; font-weight:700; color:#231f1c;">${totalProactivos}</div>
                </div>
            </div>
            <div style="font-size:12px; margin-bottom:10px; color:#6e655c;">
                <strong>Destino:</strong> ${activeTab.toUpperCase()} &nbsp;·&nbsp; <strong>Mes Operativo:</strong> ${mesTrabajo}
            </div>
        `;

        const filasHtml = tempNewRecords.map((r, i) => `
            <tr style="border-bottom:1px solid rgba(84,74,63,0.1);">
                <td style="padding:6px; color:#6e655c;">${i + 1}</td>
                <td style="padding:6px;"><strong>${r.orden || r.orden_proactivo || 'N/D'}</strong><br><span style="font-size:10px; color:#6e655c;">${r.vin}</span></td>
                <td style="padding:6px;">${r.cliente}</td>
                <td style="padding:6px;">${r.proximo_servicio || r.fecha_proactivo || '-'}</td>
                <td style="padding:6px; font-weight:700; color:${r.contactado === 'PROACTIVO' ? '#231f1c' : '#c98a1c'};">${r.contactado}</td>
            </tr>
        `).join('');

        const tablaPreviewHtml = `
            <div style="max-height:260px; overflow-y:auto; border:1px solid rgba(84,74,63,0.15); border-radius:10px; background:#ffffff;">
                <table style="width:100%; border-collapse:collapse; font-size:11px; text-align:left;">
                    <thead style="position:sticky; top:0; background:#f4f2ec; border-bottom:1px solid rgba(84,74,63,0.15);">
                        <tr>
                            <th style="padding:7px;">#</th>
                            <th style="padding:7px;">ORDEN / VIN</th>
                            <th style="padding:7px;">CLIENTE</th>
                            <th style="padding:7px;">PRÓX. SERVICIO</th>
                            <th style="padding:7px;">ESTATUS</th>
                        </tr>
                    </thead>
                    <tbody>${filasHtml}</tbody>
                </table>
            </div>
        `;

        const descartadosHtml = totalDescartados > 0
            ? `<details style="margin-top:10px; font-size:11px; color:#6e655c;">
                    <summary style="cursor:pointer; font-weight:700;">Ver ${totalDescartados} filas ignoradas (Totales / Vacías)</summary>
                    <ul style="margin-top:5px; padding-left:18px;">${result.discardedRecords.map(msg => `<li>${msg}</li>`).join('')}</ul>
               </details>`
            : '';

        const reportListEl = document.getElementById('base-report-list');
        reportListEl.style.maxHeight = 'none';
        reportListEl.innerHTML = resumenHtml + tablaPreviewHtml + descartadosHtml;

        const btnConfirm = document.getElementById('btn-confirm-base');
        if (btnConfirm) btnConfirm.textContent = `Confirmar y Subir (${totalSubir})`;

        uploadStatus.textContent = `Esperando confirmación para subir ${totalSubir} clientes... 🔒`;
        document.getElementById('base-report-modal').classList.remove('hidden');

    } catch (err) { uploadStatus.textContent = "Error al procesar el archivo."; console.error(err); }
});

async function finalizeBaseUpload() {
    if (tempNewRecords.length === 0) {
        document.getElementById('base-report-modal').classList.add('hidden');
        return;
    }

    try {
        const chunkSize = 400; 
        const totalLotes = Math.ceil(tempNewRecords.length / chunkSize);
        uploadStatus.textContent = `Preparando ${tempNewRecords.length} clientes en ${totalLotes} lotes... ☁️`;

        const uploadedWithIds = [];
        for (let i = 0; i < tempNewRecords.length; i += chunkSize) {
            const batch = writeBatch(db);
            const chunk = tempNewRecords.slice(i, i + chunkSize);
            
            chunk.forEach(record => { 
                const newRef = doc(collection(db, "clientes"));
                batch.set(newRef, record);
                uploadedWithIds.push({ firebaseId: newRef.id, ...record });
            });
            
            const loteActual = Math.floor(i / chunkSize) + 1;
            uploadStatus.textContent = `Subiendo lote ${loteActual} de ${totalLotes}... ⏳`;
            
            const commitPromise = batch.commit();
            const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("TIMEOUT_FIREBASE")), 10000));

            await Promise.race([commitPromise, timeoutPromise]);
            await new Promise(resolve => setTimeout(resolve, 500)); 
        }

        // Actualización directa en RAM (0 lecturas extra a Firebase)
        database.push(...uploadedWithIds);

        document.getElementById('base-report-modal').classList.add('hidden'); 
        tempNewRecords = [];
        document.getElementById('mes-filtro').value = document.getElementById('upload-mes').value;
        document.getElementById('mes-filtro').dispatchEvent(new Event('change'));
        
        alert(`✅ Carga masiva completada con éxito (${uploadedWithIds.length} clientes).`);
        uploadStatus.textContent = "";

    } catch (error) {
        console.error("❌ Error al subir la base:", error);
        if (error.message === "TIMEOUT_FIREBASE" || String(error).includes("resource-exhausted")) {
            uploadStatus.textContent = "Error: Límite diario de Firebase alcanzado.";
            alert("⚠️ BLOQUEO DE FIREBASE:\nHas superado el límite de operaciones gratuitas por día.\n\nEl sistema detuvo la carga para evitar fallos. El saldo se reinicia a la medianoche.");
        } else {
            uploadStatus.textContent = "Error inesperado al subir la base.";
            alert("⚠️ Ocurrió un error inesperado al subir la base. Revisa la consola (F12) para más detalles.");
        }
    }
}

document.getElementById('btn-confirm-base').addEventListener('click', finalizeBaseUpload);
document.getElementById('btn-cancel-base').addEventListener('click', () => {
    document.getElementById('base-report-modal').classList.add('hidden');
    tempNewRecords = [];
    uploadStatus.textContent = "Carga cancelada por el administrador.";
});

// =========================================================
// 7.2 OPCIÓN 2: DIRECTORIO TELEFÓNICO E IMPORTES
// =========================================================
const btnTelefonos = document.getElementById('btn-process-telefonos');
if (btnTelefonos) {
    btnTelefonos.addEventListener('click', async () => {
        const file = document.getElementById('excel-telefonos').files[0];
        const mesTrabajo = document.getElementById('upload-mes').value;
        if (!file || !mesTrabajo) return alert("Selecciona el mes destino y el archivo 'otras ordenes.xls'.");

        uploadStatus.textContent = "Extrayendo números de teléfono e importes ⏳...";
        try {
            const targetClients = database.filter(d => d.tab_type === activeTab && d.mes_anio === mesTrabajo);
            const recordsToUpdate = await enrichClientDataActivos(file, targetClients);

            const ops = recordsToUpdate
                .filter(c => c.firebaseId)
                .map(c => {
                    const data = { telefono: c.telefono, auto: c.auto, vin: c.vin };
                    if (c.importe) data.importe = c.importe;
                    return { id: c.firebaseId, data };
                });

            if (ops.length > 0) {
                await commitBatchInChunks(ops);
                // Actualización directa en RAM (0 lecturas a Firebase)
                ops.forEach(op => {
                    const orig = database.find(d => d.firebaseId === op.id);
                    if (orig) Object.assign(orig, op.data);
                });
                renderTable();
                uploadStatus.textContent = `Directorio actualizado (${ops.length} clientes) ✅`;
            } else {
                uploadStatus.textContent = "Sin cambios nuevos para ese mes.";
            }
        } catch (err) { console.error(err); uploadStatus.textContent = "Error al actualizar directorio."; }
    });
}

// =========================================================
// 7.3 OPCIÓN 3: SEPARACIÓN DE PROACTIVO Y PURGA DE CORTESÍAS (2 ASESORES)
// =========================================================
document.getElementById('btn-process-asesores').addEventListener('click', async () => {
    const fileAsesor1 = document.getElementById('excel-asesor-1')?.files[0];
    const fileAsesor2 = document.getElementById('excel-asesor-2')?.files[0];
    const files = [fileAsesor1, fileAsesor2].filter(Boolean);
    const mesTrabajo = document.getElementById('upload-mes').value;
    if (files.length === 0 || !mesTrabajo) return alert("Selecciona el mes destino y adjunta al menos 1 archivo de asesor.");

    uploadStatus.textContent = `Cruzando ${files.length} reporte(s) de asesores y purgando... ⏳`;
    try {
        const targetClients = database.filter(d => d.tab_type === activeTab && d.mes_anio === mesTrabajo);
        const result = await crossReferenceServicesActivos(files, targetClients);
        // Solo guardamos en tempSafeDatabase los verificados con cambio real (ahorra escrituras en Firebase)
        tempSafeDatabase = [...result.verified];
        tempPendingPurge = result.pendingPurge;

        if (tempPendingPurge.length > 0) {
            let reportHtml = '';
            tempPendingPurge.forEach((c, index) => {
                reportHtml += `<label class="purge-item"><input type="checkbox" class="purge-checkbox" data-index="${index}" checked><div><strong>${c.cliente} (${c.orden})</strong><br><span style="color:#6e655c;">${c.motivos_eliminacion}</span></div></label>`;
            });
            document.getElementById('report-list').innerHTML = reportHtml;
            document.getElementById('purge-counter').textContent = `${tempPendingPurge.length} seleccionados`;
            document.querySelectorAll('.purge-checkbox').forEach(chk => chk.addEventListener('change', () => {
                document.getElementById('purge-counter').textContent = `${document.querySelectorAll('.purge-checkbox:checked').length} seleccionados`;
            }));
            document.getElementById('report-modal').classList.remove('hidden');
        } else {
            const ops = tempSafeDatabase
                .filter(c => c.firebaseId)
                .map(c => {
                    const data = { ultimo_servicio: c.ultimo_servicio, contactado: c.contactado };
                    if (c.servicio_proactivo) data.servicio_proactivo = c.servicio_proactivo;
                    return { id: c.firebaseId, data };
                });
            if (ops.length > 0) {
                await commitBatchInChunks(ops);
                // Actualización directa en RAM (0 lecturas a Firebase)
                ops.forEach(op => {
                    const orig = database.find(d => d.firebaseId === op.id);
                    if (orig) Object.assign(orig, op.data);
                });
            }
            renderTable();
            uploadStatus.textContent = `✅ Asesores cruzados (${ops.length} kilometrajes actualizados).`;
        }
    } catch (err) { console.error(err); uploadStatus.textContent = "Error al filtrar asesores."; }
});

document.getElementById('btn-confirm-purge').addEventListener('click', async () => {
    uploadStatus.textContent = "Actualizando base de datos ☁️...";
    try {
        const ops = [];
        document.querySelectorAll('.purge-checkbox').forEach((chk, index) => {
            const client = tempPendingPurge[index];
            if (chk.checked && client.firebaseId) {
                ops.push({ id: client.firebaseId, data: { tab_type: 'papelera', old_tab: activeTab } });
            }
        });
        tempSafeDatabase.forEach(client => {
            if (client.firebaseId) {
                const data = { ultimo_servicio: client.ultimo_servicio, contactado: client.contactado };
                if (client.servicio_proactivo) data.servicio_proactivo = client.servicio_proactivo;
                ops.push({ id: client.firebaseId, data });
            }
        });

        if (ops.length > 0) {
            await commitBatchInChunks(ops);
            // Actualización directa en RAM (0 lecturas a Firebase)
            ops.forEach(op => {
                const orig = database.find(d => d.firebaseId === op.id);
                if (orig) Object.assign(orig, op.data);
            });
        }
        document.getElementById('report-modal').classList.add('hidden');
        renderTable();
        uploadStatus.textContent = `✅ Purga y actualización aplicadas (${ops.length} cambios).`;
    } catch (err) { console.error(err); uploadStatus.textContent = "Error al confirmar purga."; }
});

document.getElementById('btn-cancel-report').addEventListener('click', () => {
    document.getElementById('report-modal').classList.add('hidden');
});

// =========================================================
// 7.4 OPCIÓN 4: CITAS EFECTIVAS (CRUCE FACTURAS + 2 ASESORES EN TODAS LAS BASES)
// =========================================================
const btnEfectivas = document.getElementById('btn-process-efectivas');
if (btnEfectivas) {
    btnEfectivas.addEventListener('click', async () => {
        const fileFacturas = document.getElementById('excel-facturas')?.files[0];
        const fileAsesor1 = document.getElementById('excel-efectivas-1')?.files[0];
        const fileAsesor2 = document.getElementById('excel-efectivas-2')?.files[0];
        const filesAsesores = [fileAsesor1, fileAsesor2].filter(Boolean);
        const mesTrabajo = document.getElementById('upload-mes').value;

        if (!fileFacturas || filesAsesores.length === 0 || !mesTrabajo) {
            return alert("Debes seleccionar el mes destino, subir Facturas (VIN) y al menos 1 reporte de Asesor.");
        }

        uploadStatus.textContent = `Analizando Facturas y ${filesAsesores.length} reporte(s) en todas las bases... ⏳`;
        try {
            // Cruza automáticamente Activos, Primer Servicio y Rezagados del Mes destino + toda la Base Inactivos
            const targetClients = database.filter(d => {
                if (!d || d.tab_type === 'papelera') return false;
                if (d.tab_type === 'inactivos') return true;
                if (esClienteRezagado(d)) return d.mes_anio === mesTrabajo;
                return (d.tab_type === 'activos' || d.tab_type === 'primer') && d.mes_anio === mesTrabajo;
            });

            const resultUpdates = await markEffectiveAppointments(fileFacturas, filesAsesores, targetClients, mesTrabajo);

            if (resultUpdates.length > 0) {
                const ops = resultUpdates.map(u => {
                    const data = {
                        servicio_realizado: u.servicio_realizado,
                        fecha_factura_efectiva: u.fecha_factura_efectiva,
                        contactado: u.contactado
                    };
                    if (u.limpiarProactivo) {
                        data.servicio_proactivo = null;
                        data.orden_proactivo = null;
                        data.fecha_proactivo = null;
                        data.asesor_proactivo = null;
                    }
                    return { id: u.firebaseId, data };
                });
                await commitBatchInChunks(ops);

                // Actualización directa en RAM (0 lecturas a Firebase)
                ops.forEach(op => {
                    const orig = database.find(d => d.firebaseId === op.id);
                    if (orig) Object.assign(orig, op.data);
                });
                renderTable();

                const conteo = { activos: 0, primer: 0, rezagados: 0, inactivos: 0 };
                resultUpdates.forEach(u => {
                    if (u.seccion && conteo[u.seccion] !== undefined) conteo[u.seccion]++;
                });

                uploadStatus.textContent = `✅ Citas efectivas actualizadas (${resultUpdates.length} en total).`;
                alert(
                    `✅ ¡ÉXITO! Se marcaron ${resultUpdates.length} servicios nuevos (${formatMesCorto(mesTrabajo)} + Inactivos):\n\n` +
                    `• Base Activos: ${conteo.activos}\n` +
                    `• Primer Servicio: ${conteo.primer}\n` +
                    `• Base Rezagados: ${conteo.rezagados}\n` +
                    `• Base Inactivos: ${conteo.inactivos}`
                );
            } else {
                alert("⚠️ No se encontraron nuevas coincidencias para Citas en ninguna base.");
                uploadStatus.textContent = "";
            }
        } catch (err) { console.error(err); uploadStatus.textContent = "Error al procesar el Cruce Taller."; }
    });
}

// =========================================================
// 7.5 OPCIÓN 5: LIMPIAR MES (RESPALDO SEGURO EN BÓVEDA)
// =========================================================
const btnClearSmart = document.getElementById('btn-clear-data-smart');
if (btnClearSmart) {
    btnClearSmart.addEventListener('click', async () => {
        const mesTrabajo = document.getElementById('upload-mes').value;
        if (!mesTrabajo) return alert("Primero selecciona el 'Mes destino' en la parte superior del panel.");

        const targetTab = activeTab === 'papelera' ? papeleraSubTab : activeTab;
        const registrosABorrar = database.filter(d => 
            (d.tab_type === targetTab && d.mes_anio === mesTrabajo) || 
            (d.tab_type === 'papelera' && d.old_tab === targetTab && d.mes_anio === mesTrabajo)
        );

        if (registrosABorrar.length === 0) return alert(`No hay registros para purgar.`);
        if (prompt("⚠️ ZONA DE PELIGRO ⚠️\nIngresa la clave de autorización para purgar:") !== "1825") return alert("Clave incorrecta.");
        if (!confirm(`⚠️ Estás a punto de ELIMINAR ${registrosABorrar.length} clientes. ¿Seguro de continuar?`)) return;

        uploadStatus.textContent = `Moviendo ${registrosABorrar.length} registros a la Bóveda... ⏳`;
        try {
            const hoy = new Date();
            const caducidad = new Date(hoy); caducidad.setDate(caducidad.getDate() + 30);
            let currentBatch = writeBatch(db); let operationCount = 0; let batchPromises = [];

            registrosABorrar.forEach((client) => {
                if (client.firebaseId) {
                    const backupRef = doc(collection(db, "respaldo_emergencia"), client.firebaseId);
                    currentBatch.set(backupRef, { ...client, fecha_ingreso_boveda: hoy.toISOString(), fecha_caducidad: caducidad.toISOString() });
                    const mainRef = doc(db, "clientes", client.firebaseId);
                    currentBatch.delete(mainRef);
                    operationCount += 2; 

                    if (operationCount >= 400) {
                        batchPromises.push(currentBatch.commit());
                        currentBatch = writeBatch(db); operationCount = 0;
                    }
                }
            });
            if (operationCount > 0) batchPromises.push(currentBatch.commit());
            await Promise.all(batchPromises);

            // Actualización directa en RAM (0 lecturas a Firebase)
            const deletedIds = new Set(registrosABorrar.map(c => c.firebaseId).filter(Boolean));
            for (let idx = database.length - 1; idx >= 0; idx--) {
                if (deletedIds.has(database[idx].firebaseId)) {
                    database.splice(idx, 1);
                }
            }
            renderTable();
            alert(`✅ Limpieza Exitosa (${deletedIds.size} registros enviados a la Bóveda).`); uploadStatus.textContent = "";
        } catch (error) { console.error(error); uploadStatus.textContent = "Error al limpiar la nube."; }
    });
}

// =========================================================
// 7.6 OPCIÓN 6: CONFIRMA PREPIKING (SOLO MO DE MANTENIMIENTO + *)
// =========================================================
const btnPrepiking = document.getElementById('btn-process-prepiking');
if (btnPrepiking) {
    btnPrepiking.addEventListener('click', async () => {
        const file = document.getElementById('excel-prepiking').files[0];
        if (!file) return alert("Adjunta el reporte de citas (repcitasdet.xls).");

        uploadStatus.textContent = "Cruzando VINs con MO DE MANTENIMIENTO... ⏳";
        try {
            const { updates, totalVinsExcel } = await confirmPrepikingAppointments(file, database);

            if (updates.length > 0) {
                const ops = updates.map(u => ({ id: u.firebaseId, data: u.data }));
                await commitBatchInChunks(ops);

                // Actualización directa en RAM (0 lecturas a Firebase)
                updates.forEach(u => Object.assign(u.client, u.data));
                renderTable();

                const nuevas = updates.filter(u => !u.esReprogramacion).length;
                const reprogs = updates.filter(u => u.esReprogramacion).length;
                uploadStatus.textContent = `✅ Prepiking: ${nuevas} citas nuevas · ${reprogs} reprogramaciones (*).`;
                alert(`✅ ¡Prepiking Confirmado (Solo MO DE MANTENIMIENTO)!\n\nVINs válidos leídos del Excel: ${totalVinsExcel}\n• Citas nuevas confirmadas: ${nuevas}\n• Reprogramaciones detectadas (*): ${reprogs}`);
            } else {
                uploadStatus.textContent = "No se encontraron citas nuevas ni reprogramaciones.";
                alert(`Se leyeron ${totalVinsExcel} VINs de MO DE MANTENIMIENTO, pero no hubo cambios nuevos por aplicar.`);
            }
        } catch (err) {
            console.error(err);
            uploadStatus.textContent = "Error al procesar Confirma Prepiking.";
        }
    });
}
//#endregion

//#region SECCIÓN 8: MOTOR DE MATEMÁTICA Y DIBUJO DE TABLA

// =========================================================
// 8.1 UTILIDADES DE FECHAS, REZAGADOS Y NIVELACIÓN
// =========================================================
function getMesAnteriorStr(mesAnio) {
    if (!mesAnio || !mesAnio.includes('-')) return '';
    const [y, m] = mesAnio.split('-').map(Number);
    const d = new Date(y, m - 2, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function esClienteRezagado(d) {
    return Boolean(d && (d.es_rezagado || d.contactado === 'DEMORADO'));
}

// Incluye tanto "Pendientes de Cita" como "Citados Pendientes" que no asistieron
function esPendienteParaRezagado(d) {
    return (
        (d.tab_type === 'activos' || d.tab_type === 'primer') &&
        !esClienteRezagado(d) &&
        d.contactado !== 'CITA_EFECTIVA' &&
        d.contactado !== 'PROACTIVO' &&
        d.contactado !== 'PROACTIVO_CONFIRMADO' &&
        d.contactado !== 'PERDIDO'
    );
}

// Calcula la fecha exacta de contacto para cualquier paso (con regla domingo -> lunes)
function getContactDateForStep(client, step) {
    if (!client) return null;

    // Base Inactivos: 8 contactos cada 15 días (+15 a +120) desde fecha_ingreso_inactivo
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

    if (!client.proximo_servicio || client.proximo_servicio === "Sin Fecha") return null;
    const p = String(client.proximo_servicio).split('/');
    if (p.length !== 3) return null;
    const targetDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));

    if (esClienteRezagado(client)) {
        const diasSumar = [7, 15, 25];
        const daysToAdd = (step >= 0 && step < diasSumar.length) ? diasSumar[step] : 25;
        targetDate.setDate(targetDate.getDate() + daysToAdd);
    } else {
        const diasRestar = [45, 30, 21, 15, 11, 3, 0];
        const daysToSub = (step >= 0 && step < diasRestar.length) ? diasRestar[step] : 0;
        targetDate.setDate(targetDate.getDate() - daysToSub);
    }

    // Si cae en domingo (0), se recorre al lunes (+1 día)
    if (targetDate.getDay() === 0) {
        targetDate.setDate(targetDate.getDate() + 1);
    }

    targetDate.setHours(0, 0, 0, 0);
    return targetDate;
}

// Opción B: Busca si un cliente atrasado tiene un paso futuro/hoy al cual nivelarlo.
function buscarPasoNiveladoHoy(client, hoyTime) {
    if (!client || client.tab_type === 'papelera') return null;
    if (
        client.agendo === 'SI' ||
        client.contactado === 'CITA_EFECTIVA' ||
        client.contactado === 'PROACTIVO' ||
        client.contactado === 'PROACTIVO_CONFIRMADO' ||
        client.contactado === 'PERDIDO'
    ) {
        return null;
    }

    const esRez = esClienteRezagado(client);
    const maxStep = esRez ? 2 : (client.tab_type === 'inactivos' ? 7 : 6);
    const currentStep = client.paso_actual || 0;
    if (currentStep > maxStep) return null;

    const currentDate = getContactDateForStep(client, currentStep);
    if (!currentDate || currentDate.getTime() >= hoyTime) return null;

    for (let s = currentStep + 1; s <= maxStep; s++) {
        const candidateDate = getContactDateForStep(client, s);
        if (candidateDate && candidateDate.getTime() >= hoyTime) {
            return { currentStep, newStep: s, newDate: candidateDate };
        }
    }
    return null;
}

function calculateNextContact(client) {
    const targetDate = getContactDateForStep(client, client.paso_actual || 0);
    if (!targetDate) return { dateObj: null, text: 'N/D', isOverdue: false };

    const dd = String(targetDate.getDate()).padStart(2, '0');
    const mm = String(targetDate.getMonth() + 1).padStart(2, '0');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return { dateObj: targetDate, text: `${dd}/${mm}/${targetDate.getFullYear()}`, isOverdue: targetDate <= today };
}

// =========================================================
// 8.2 BOTONES DINÁMICOS DE ENCABEZADO (REZAGADOS, NIVELAR, VENTAS)
// =========================================================
function renderBulkRezagadosButton(effectiveAdmin, mesActual) {
    let btnBulk = document.getElementById('btn-bulk-rezagados');
    const titleEl = document.getElementById('table-title');
    if (!titleEl) return;

    const today = new Date();
    const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

    let mesOrigen = '';
    if (activeTab === 'rezagados') {
        mesOrigen = getMesAnteriorStr(mesActual);
    } else if ((activeTab === 'activos' || activeTab === 'primer') && mesActual !== currentMonthStr) {
        mesOrigen = mesActual;
    }

    const candidatos = (effectiveAdmin && mesOrigen)
        ? database.filter(d => d.mes_anio === mesOrigen && esPendienteParaRezagado(d))
        : [];

    if (candidatos.length === 0) {
        if (btnBulk) btnBulk.remove();
        return;
    }

    if (!btnBulk) {
        btnBulk = document.createElement('button');
        btnBulk.id = 'btn-bulk-rezagados';
        btnBulk.type = 'button';
        btnBulk.className = 'btn-corp-outline';
        btnBulk.style.cssText = 'color:#722227; border-color:#722227; font-size:11px; padding:5px 12px; margin-left:12px; font-weight:700; vertical-align:middle;';
        titleEl.insertAdjacentElement('afterend', btnBulk);
    }

    const mesDestino = activeTab === 'rezagados' ? mesActual : currentMonthStr;
    btnBulk.textContent = `⚡ Pasar Pendientes y Citados de ${formatMesCorto(mesOrigen)} a Rezagados (${candidatos.length})`;
    btnBulk.onclick = () => window.moveMonthToDemorados(mesOrigen, mesDestino);
}

function renderNivelarCarteraButton(effectiveAdmin) {
    let btnNivelar = document.getElementById('btn-nivelar-cartera');
    const titleEl = document.getElementById('table-title');
    if (!titleEl) return;

    if (!effectiveAdmin || activeTab === 'papelera' || activeTab === 'kpis') {
        if (btnNivelar) btnNivelar.remove();
        return;
    }

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const hoyTime = hoy.getTime();

    const totalNivelables = database.reduce((acc, c) => acc + (buscarPasoNiveladoHoy(c, hoyTime) ? 1 : 0), 0);

    if (totalNivelables === 0) {
        if (btnNivelar) btnNivelar.remove();
        return;
    }

    if (!btnNivelar) {
        btnNivelar = document.createElement('button');
        btnNivelar.id = 'btn-nivelar-cartera';
        btnNivelar.type = 'button';
        btnNivelar.className = 'btn-corp-outline';
        btnNivelar.style.cssText = 'color:#231f1c; border-color:#231f1c; font-size:11px; padding:5px 12px; margin-left:10px; font-weight:700; vertical-align:middle;';
        const anchor = document.getElementById('btn-bulk-rezagados') || titleEl;
        anchor.insertAdjacentElement('afterend', btnNivelar);
    }

    btnNivelar.textContent = `📅 Nivelar Cartera al Día (${totalNivelables})`;
    btnNivelar.onclick = () => window.nivelarCarteraAlDia();
}

function renderExportPrimerVentasButton(mesActual) {
    let btnExport = document.getElementById('btn-export-primer-ventas');
    const titleEl = document.getElementById('table-title');
    if (!titleEl) return;

    const debeMostrarse = !isAllMode && activeTab === 'primer' && currentFilter === 'reactivos';
    if (!debeMostrarse) {
        if (btnExport) btnExport.remove();
        return;
    }

    const pendientes = database.filter(d =>
        d.tab_type === 'primer' &&
        d.mes_anio === mesActual &&
        !esClienteRezagado(d) &&
        d.agendo !== 'SI' &&
        d.contactado !== 'CITA_EFECTIVA' &&
        d.contactado !== 'PROACTIVO' &&
        d.contactado !== 'PROACTIVO_CONFIRMADO' &&
        d.contactado !== 'PERDIDO'
    );

    if (pendientes.length === 0) {
        if (btnExport) btnExport.remove();
        return;
    }

    if (!btnExport) {
        btnExport = document.createElement('button');
        btnExport.id = 'btn-export-primer-ventas';
        btnExport.type = 'button';
        btnExport.className = 'btn-corp-outline';
        btnExport.style.cssText = 'color:#547a53; border-color:#547a53; font-size:11px; padding:5px 12px; margin-left:10px; font-weight:700; vertical-align:middle;';
        const anchor = document.getElementById('btn-nivelar-cartera') || document.getElementById('btn-bulk-rezagados') || titleEl;
        anchor.insertAdjacentElement('afterend', btnExport);
    }

    btnExport.textContent = `📊 Exportar Excel a Ventas (${pendientes.length})`;
    btnExport.onclick = () => window.exportPrimerServicioVentas(mesActual);
}

// =========================================================
// 8.3 PANEL LATERAL DERECHO: OBJETIVO DE HOY + NO CONTACTADOS (DÍA HÁBIL ANTERIOR)
// =========================================================
function getDiaHabilAnterior(hoy) {
    const ayer = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
    // Si ayer fue domingo (0), se toma el sábado inmediato anterior
    if (ayer.getDay() === 0) {
        ayer.setDate(ayer.getDate() - 1);
    }
    ayer.setHours(0, 0, 0, 0);
    return ayer;
}

function renderDailyGoalSidebar() {
    const listEl = document.getElementById('daily-goal-list');
    const countEl = document.getElementById('daily-goal-count');
    const missedListEl = document.getElementById('missed-goal-list');
    const missedCountEl = document.getElementById('missed-goal-count');
    const missedSubEl = document.getElementById('missed-goal-sub');
    if (!listEl || !countEl) return;

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const hoyTime = hoy.getTime();

    const ayerHabil = getDiaHabilAnterior(hoy);
    const ayerTime = ayerHabil.getTime();
    const diasCortos = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const ayerLabel = `${diasCortos[ayerHabil.getDay()]} ${String(ayerHabil.getDate()).padStart(2, '0')}/${String(ayerHabil.getMonth() + 1).padStart(2, '0')}`;
    if (missedSubEl) {
        missedSubEl.textContent = `Pendientes del ${ayerLabel} que no se contactaron. Clic para gestionar.`;
    }

    const gruposHoy = { rezagados: [], activos: [], primer: [], inactivos: [] };
    const gruposAyer = { rezagados: [], activos: [], primer: [], inactivos: [] };

    database.forEach((client, realIndex) => {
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

        const esRez = esClienteRezagado(client);
        if (esRez && (client.paso_actual || 0) >= 3) return;
        if (client.tab_type === 'inactivos' && (client.paso_actual || 0) >= 8) return;

        const next = calculateNextContact(client);
        if (!next.dateObj) return;

        const nextTime = next.dateObj.getTime();
        let targetGrupos = null;
        if (nextTime === hoyTime) targetGrupos = gruposHoy;
        else if (nextTime === ayerTime) targetGrupos = gruposAyer;

        if (targetGrupos) {
            if (esRez) targetGrupos.rezagados.push({ client, realIndex, esRez: true });
            else if (client.tab_type === 'primer') targetGrupos.primer.push({ client, realIndex, esRez: false });
            else if (client.tab_type === 'inactivos') targetGrupos.inactivos.push({ client, realIndex, esRez: false });
            else targetGrupos.activos.push({ client, realIndex, esRez: false });
        }
    });

    const renderGroup = (title, items, tagText, totalPasos, isPriority = false, isMissed = false) => {
        if (items.length === 0) return '';
        items.sort((a, b) => String(a.client.cliente || '').localeCompare(String(b.client.cliente || '')));
        const itemClass = isPriority ? 'is-priority' : (isMissed ? 'is-missed' : '');
        const tagClass = (isPriority || isMissed) ? 'priority' : '';
        return `
            <div style="font-size:10px; font-weight:800; letter-spacing:0.6px; color:${(isPriority || isMissed) ? '#722227' : 'var(--am-muted)'}; margin:6px 0 2px 2px; display:flex; justify-content:space-between;">
                <span>${title}</span>
                <span>(${items.length})</span>
            </div>
            ${items.map(({ client, realIndex }) => {
                const pasoActual = Math.min((client.paso_actual || 0) + 1, totalPasos);
                return `
                    <button type="button" class="daily-goal-item ${itemClass}" onclick="window.openModal(${realIndex})">
                        <div class="dg-top">
                            <span class="dg-tag ${tagClass}">${tagText}</span>
                            <span class="dg-step">Paso ${pasoActual}/${totalPasos}</span>
                        </div>
                        <div class="dg-name">${client.cliente || 'Sin Nombre'}</div>
                        <div class="dg-meta">
                            <span>${client.telefono || 'Pendiente'}</span>
                            <span>${client.orden || 'N/D'}</span>
                        </div>
                    </button>
                `;
            }).join('')}
        `;
    };

    // 1. Panel Objetivo de Hoy
    const totalHoy = gruposHoy.rezagados.length + gruposHoy.activos.length + gruposHoy.primer.length + gruposHoy.inactivos.length;
    countEl.textContent = totalHoy;

    if (totalHoy === 0) {
        listEl.innerHTML = `<div class="daily-goal-empty">¡Objetivo de hoy al día! ✅<br><span style="font-weight:400; color:var(--am-muted);">No quedan contactos pendientes con fecha de hoy.</span></div>`;
    } else {
        listEl.innerHTML =
            renderGroup('PRIORIDAD · REZAGADOS', gruposHoy.rezagados, 'PRIORIDAD', 3, true, false) +
            renderGroup('BASE ACTIVOS', gruposHoy.activos, 'ACTIVOS', 6, false, false) +
            renderGroup('PRIMER SERVICIO', gruposHoy.primer, '1ER SERV.', 6, false, false) +
            renderGroup('BASE INACTIVOS', gruposHoy.inactivos, 'INACTIVO', 8, false, false);
    }

    // 2. Panel No Contactados (Día Hábil Anterior)
    if (missedListEl && missedCountEl) {
        const totalAyer = gruposAyer.rezagados.length + gruposAyer.activos.length + gruposAyer.primer.length + gruposAyer.inactivos.length;
        missedCountEl.textContent = totalAyer;
        missedCountEl.classList.toggle('is-zero', totalAyer === 0);

        if (totalAyer === 0) {
            missedListEl.innerHTML = `<div class="daily-goal-empty">¡Sin rezago del ${ayerLabel}! ✅<br><span style="font-weight:400; color:var(--am-muted);">Se completaron todos los contactos del día hábil anterior.</span></div>`;
        } else {
            missedListEl.innerHTML =
                renderGroup('PRIORIDAD · REZAGADOS', gruposAyer.rezagados, 'PRIORIDAD', 3, true, true) +
                renderGroup('BASE ACTIVOS', gruposAyer.activos, 'ACTIVOS', 6, false, true) +
                renderGroup('PRIMER SERVICIO', gruposAyer.primer, '1ER SERV.', 6, false, true) +
                renderGroup('BASE INACTIVOS', gruposAyer.inactivos, 'INACTIVO', 8, false, true);
        }
    }
}

// =========================================================
// 8.4 MOTOR PRINCIPAL DE DIBUJO DE TABLA (RENDER TABLE)
// =========================================================
function renderTable() {
    const effectiveAdmin = adminMode && !isAllMode;

    const tabPapelera = document.getElementById('tab-papelera');
    const tabKpis = document.getElementById('tab-kpis');
    const kpiSection = document.getElementById('kpi-admin-section');
    const tableSection = document.querySelector('.table-section');

    if (tabPapelera) tabPapelera.classList.toggle('hidden', !effectiveAdmin);
    if (tabKpis) tabKpis.classList.toggle('hidden', !effectiveAdmin);

    if (!effectiveAdmin && (activeTab === 'papelera' || activeTab === 'kpis')) {
        activeTab = 'activos';
        document.querySelectorAll('.tabs-container .tab-btn').forEach(b => b.classList.remove('active'));
        const activosBtn = document.querySelector('.tabs-container .tab-btn[data-target="activos"]');
        if (activosBtn) activosBtn.classList.add('active');
        document.getElementById('table-title').textContent = "Directorio de Clientes";
        document.getElementById('stats-panel').classList.remove('hidden');
        document.getElementById('view-filters').classList.remove('hidden');
        document.getElementById('papelera-filters').classList.add('hidden');
    }

    // Vista exclusiva de KPIs Directivos (solo Admin)
    if (effectiveAdmin && activeTab === 'kpis') {
        document.getElementById('upload-panel').classList.add('hidden');
        if (tableSection) tableSection.classList.add('hidden');
        if (kpiSection) kpiSection.classList.remove('hidden');
        renderKpiAdminDashboard(database, inputMesFiltro.value);
        renderDailyGoalSidebar();
        return;
    } else {
        if (kpiSection) kpiSection.classList.add('hidden');
        if (tableSection) tableSection.classList.remove('hidden');
    }

    const btnFilterProactivos = document.getElementById('filter-proactivos');
    if (btnFilterProactivos) {
        btnFilterProactivos.classList.toggle('hidden', activeTab === 'rezagados' || activeTab === 'inactivos');
    }

    const panelTitle = document.getElementById('title-upload-base');
    const panelDesc = document.getElementById('desc-upload-base');
    const panelOp1 = document.getElementById('excel-upload')?.closest('.admin-card');
    const panelOp2 = document.getElementById('panel-opcion-2');
    const panelOp3 = document.getElementById('panel-opcion-3');
    const panelOp4 = document.getElementById('panel-opcion-4');
    const panelOp5 = document.getElementById('panel-opcion-5');
    const panelOp6 = document.getElementById('panel-opcion-6');
    const btnProcess = document.getElementById('btn-process-excel');

    if (activeTab === 'papelera' || !effectiveAdmin) {
        document.getElementById('upload-panel').classList.add('hidden');
    } else if (effectiveAdmin && activeTab === 'rezagados') {
        document.getElementById('upload-panel').classList.remove('hidden');
        if (panelOp1) panelOp1.classList.add('hidden');
        if (panelOp2) panelOp2.classList.add('hidden');
        if (panelOp3) panelOp3.classList.add('hidden');
        if (panelOp5) panelOp5.classList.add('hidden');
        if (panelOp4) panelOp4.classList.remove('hidden');
        if (panelOp6) panelOp6.classList.remove('hidden');
    } else if (effectiveAdmin && (activeTab === 'activos' || activeTab === 'primer' || activeTab === 'inactivos')) {
        document.getElementById('upload-panel').classList.remove('hidden');
        if (panelOp1) panelOp1.classList.remove('hidden');
        if (panelOp5) panelOp5.classList.remove('hidden');
        if (panelTitle && panelDesc) {
            if (activeTab === 'primer') {
                panelTitle.textContent = "Carga de ventas";
                panelDesc.textContent = "Calcula 6 meses desde fecha de entrega";
                if (btnProcess) btnProcess.textContent = "Procesar";
                if (panelOp2) panelOp2.classList.add('hidden');
                if (panelOp3) panelOp3.classList.add('hidden');
                if (panelOp4) panelOp4.classList.remove('hidden');
                if (panelOp6) panelOp6.classList.remove('hidden');
            } else if (activeTab === 'inactivos') {
                panelTitle.textContent = "Filtro histórico";
                panelDesc.textContent = "Descarga Excel (1 a 3 años, sin nube)";
                if (btnProcess) btnProcess.textContent = "Descargar Excel";
                if (panelOp2) panelOp2.classList.add('hidden');
                if (panelOp3) panelOp3.classList.add('hidden');
                if (panelOp4) panelOp4.classList.remove('hidden');
                if (panelOp6) panelOp6.classList.remove('hidden');
            } else {
                panelTitle.textContent = "Carga de base";
                panelDesc.textContent = "Filtra a 6 meses y detecta proactivos";
                if (btnProcess) btnProcess.textContent = "Procesar";
                if (panelOp2) panelOp2.classList.remove('hidden');
                if (panelOp3) panelOp3.classList.remove('hidden');
                if (panelOp4) panelOp4.classList.remove('hidden');
                if (panelOp6) panelOp6.classList.remove('hidden');
            }
        }
    }

    const mesActual = inputMesFiltro.value;
    const allMonths = (isAllMode && activeTab !== 'inactivos') ? getAllModeMonths() : [mesActual];
    const matchMes = (d) => allMonths.includes(d.mes_anio);

    renderBulkRezagadosButton(effectiveAdmin, mesActual);
    renderNivelarCarteraButton(effectiveAdmin);
    renderExportPrimerVentasButton(mesActual);

    const badgeAll = document.getElementById('all-months-badge');
    if (isAllMode && badgeAll) {
        badgeAll.textContent = allMonths.map(formatMesCorto).join(' · ');
    }

    // SEPARACIÓN ESTRICTA: Inactivos NO se filtra por mes (cruza meses de forma continua)
    let baseData = [];
    if (activeTab === 'papelera') {
        baseData = database.filter(d => d.tab_type === 'papelera' && d.old_tab === papeleraSubTab);
    } else if (activeTab === 'inactivos') {
        baseData = database.filter(d => d.tab_type === 'inactivos');
    } else if (activeTab === 'rezagados') {
        baseData = database.filter(d => esClienteRezagado(d) && matchMes(d));
    } else {
        baseData = database.filter(d =>
            d.tab_type === activeTab &&
            matchMes(d) &&
            (isAllMode || !esClienteRezagado(d))
        );
    }

    const isCitadoPendiente = (d) =>
        d.agendo === 'SI' &&
        d.contactado !== 'CITA_EFECTIVA' &&
        d.contactado !== 'PROACTIVO' &&
        d.contactado !== 'PROACTIVO_CONFIRMADO' &&
        d.contactado !== 'PERDIDO';

    const isReactivoVisible = (d) => {
        if (d.contactado === 'CITA_EFECTIVA' || d.contactado === 'PROACTIVO_CONFIRMADO' || d.contactado === 'PERDIDO' || d.contactado === 'PROACTIVO' || d.agendo === 'SI') {
            return false;
        }
        if (esClienteRezagado(d)) {
            if (activeTab === 'rezagados') return true;
            return isAllMode && (d.paso_actual || 0) < 3;
        }
        return true;
    };

    const hoyDate = new Date();
    const hoyISO = `${hoyDate.getFullYear()}-${String(hoyDate.getMonth() + 1).padStart(2, '0')}-${String(hoyDate.getDate()).padStart(2, '0')}`;

    // GLOBO ROJO DE NOTIFICACIÓN EN "4. Citados Pendientes de Asistir"
    const citadosVencidosCount = baseData.filter(d => isCitadoPendiente(d) && d.fecha_cita && d.fecha_cita < hoyISO).length;
    const btnAgendadosEl = document.getElementById('filter-agendados');
    if (btnAgendadosEl) {
        btnAgendadosEl.innerHTML = citadosVencidosCount > 0
            ? `4. Citados Pendientes de Asistir <span class="notif-badge" title="${citadosVencidosCount} cita(s) vencida(s) sin asistir">${citadosVencidosCount}</span>`
            : `4. Citados Pendientes de Asistir`;
    }

    if (activeTab !== 'papelera') {
        const totalAsignados = baseData.length;
        const totalReactivos = baseData.filter(isReactivoVisible).length;
        const totalAgendados = baseData.filter(isCitadoPendiente).length;
        const totalEfectivas = baseData.filter(d => d.contactado === 'CITA_EFECTIVA').length;
        const totalProactivos = (activeTab === 'rezagados' || activeTab === 'inactivos')
            ? 0
            : baseData.filter(d => d.contactado === 'PROACTIVO' || d.contactado === 'PROACTIVO_CONFIRMADO').length;
        const totalPerdidos = baseData.filter(d => d.contactado === 'PERDIDO').length;

        const statTotalLabel = document.getElementById('stat-total-label');
        const statTotal = document.getElementById('stat-total');
        const metaBarWrap = document.getElementById('stat-meta-bar-wrap');
        const metaBarFill = document.getElementById('stat-meta-bar-fill');

        if (adminMode) {
            if (statTotalLabel) statTotalLabel.textContent = 'TOTAL ASIGNADOS:';
            if (statTotal) {
                statTotal.textContent = totalAsignados;
                statTotal.style.color = '';
            }
            if (metaBarWrap) metaBarWrap.classList.add('hidden');
        } else {
            const baseContactable = Math.max(0, totalAsignados - totalProactivos);
            const alcancePct = baseContactable > 0 ? Math.min(100, (totalEfectivas / baseContactable) * 100) : 0;
            const barColor = alcancePct >= 70 ? '#547a53' : (alcancePct >= 40 ? '#c98a1c' : '#722227');

            if (statTotalLabel) statTotalLabel.textContent = 'ALCANCE DE META:';
            if (statTotal) {
                statTotal.textContent = `${alcancePct.toFixed(1)}%`;
                statTotal.style.color = barColor;
            }
            if (metaBarWrap) metaBarWrap.classList.remove('hidden');
            if (metaBarFill) {
                metaBarFill.style.width = `${alcancePct.toFixed(1)}%`;
                metaBarFill.style.backgroundColor = barColor;
            }
        }

        const statReact = document.getElementById('stat-reactivos');
        if (statReact) statReact.textContent = totalReactivos;

        const statAgen = document.getElementById('stat-agendados');
        if (statAgen) statAgen.textContent = totalAgendados;

        const statEfec = document.getElementById('stat-efectivas');
        if (statEfec) statEfec.textContent = totalEfectivas;

        const statPro = document.getElementById('stat-proactivos');
        if (statPro) statPro.textContent = totalProactivos;

        const statPer = document.getElementById('stat-perdidos');
        if (statPer) statPer.textContent = totalPerdidos;
    }

    let dataToShow = [...baseData];

    if (activeTab !== 'papelera') {
        if (currentFilter === 'proactivos') {
            dataToShow = (activeTab === 'rezagados' || activeTab === 'inactivos') ? [] : dataToShow.filter(d => d.contactado === 'PROACTIVO' || d.contactado === 'PROACTIVO_CONFIRMADO');
            dataToShow.sort((a, b) => {
                const parseDate = (dStr) => { if (!dStr) return 0; const p = String(dStr).split('/'); return p.length === 3 ? new Date(p[2], p[1] - 1, p[0]).getTime() : 0; };
                return parseDate(b.fecha_proactivo) - parseDate(a.fecha_proactivo);
            });
        }
        else if (currentFilter === 'reactivos') {
            dataToShow = dataToShow.filter(isReactivoVisible);
            dataToShow.sort((a, b) => {
                const dA = calculateNextContact(a).dateObj || new Date(2100, 0, 1);
                const dB = calculateNextContact(b).dateObj || new Date(2100, 0, 1);
                const diff = dA - dB;
                if (diff !== 0) return diff;
                return (esClienteRezagado(b) ? 1 : 0) - (esClienteRezagado(a) ? 1 : 0);
            });
        }
        else if (currentFilter === 'agendados') {
            dataToShow = dataToShow.filter(isCitadoPendiente);
            dataToShow.sort((a, b) => (a.fecha_cita ? new Date(a.fecha_cita).getTime() : 0) - (b.fecha_cita ? new Date(b.fecha_cita).getTime() : 0));
        }
        else if (currentFilter === 'efectivas') {
            dataToShow = dataToShow.filter(d => d.contactado === 'CITA_EFECTIVA');
            dataToShow.sort((a, b) => {
                const parseDate = (dStr) => {
                    if (!dStr || typeof dStr !== 'string' || dStr === 'Sin Fecha') return 0;
                    const p = dStr.split('/');
                    return p.length === 3 ? new Date(parseInt(p[2]), parseInt(p[1]) - 1, parseInt(p[0])).getTime() : 0;
                };
                return parseDate(b.fecha_factura_efectiva) - parseDate(a.fecha_factura_efectiva);
            });
        }
        else if (currentFilter === 'perdidos') {
            dataToShow = dataToShow.filter(d => d.contactado === 'PERDIDO');
        }
        else if (activeTab === 'rezagados' || activeTab === 'inactivos') {
            dataToShow.sort((a, b) => (calculateNextContact(a).dateObj || new Date(2100, 0, 1)) - (calculateNextContact(b).dateObj || new Date(2100, 0, 1)));
        }
    }

    const searchTerm = document.getElementById('search-input').value.toLowerCase().trim();
    if (searchTerm !== "") {
        dataToShow = dataToShow.filter(d => String(d.orden || '').toLowerCase().includes(searchTerm) || String(d.vin || '').toLowerCase().includes(searchTerm) || String(d.cliente || '').toLowerCase().includes(searchTerm));
    }

    const thead = document.querySelector('.corp-table thead');
    let mesHeader = (isAllMode && activeTab !== 'inactivos') ? '<th class="col-mes">MES</th>' : '';
    let extraHeaders = '';
    let dynamicDateCol = '<th class="col-fecha">PRÓXIMO (6M)</th>';
    let statusHeader = '<th class="col-estatus">ESTATUS</th>';
    let actionHeader = '<th class="col-accion" style="text-align: right;">ACCIÓN</th>';

    if (activeTab === 'primer' && currentFilter !== 'efectivas' && currentFilter !== 'perdidos') {
        extraHeaders = '<th class="col-extra">VENDEDOR</th>';
    } else if (currentFilter === 'proactivos' && activeTab === 'activos') {
        extraHeaders = '<th class="col-extra">ASESOR</th>';
    }

    if (activeTab === 'inactivos' && (currentFilter === 'reactivos' || currentFilter === 'all')) {
        dynamicDateCol = '<th class="col-fecha">PRÓXIMO CONTACTO</th>';
        statusHeader = '<th class="col-estatus">CICLO INACTIVO</th>';
    } else if (currentFilter === 'proactivos') {
        if (activeTab === 'primer') { dynamicDateCol = '<th class="col-fecha" style="color:#c98a1c;">FECHA FACTURA</th>'; statusHeader = ''; actionHeader = ''; }
        else { dynamicDateCol = '<th class="col-fecha">FECHA SERVICIO</th>'; }
    } else if (currentFilter === 'reactivos' || (activeTab === 'rezagados' && currentFilter === 'all')) {
        dynamicDateCol = '<th class="col-fecha">PRÓXIMO CONTACTO</th>';
    } else if (currentFilter === 'agendados') {
        dynamicDateCol = '<th class="col-fecha">FECHA CITA</th>'; if (effectiveAdmin) extraHeaders += '<th class="col-extra">RETORNO</th>';
    } else if (currentFilter === 'efectivas') {
        dynamicDateCol = '<th class="col-fecha" style="color:#547a53;">SERVICIO REALIZADO</th>';
        statusHeader = '<th class="col-estatus" style="color:#547a53;">FECHA FACTURA</th>'; actionHeader = '';
    } else if (currentFilter === 'perdidos') {
        dynamicDateCol = '<th class="col-fecha">MOTIVO PÉRDIDA</th>'; if (!effectiveAdmin) actionHeader = '';
    }

    thead.innerHTML = `<tr>${mesHeader}<th class="col-orden">ORDEN / VIN</th><th class="col-cliente">CLIENTE</th><th class="col-tel">TELÉFONO</th>${extraHeaders}<th class="col-servicio">ÚLTIMO SERVICIO</th>${dynamicDateCol}${statusHeader}${actionHeader}</tr>`;

    if (dataToShow.length === 0) {
        tableBody.innerHTML = `<tr><td colspan="11" style="text-align:center; color:#6e655c; padding: 40px;">No hay registros en esta etapa.</td></tr>`;
        renderDailyGoalSidebar();
        return;
    }

    let html = '';
    dataToShow.forEach((d) => {
        const realIndex = database.findIndex(x => x.firebaseId === d.firebaseId);
        const esRezagado = esClienteRezagado(d);
        const colorTinto = '#722227';

        let statusTag = '';
        if (d.contactado === 'PROACTIVO') statusTag = `<span class="status-dot st-proactivo"></span>Por Confirmar`;
        else if (d.contactado === 'PROACTIVO_CONFIRMADO') statusTag = '<span class="status-dot st-efectivo"></span>Confirmado';
        else if (d.contactado === 'PERDIDO') statusTag = '<span class="status-dot st-perdido"></span>Perdido';
        else if (d.contactado === 'CITA_EFECTIVA') statusTag = '<span class="status-dot st-efectivo"></span>Cita Efectiva';
        else if (d.agendo === 'SI') statusTag = '<span class="status-dot st-agendado"></span>Citado';
        else if (esRezagado) {
            const pasoNum = Math.min((d.paso_actual || 0) + 1, 3);
            const txtRezagado = (d.paso_actual || 0) >= 3 ? 'Rezagado (3/3)' : `PRIORIDAD (${pasoNum}/3)`;
            statusTag = `<span class="status-dot" style="background:${colorTinto};"></span><span style="color:${colorTinto}; font-weight:700;">${txtRezagado}</span>`;
        }
        else if (activeTab === 'inactivos') {
            const pasoInact = Math.min((d.paso_actual || 0) + 1, 8);
            statusTag = `<span class="status-dot st-reactivo"></span>Inactivo (${pasoInact}/8)`;
        }
        else statusTag = '<span class="status-dot st-reactivo"></span>Pendiente Cita';

        let tdAction = '';
        if (actionHeader !== '') {
            let actionButtons = `<button class="btn-action-clean" onclick="window.openModal(${realIndex})">Gestionar</button>`;

            const today = new Date();
            const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
            if (effectiveAdmin && (currentFilter === 'reactivos' || currentFilter === 'agendados') && (activeTab === 'activos' || activeTab === 'primer') && mesActual !== currentMonthStr && !esRezagado) {
                actionButtons += `<br><button class="btn-corp-outline" style="color:#c98a1c; border-color:#c98a1c; font-size:10px; padding:3px 6px; margin-top:5px; width:100%;" onclick="window.moveToDemorados(${realIndex})">➡️ A Rezagados</button>`;
            }

            if (activeTab === 'papelera') actionButtons = `<button class="btn-action-clean" onclick="window.restoreClient(${realIndex})">Restaurar</button>`;
            else if (effectiveAdmin) actionButtons += `<button class="btn-action-clean" style="color:#722227; border-color:rgba(114,34,39,0.35); margin-left:8px;" onclick="window.deleteClient(${realIndex})">Eliminar</button>`;
            tdAction = `<td style="text-align:right;">${actionButtons}</td>`;
        }

        let servicioText = d.servicio_proactivo || d.ultimo_servicio || 'Por verificar';
        if (currentFilter === 'proactivos' && activeTab === 'primer') servicioText = `<span style="font-weight:600; color:var(--am-ink);">${d.servicio_realizado || 'Servicio Confirmado'}</span>`;

        let fechaColHtml = d.proximo_servicio;
        let statusTagOrDate = statusTag;

        if (activeTab === 'inactivos' && (currentFilter === 'reactivos' || currentFilter === 'all')) {
            const nextCont = calculateNextContact(d);
            fechaColHtml = nextCont.isOverdue
                ? `<span style="color:#ff3b30; font-weight:700;">${nextCont.text} (Atrasado)</span>`
                : `<span style="color:#6e655c;">${nextCont.text}</span>`;
        }
        else if (currentFilter === 'proactivos') {
            if (activeTab === 'primer') fechaColHtml = `<span style="color:var(--am-ink); font-weight:700;">${d.fecha_factura_efectiva || 'Sin Fecha'}</span>`;
            else fechaColHtml = d.fecha_proactivo || d.proximo_servicio || '-';
        }
        else if (currentFilter === 'reactivos' || (activeTab === 'rezagados' && currentFilter === 'all')) {
            const nextCont = calculateNextContact(d);
            fechaColHtml = nextCont.isOverdue
                ? `<span style="color:${esRezagado ? colorTinto : '#ff3b30'}; font-weight:700;">${nextCont.text} (Atrasado)</span>`
                : `<span style="color:${esRezagado ? colorTinto : '#6e655c'}; font-weight:${esRezagado ? '700' : '400'};">${nextCont.text}</span>`;
        } else if (currentFilter === 'agendados') {
            if (d.fecha_cita) {
                const parts = d.fecha_cita.split('-');
                const fTxt = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : d.fecha_cita;
                const estrellas = (d.reprogramaciones || 0) > 0
                    ? `<span style="color:#c98a1c; font-weight:800; margin-left:4px; font-size:14px;" title="Reprogramado ${d.reprogramaciones} vez/veces">${'*'.repeat(d.reprogramaciones)}</span>`
                    : '';
                const citaVencida = d.fecha_cita < hoyISO;
                fechaColHtml = citaVencida
                    ? `<span style="color:#ff3b30; font-weight:700;">${fTxt} (Vencida)</span>${estrellas}`
                    : `<span style="color:var(--am-ink); font-weight:600;">${fTxt}</span>${estrellas}`;
            }
        } else if (currentFilter === 'efectivas') {
            fechaColHtml = `<span style="color:#547a53; font-weight:700; font-size:11px;">${d.servicio_realizado || 'Mantenimiento Confirmado'}</span>`;
            statusTagOrDate = `<span style="font-weight:700; color:var(--am-ink);">${d.fecha_factura_efectiva || 'Sin Fecha'}</span>`;
        } else if (currentFilter === 'perdidos') {
            fechaColHtml = `<span style="color:#6e655c;">${d.motivo_pausa || 'Sin motivo'}</span>`;
        }

        let extraTd = '';
        if (activeTab === 'primer' && currentFilter !== 'efectivas' && currentFilter !== 'perdidos') {
            let nV = d.vendedor || 'N/A';
            extraTd = `<td><span style="color:${esRezagado ? colorTinto : 'var(--am-ink)'}; font-weight:600; font-size:10px;">${nV}</span></td>`;
        } else if (currentFilter === 'proactivos' && activeTab === 'activos') {
            let nA = d.asesor_proactivo || 'N/A';
            if (nA.toUpperCase().includes('JARED')) nA = 'Jared'; else if (nA.toUpperCase().includes('EUGENIA')) nA = 'Eugenia';
            extraTd = `<td><span style="color:var(--am-ink); font-weight:600;">${nA}</span></td>`;
        }

        if (currentFilter === 'agendados' && effectiveAdmin) {
            extraTd += `<td><button class="btn-corp-outline" style="font-size:10px; padding:4px 8px; color:#c98a1c; border-color:#c98a1c;" onclick="window.returnToReactivo(${realIndex})">↺ Retornar</button></td>`;
        }

        let tdStatus = `<td><div style="font-size:12px; font-weight:600; color:var(--am-ink);">${statusTagOrDate}</div></td>`;
        let vinHtml = `<span style="font-size:11px; color:${esRezagado ? colorTinto : 'var(--am-muted)'};">${d.vin || 'N/D'}</span>`;

        if (activeTab === 'primer' && currentFilter === 'proactivos') {
            tdStatus = '';
            if (effectiveAdmin) vinHtml = `<a href="#" onclick="window.returnProactivoToReactivo(${realIndex}); return false;" style="font-size:11px; color:#c98a1c; text-decoration:underline; font-weight:800; cursor:pointer;" title="Clic para regresar a Reactivos">${d.vin || 'N/D'} ↺</a>`;
        }

        let tdMes = '';
        if (isAllMode && activeTab !== 'inactivos') {
            if (esRezagado) {
                tdMes = `<td><span class="mes-pill" style="background:rgba(114,34,39,0.12); color:${colorTinto}; border:1px solid rgba(114,34,39,0.35); font-weight:700;">PRIORIDAD</span></td>`;
            } else {
                const idxMes = Math.max(0, allMonths.indexOf(d.mes_anio));
                tdMes = `<td><span class="mes-pill mes-pill-${idxMes}">${formatMesCorto(d.mes_anio)}</span></td>`;
            }
        }

        const origenPill = activeTab === 'rezagados'
            ? `<span style="display:inline-block; margin-left:6px; padding:1px 6px; border-radius:999px; font-size:9px; font-weight:700; background:rgba(35,31,28,0.08); color:var(--am-ink); vertical-align:middle;">${d.tab_type === 'primer' ? '1ER' : 'ACT'}</span>`
            : '';

        const filaStyle = esRezagado ? `background-color: rgba(114, 34, 39, 0.05); color: ${colorTinto};` : '';
        const textColorStyle = esRezagado ? `color: ${colorTinto};` : '';

        html += `<tr style="${filaStyle}">
            ${tdMes}
            <td style="${textColorStyle}"><strong>${d.orden_proactivo || d.orden}</strong><br>${vinHtml}</td>
            <td><div style="font-weight:700; ${textColorStyle}">${d.cliente}${origenPill}</div></td>
            <td style="${textColorStyle}">${d.telefono}</td>
            ${extraTd}
            <td><div style="font-size:11px; color:${esRezagado ? colorTinto : 'var(--am-muted)'};">${servicioText}</div></td>
            <td>${fechaColHtml}</td>
            ${tdStatus}
            ${tdAction}
        </tr>`;
    });
    tableBody.innerHTML = html;
    renderDailyGoalSidebar();
}
//#endregion

//#region SECCIÓN 9: FUNCIONES GLOBALES Y RESCATE (CERO RE-DESCARGAS)

// =========================================================
// 9.1 PAPELERA Y RETORNO DE ESTATUS
// =========================================================
window.deleteClient = async function(realIndex) { 
    if(confirm("¿Enviar a papelera?")) { 
        const client = database[realIndex];
        const updateObj = { tab_type: 'papelera', old_tab: client.tab_type };
        await updateDoc(doc(db, "clientes", client.firebaseId), updateObj); 
        Object.assign(client, updateObj);
        renderTable(); 
    } 
};

window.restoreClient = async function(realIndex) { 
    const client = database[realIndex];
    const updateObj = { tab_type: client.old_tab, old_tab: null };
    await updateDoc(doc(db, "clientes", client.firebaseId), updateObj); 
    Object.assign(client, updateObj);
    renderTable(); 
};

window.returnToReactivo = async function(realIndex) {
    if(confirm("¿Seguro que deseas retornar este cliente a PENDIENTES DE CITA? Se cancelará su cita agendada.")) {
        const client = database[realIndex];
        const updateObj = {
            agendo: 'NO',
            contactado: client.es_rezagado ? 'DEMORADO' : 'PENDIENTE',
            fecha_cita: null
        };
        await updateDoc(doc(db, "clientes", client.firebaseId), updateObj); 
        Object.assign(client, updateObj);
        renderTable(); 
        alert("Cliente retornado a Pendientes exitosamente.");
    }
};

window.returnProactivoToReactivo = async function(realIndex) {
    if(confirm("¿Regresar este cliente Proactivo a PENDIENTES DE CITA?")) {
        const client = database[realIndex];
        const updateObj = {
            agendo: 'NO',
            contactado: 'PENDIENTE',
            paso_actual: 0,
            servicio_proactivo: null,
            orden_proactivo: null,
            fecha_proactivo: null,
            asesor_proactivo: null
        };
        await updateDoc(doc(db, "clientes", client.firebaseId), updateObj);
        Object.assign(client, updateObj);
        renderTable();
    }
};

// =========================================================
// 9.2 TRANSFERENCIA INDIVIDUAL Y MASIVA A REZAGADOS
// =========================================================
window.moveToDemorados = async function(realIndex) {
    const client = database[realIndex];
    if(confirm(`¿Mover a ${client.cliente} a REZAGADOS?\n\nSe transferirá al mes actual con ciclo de 3 contactos (+7, +15 y +25 días).`)) {
        const today = new Date();
        const currentMonthStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
        uploadStatus.textContent = "Transfiriendo cliente a Rezagados... ⏳";
        try {
            const updateObj = {
                contactado: 'DEMORADO',
                es_rezagado: true,
                mes_anio: currentMonthStr,
                paso_actual: 0,
                agendo: 'NO',
                fecha_cita: null
            };
            await updateDoc(doc(db, "clientes", client.firebaseId), updateObj); 
            Object.assign(client, updateObj);
            renderTable();
            uploadStatus.textContent = "";
            alert(`✅ Cliente pasado a Rezagados (${currentMonthStr}) con ciclo de 3 contactos.`);
        } catch (error) {
            console.error(error);
            alert("Error al transferir al cliente.");
        }
    }
};

window.moveMonthToDemorados = async function(mesOrigen, mesDestino) {
    const candidatos = database.filter(d => d.mes_anio === mesOrigen && esPendienteParaRezagado(d));
    if (candidatos.length === 0) return alert("No hay clientes pendientes ni citados por pasar a Rezagados en ese mes.");

    const enActivos = candidatos.filter(d => d.tab_type === 'activos').length;
    const enPrimer = candidatos.filter(d => d.tab_type === 'primer').length;
    const eranCitados = candidatos.filter(d => d.agendo === 'SI').length;

    if (!confirm(`⚡ PASE MASIVO A REZAGADOS\n\nSe moverán ${candidatos.length} clientes sin asistir de ${formatMesCorto(mesOrigen)} hacia ${formatMesCorto(mesDestino)}:\n• Base Activos: ${enActivos}\n• Primer Servicio: ${enPrimer}\n• (Incluye ${eranCitados} Citados Pendientes)\n\nTodos iniciarán su ciclo de 3 contactos (+7, +15 y +25 días) y se integrarán al MODO ALL con prioridad.\n\n¿Deseas continuar?`)) {
        return;
    }

    uploadStatus.textContent = `Pasando ${candidatos.length} clientes a Rezagados... ⏳`;
    try {
        const updateData = {
            contactado: 'DEMORADO',
            es_rezagado: true,
            mes_anio: mesDestino,
            paso_actual: 0,
            agendo: 'NO',
            fecha_cita: null
        };
        const ops = candidatos
            .filter(c => c.firebaseId)
            .map(c => ({ id: c.firebaseId, data: updateData }));

        await commitBatchInChunks(ops);

        // Actualización directa en RAM (0 lecturas a Firebase)
        candidatos.forEach(c => Object.assign(c, updateData));
        renderTable();
        uploadStatus.textContent = `✅ ${ops.length} clientes pasados a Rezagados.`;
        setTimeout(() => uploadStatus.textContent = "", 4000);
        alert(`✅ ¡Pase masivo completado!\n\n${ops.length} clientes de ${formatMesCorto(mesOrigen)} ya están en Rezagados (${formatMesCorto(mesDestino)}) e integrados al MODO ALL.`);
    } catch (error) {
        console.error(error);
        uploadStatus.textContent = "Error en el pase masivo a Rezagados.";
        alert("⚠️ Ocurrió un error al pasar los clientes a Rezagados.");
    }
};

// =========================================================
// 9.3 NIVELACIÓN DE CARTERA AL DÍA (OPCIÓN B)
// =========================================================
window.nivelarCarteraAlDia = async function() {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const hoyTime = hoy.getTime();

    const now = new Date();
    const fechaLog = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const ajustes = [];
    database.forEach((client) => {
        if (!client || !client.firebaseId) return;
        const res = buscarPasoNiveladoHoy(client, hoyTime);
        if (res) {
            const logMsg = `${fechaLog} | Ajuste Admin: Nivelación de cartera al día (Paso ${res.currentStep + 1} → ${res.newStep + 1}).`;
            const nuevasLlamadas = [...(client.llamadas || []), logMsg];
            ajustes.push({
                client,
                id: client.firebaseId,
                data: {
                    paso_actual: res.newStep,
                    llamadas: nuevasLlamadas
                }
            });
        }
    });

    if (ajustes.length === 0) {
        return alert("No hay clientes atrasados con pasos vigentes por nivelar.");
    }

    if (!confirm(`📅 NIVELAR CARTERA AL DÍA (OPCIÓN B)\n\nSe ajustarán ${ajustes.length} clientes atrasados a su siguiente contacto vigente (hoy o futuro).\n\n• Los clientes que ya vencieron todos sus pasos quedarán intactos.\n• No afecta las métricas de auditoría de hoy.\n\n¿Deseas continuar?`)) {
        return;
    }

    uploadStatus.textContent = `Nivelando ${ajustes.length} clientes al día... ⏳`;
    try {
        const ops = ajustes.map(a => ({ id: a.id, data: a.data }));
        await commitBatchInChunks(ops);

        // Actualización directa en RAM (0 lecturas a Firebase)
        ajustes.forEach(a => Object.assign(a.client, a.data));
        renderTable();

        uploadStatus.textContent = `✅ Cartera nivelada: ${ajustes.length} clientes actualizados al día.`;
        setTimeout(() => uploadStatus.textContent = "", 5000);
        alert(`✅ ¡Cartera nivelada!\n\nSe actualizaron ${ajustes.length} clientes a su siguiente contacto vigente. Los vencidos totales quedaron intactos.`);
    } catch (error) {
        console.error(error);
        uploadStatus.textContent = "Error al nivelar cartera.";
        alert("⚠️ Ocurrió un error al nivelar la cartera.");
    }
};

// =========================================================
// 9.4 EXPORTACIÓN A EXCEL PARA VENTAS (PRIMER SERVICIO)
// =========================================================
window.exportPrimerServicioVentas = function(mesActual) {
    const pendientes = database.filter(d =>
        d.tab_type === 'primer' &&
        d.mes_anio === mesActual &&
        !esClienteRezagado(d) &&
        d.agendo !== 'SI' &&
        d.contactado !== 'CITA_EFECTIVA' &&
        d.contactado !== 'PROACTIVO' &&
        d.contactado !== 'PROACTIVO_CONFIRMADO' &&
        d.contactado !== 'PERDIDO'
    );

    if (pendientes.length === 0) {
        return alert("No hay clientes pendientes de cita en Primer Servicio para este mes.");
    }

    // Ordenar por Vendedor (A-Z) y luego por Cliente (A-Z)
    pendientes.sort((a, b) => {
        const vA = String(a.vendedor || 'SIN VENDEDOR').trim().toUpperCase();
        const vB = String(b.vendedor || 'SIN VENDEDOR').trim().toUpperCase();
        const cmpV = vA.localeCompare(vB, 'es');
        if (cmpV !== 0) return cmpV;
        return String(a.cliente || '').localeCompare(String(b.cliente || ''), 'es');
    });

    const resumenMap = {};
    const filasExcel = pendientes.map(d => {
        const vend = String(d.vendedor || 'SIN VENDEDOR').trim();
        resumenMap[vend] = (resumenMap[vend] || 0) + 1;

        const nextCont = calculateNextContact(d);
        const ultComentario = (Array.isArray(d.llamadas) && d.llamadas.length > 0)
            ? d.llamadas[d.llamadas.length - 1]
            : 'Sin gestiones registradas';

        return {
            "VENDEDOR": vend,
            "MES": formatMesCorto(d.mes_anio),
            "CLIENTE": d.cliente || 'Sin Nombre',
            "TELÉFONO": d.telefono || 'Pendiente',
            "VEHÍCULO": d.auto || 'N/D',
            "AÑO": d.modelo_anio || 'N/D',
            "VIN": d.vin || 'N/D',
            "FECHA SERVICIO (6M)": d.proximo_servicio || 'Sin Fecha',
            "PRÓXIMO CONTACTO": nextCont.text,
            "ÚLTIMO COMENTARIO": ultComentario
        };
    });

    // Hoja 2: Resumen por Vendedor
    const resumenRows = Object.entries(resumenMap)
        .sort((a, b) => b[1] - a[1])
        .map(([vendedor, cantidad]) => ({
            "VENDEDOR": vendedor,
            "MES": formatMesCorto(mesActual),
            "PENDIENTES DE CITA": cantidad
        }));
    resumenRows.push({
        "VENDEDOR": "TOTAL GENERAL",
        "MES": formatMesCorto(mesActual),
        "PENDIENTES DE CITA": pendientes.length
    });

    const wb = XLSX.utils.book_new();

    const wsDetalle = XLSX.utils.json_to_sheet(filasExcel);
    wsDetalle['!cols'] = [
        { wch: 26 }, { wch: 10 }, { wch: 30 }, { wch: 15 },
        { wch: 18 }, { wch: 8 },  { wch: 20 }, { wch: 18 },
        { wch: 18 }, { wch: 42 }
    ];
    XLSX.utils.book_append_sheet(wb, wsDetalle, "Pendientes_Por_Vendedor");

    const wsResumen = XLSX.utils.json_to_sheet(resumenRows);
    wsResumen['!cols'] = [{ wch: 28 }, { wch: 12 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, wsResumen, "Resumen_Vendedores");

    XLSX.writeFile(wb, `Primer_Servicio_Pendientes_Ventas_${mesActual}.xlsx`);
};
//#endregion