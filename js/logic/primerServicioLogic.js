// =====================================================================
// ARCHIVO: /js/logic/primerServicioLogic.js
// OBJETIVO: Procesar Libro de Ventas con cálculo exacto de +6 meses
// =====================================================================
import { ref, get } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-database.js";
import { secondaryDb } from '../config/firebaseSecondary.js?v=4.0';
import { parseExcelDate, formatDateDDMMYYYY } from '../utils/pipelineRules.js?v=4.0';

//#region SECCIÓN 1: UTILIDADES DE LECTURA Y FECHAS SEGURAS
const readFileAsArrayBuffer = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(new Uint8Array(e.target.result));
    reader.onerror = (e) => reject(e);
    reader.readAsArrayBuffer(file);
});

function sumarSeisMesesSeguro(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return "Sin Fecha";
    const lastDay = new Date(dateObj.getFullYear(), dateObj.getMonth() + 7, 0).getDate();
    const safeDay = Math.min(dateObj.getDate(), lastDay);
    const prox = new Date(dateObj.getFullYear(), dateObj.getMonth() + 6, safeDay);
    return formatDateDDMMYYYY(prox);
}
//#endregion

//#region SECCIÓN 2: PROCESADOR PRINCIPAL DEL LIBRO DE VENTAS
export async function processPrimerServicioBase(file, targetTab, mesTrabajo) {
    return new Promise(async (resolve, reject) => {
        try {
            // 1. Obtener diccionario de vendedores desde RTDB secundaria
            let mapVendedores = {};
            try {
                const snapshot = await get(ref(secondaryDb, 'accesorios/vendedores'));
                if (snapshot.exists()) mapVendedores = snapshot.val();
            } catch (e) {
                console.error("❌ Bloqueo de Firebase RTDB:", e);
            }

            // 2. Leer Excel preservando los números de fecha reales (raw: true por defecto)
            const data = await readFileAsArrayBuffer(file);
            const workbook = XLSX.read(data, { type: 'array' });
            const sheet = workbook.Sheets[workbook.SheetNames[0]];
            const rawData = XLSX.utils.sheet_to_json(sheet, { range: 3, defval: "" });

            let newRecords = [];
            let discardedRecords = [];

            rawData.forEach((row, index) => {
                const cliente = String(row['NOMBRE DEL CLIENTE'] || '').trim();
                const vin = String(row['NUMERO DE SERIE'] || row['VIN'] || '').trim().toUpperCase();
                const fechaEntregaRaw = row['FECHA ENTREGA'];

                if (!cliente || !vin || cliente.toLowerCase().includes('totales') || cliente === "undefined" || vin === "undefined") {
                    if (cliente || vin) discardedRecords.push(`Fila ${index + 5}: Ignorada (Datos incompletos)`);
                    return;
                }

                const fechaVentaObj = parseExcelDate(fechaEntregaRaw);
                const proximoServicioStr = sumarSeisMesesSeguro(fechaVentaObj);

                const rawVendedor = String(row['NOMBRE DEL VENDEDOR'] || '').trim();
                let finalVendedor = rawVendedor;
                const matchRegex = rawVendedor.match(/\d+/);
                if (matchRegex) {
                    const idNum = matchRegex[0];
                    finalVendedor = (mapVendedores && mapVendedores[idNum]) ? mapVendedores[idNum] : "VENDEDOR DESCONOCIDO";
                } else if (!rawVendedor) {
                    finalVendedor = "SIN VENDEDOR";
                }

                let mejorTelefono = String(row['CELULAR'] || '').trim();
                if (!mejorTelefono || mejorTelefono === "undefined") mejorTelefono = String(row['TELÉFONO'] || '').trim();
                if (!mejorTelefono || mejorTelefono === "undefined") mejorTelefono = "Pendiente";

                newRecords.push({
                    orden: "PRIMER SERVICIO",
                    vin: vin,
                    cliente: cliente,
                    telefono: mejorTelefono,
                    ultimo_servicio: "Venta Nueva",
                    proximo_servicio: proximoServicioStr,
                    contactado: "PENDIENTE",
                    agendo: "NO",
                    paso_actual: 0,
                    llamadas: [],
                    mes_anio: mesTrabajo,
                    tab_type: targetTab,
                    auto: String(row['CARLINE'] || 'N/D').trim(),
                    modelo_anio: String(row['MODELO'] || 'N/D').trim(),
                    vendedor: finalVendedor
                });
            });

            resolve({ newRecords, discardedRecords });
        } catch (error) { reject(error); }
    });
}
//#endregion