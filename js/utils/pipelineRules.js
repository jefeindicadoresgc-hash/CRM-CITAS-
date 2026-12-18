// =====================================================================
// ARCHIVO: /js/utils/pipelineRules.js
// OBJETIVO: Fuente única de verdad para pasos, fechas, escape HTML y toasts
// =====================================================================

export const TIMELINE_STEPS = [
    { name: "Inv. (45D)", action: "Invitación Inicial (45 días antes)" },
    { name: "Seg 1 (30D)", action: "1er Seguimiento (30 días antes)" },
    { name: "Seg 2 (21D)", action: "2do Seguimiento (21 días antes)" },
    { name: "Seg 3 (15D)", action: "3er Seguimiento (15 días antes)" },
    { name: "Seg 4 (11D)", action: "4to Seguimiento (11 días antes)" },
    { name: "Aviso (3D)", action: "Aviso Urgente (3 días antes)" },
    { name: "Día Cero", action: "Último Contacto (Día del Servicio)" },
    { name: "Cierre", action: "Ciclo Completado" }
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

export function esClienteRezagado(client) {
    return Boolean(client && (client.es_rezagado || client.contactado === 'DEMORADO'));
}

export function esClienteCerradoOCitado(client) {
    if (!client) return true;
    return Boolean(
        client.agendo === 'SI' ||
        client.contactado === 'CITA_EFECTIVA' ||
        client.contactado === 'PROACTIVO' ||
        client.contactado === 'PROACTIVO_CONFIRMADO' ||
        client.contactado === 'PERDIDO'
    );
}

export function getStepsForClient(client) {
    if (!client) return TIMELINE_STEPS;
    if (client.tab_type === 'inactivos') return TIMELINE_STEPS_INACTIVOS;
    if (esClienteRezagado(client)) return TIMELINE_STEPS_REZAGADOS;
    return TIMELINE_STEPS;
}

// Número de contactos activos antes del nodo pasivo "Cierre" (7 Normal / 3 Rezagados / 8 Inactivos)
export function getContactStepsCount(client) {
    return getStepsForClient(client).length - 1;
}

// Índice del nodo final ("Cierre"): 7 Normal / 3 Rezagados / 8 Inactivos
export function getFinalStepIndex(client) {
    return getStepsForClient(client).length - 1;
}

export function getContactDateForStep(client, step) {
    if (!client) return null;
    const stepNum = Number(step);
    if (!Number.isInteger(stepNum) || stepNum < 0) return null;

    // 1. Base Inactivos: 8 contactos cada 15 días (+15 a +120) desde fecha_ingreso_inactivo
    if (client.tab_type === 'inactivos') {
        const diasSumar = [15, 30, 45, 60, 75, 90, 105, 120];
        if (stepNum >= diasSumar.length) return null;

        let baseDate = null;
        if (client.fecha_ingreso_inactivo && String(client.fecha_ingreso_inactivo).includes('-')) {
            const [y, m, d] = String(client.fecha_ingreso_inactivo).split('-').map(Number);
            if (!isNaN(y) && !isNaN(m) && !isNaN(d)) baseDate = new Date(y, m - 1, d);
        } else if (client.proximo_servicio && String(client.proximo_servicio).includes('/')) {
            const p = String(client.proximo_servicio).split('/');
            if (p.length === 3) baseDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
        }
        if (!baseDate || isNaN(baseDate.getTime())) return null;

        baseDate.setDate(baseDate.getDate() + diasSumar[stepNum]);
        if (baseDate.getDay() === 0) baseDate.setDate(baseDate.getDate() + 1);
        baseDate.setHours(0, 0, 0, 0);
        return baseDate;
    }

    // 2. Activos, Primer Servicio y Rezagados
    let targetDate = null;
    if (client.proximo_servicio && client.proximo_servicio !== "Sin Fecha" && String(client.proximo_servicio).includes('/')) {
        const p = String(client.proximo_servicio).split('/');
        if (p.length === 3) {
            targetDate = new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
        }
    } else if (esClienteRezagado(client) && client.fecha_ingreso_rezagado && String(client.fecha_ingreso_rezagado).includes('-')) {
        const [y, m, d] = String(client.fecha_ingreso_rezagado).split('-').map(Number);
        if (!isNaN(y) && !isNaN(m) && !isNaN(d)) targetDate = new Date(y, m - 1, d);
    }

    if (!targetDate || isNaN(targetDate.getTime())) return null;

    if (esClienteRezagado(client)) {
        const diasSumar = [7, 15, 25];
        if (stepNum >= diasSumar.length) return null;
        targetDate.setDate(targetDate.getDate() + diasSumar[stepNum]);
    } else {
        const diasRestar = [45, 30, 21, 15, 11, 3, 0];
        if (stepNum >= diasRestar.length) return null;
        targetDate.setDate(targetDate.getDate() - diasRestar[stepNum]);
    }

    // Regla operativa: si cae en domingo (0), se recorre al lunes (+1 día)
    if (targetDate.getDay() === 0) {
        targetDate.setDate(targetDate.getDate() + 1);
    }

    targetDate.setHours(0, 0, 0, 0);
    return targetDate;
}

export function esMismoDia(fechaA, fechaB) {
    if (!fechaA || !fechaB) return false;
    return (
        fechaA.getFullYear() === fechaB.getFullYear() &&
        fechaA.getMonth() === fechaB.getMonth() &&
        fechaA.getDate() === fechaB.getDate()
    );
}

export function toISODate(dateObj = new Date()) {
    const yyyy = dateObj.getFullYear();
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dd = String(dateObj.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

export function formatDateDDMMYYYY(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return "Sin Fecha";
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${dateObj.getFullYear()}`;
}

export function formatLogTimestamp(now = new Date()) {
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${min}`;
}

export function parseExcelDate(val) {
    if (val === null || val === undefined || val === "") return null;

    if (val instanceof Date && !isNaN(val.getTime())) {
        return new Date(val.getFullYear(), val.getMonth(), val.getDate());
    }

    // Caso 1: Número serial de Excel — en UTC para evitar desfase de día en UTC-6
    if (typeof val === 'number' || (!isNaN(val) && String(val).trim() !== "" && !String(val).includes('/') && !String(val).includes('-'))) {
        const serial = Number(val);
        if (serial > 20000) {
            const utc = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000);
            return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
        }
    }

    const str = String(val).trim();
    if (!str || str === "undefined") return null;

    // Caso 2: Formato YYYY-MM-DD
    if (str.includes('-')) {
        const p = str.split(' ')[0].split('-');
        if (p.length === 3 && p[0].length === 4) {
            const y = parseInt(p[0], 10);
            const m = parseInt(p[1], 10);
            const d = parseInt(p[2], 10);
            if (!isNaN(y) && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
                const dt = new Date(y, m - 1, d);
                if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) return dt;
            }
        }
    }

    // Caso 3: Formato DD/MM/YYYY (o MM/DD/YYYY si el segundo número > 12)
    if (str.includes('/')) {
        const p = str.split(' ')[0].split('/');
        if (p.length === 3) {
            const p0 = parseInt(p[0], 10);
            const p1 = parseInt(p[1], 10);
            const y = p[2].length === 2 ? parseInt("20" + p[2], 10) : parseInt(p[2], 10);
            let d = p0;
            let m = p1;
            if (p1 > 12 && p0 <= 12) {
                m = p0;
                d = p1;
            }
            if (!isNaN(y) && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
                const dt = new Date(y, m - 1, d);
                if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) return dt;
            }
        }
    }
    return null;
}

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function showToast(message, type = 'info', durationMs = 3600) {
    let container = document.getElementById('crm-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'crm-toast-container';
        container.className = 'crm-toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `crm-toast crm-toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add('show'));

    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 260);
    }, durationMs);
}

// Cargador bajo demanda de SheetJS (~900 KB ahorrados en la carga inicial)
let xlsxPromise = null;
export function ensureXlsxLoaded() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (xlsxPromise) return xlsxPromise;

    xlsxPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/xlsx/dist/xlsx.full.min.js';
        script.onload = () => resolve(window.XLSX);
        script.onerror = () => {
            xlsxPromise = null;
            reject(new Error('No se pudo cargar la librería de Excel (XLSX).'));
        };
        document.head.appendChild(script);
    });
    return xlsxPromise;
}
