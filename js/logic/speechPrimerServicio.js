// =====================================================================
// ARCHIVO: /js/logic/speechPrimerServicio.js
// OBJETIVO: Generador dinámico de Speech WhatsApp (7 pasos · Primer Servicio)
// =====================================================================

const MESES_ES = [
    'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'
];

const PREPOSICIONES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'do']);

export const SPEECH_TITULOS_PRIMER = [
    '1er Contacto · Invitación (45 días)',
    '2do Contacto · Seguimiento (30 días)',
    '3er Contacto · Prevención (21 días)',
    '4to Contacto · Disponibilidad (15 días)',
    '5to Contacto · Garantía (11 días)',
    '6to Contacto · Aviso Urgente (3 días)',
    'Último Contacto · Día del Servicio (0 días)'
];

export function formatearNombreCliente(rawName) {
    const clean = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!clean || clean.toUpperCase() === 'N/D') return 'estimado cliente';

    return clean
        .toLowerCase()
        .split(' ')
        .map((word, idx) => {
            if (!word) return '';
            if (idx > 0 && PREPOSICIONES.has(word)) return word;
            return word.charAt(0).toUpperCase() + word.slice(1);
        })
        .join(' ');
}

function obtenerInfoFechaServicio(client) {
    let day = null;
    let monthIdx = null;
    let year = null;

    if (client && client.proximo_servicio && String(client.proximo_servicio).includes('/')) {
        const p = String(client.proximo_servicio).trim().split('/');
        if (p.length === 3) {
            const d = parseInt(p[0], 10);
            const m = parseInt(p[1], 10) - 1;
            const y = parseInt(p[2], 10);
            if (!isNaN(d) && !isNaN(m) && m >= 0 && m <= 11 && !isNaN(y)) {
                day = d;
                monthIdx = m;
                year = y;
            }
        }
    }

    if (monthIdx === null && client && client.mes_anio && String(client.mes_anio).includes('-')) {
        const [yStr, mStr] = String(client.mes_anio).split('-');
        const m = parseInt(mStr, 10) - 1;
        const y = parseInt(yStr, 10);
        if (!isNaN(m) && m >= 0 && m <= 11 && !isNaN(y)) {
            monthIdx = m;
            year = y;
        }
    }

    if (monthIdx === null) {
        const now = new Date();
        monthIdx = now.getMonth();
        year = now.getFullYear();
    }

    const mesLower = MESES_ES[monthIdx] || 'este mes';
    const mesCap = mesLower.charAt(0).toUpperCase() + mesLower.slice(1);
    const fechaExacta = (day !== null && year !== null)
        ? `${String(day).padStart(2, '0')}/${String(monthIdx + 1).padStart(2, '0')}/${year}`
        : '';
    const fechaLarga = day !== null ? `${day} de ${mesLower}` : '';

    return {
        mesLower,
        mesCap,
        esDiciembre: monthIdx === 11,
        fechaExacta,
        fechaLarga
    };
}

function formatearUnidad(client) {
    const auto = String(client?.auto || '').trim();
    const modelo = String(client?.modelo_anio || '').trim();
    const partes = [];
    if (auto && auto.toUpperCase() !== 'N/D') partes.push(auto);
    if (modelo && modelo.toUpperCase() !== 'N/D') partes.push(modelo);
    return partes.length > 0 ? partes.join(' ') : 'Hyundai';
}

export function limpiarTelefonoWhatsApp(tel) {
    const digits = String(tel || '').replace(/\D/g, '');
    if (digits.length < 10) return null;
    if (digits.length === 10) return `52${digits}`;
    if (digits.length === 12 && digits.startsWith('52')) return digits;
    if (digits.length === 13 && digits.startsWith('521')) return `52${digits.slice(3)}`;
    return digits;
}

export function generarSpeechPrimerServicio(client, stepIndex, cotizacion = null) {
    const idx = Math.max(0, Math.min(Number(stepIndex) || 0, 6));
    const nombre = formatearNombreCliente(client?.cliente);
    const unidad = formatearUnidad(client);
    const rawVin = String(client?.vin || '').trim().toUpperCase();
    const vin = rawVin && rawVin !== 'N/D' ? rawVin : '';
    const { mesLower, mesCap, esDiciembre, fechaExacta, fechaLarga } = obtenerInfoFechaServicio(client);

    const icoInicio = esDiciembre ? '🌟🎄' : '🌟✨';
    const icoMes = esDiciembre ? '🎄' : '✨';
    const detalleUnidad = vin ? `${unidad} | VIN: ${vin}` : unidad;
    const mencFecha = fechaLarga ? ` (fecha estimada: *${fechaLarga}*)` : '';

    const tienePrecio = Boolean(cotizacion && cotizacion.precioTexto && cotizacion.precioTexto !== 'N/D');
    const lineaPrecio = tienePrecio
        ? `💰 *${cotizacion.paqueteNombre} (${cotizacion.kmTexto}): ${cotizacion.precioTexto}* _(precio estimado sujeto a revisión)_`
        : '';
    const bloquePrecioInline = lineaPrecio ? `\n${lineaPrecio}` : '';
    const bloquePrecioParrafo = lineaPrecio ? `\n\n${lineaPrecio}` : '';

    const plantillas = [
        // Paso 0: Primer contacto (45 días)
        `${icoInicio} *¡${mesCap} es un buen momento para darle a tu Hyundai el cuidado que merece!* 🚗💙\n\n` +
        `¡Hola, ${nombre}! Esperamos que te encuentres muy bien.\n\n` +
        `¡Tu Hyundai está por llegar a su primer mantenimiento! 🎉 De acuerdo con nuestros registros, en *${mesLower}*${mencFecha} corresponde *realizar su primer servicio*, considerando el tiempo transcurrido desde la facturación de tu unidad.\n\n` +
        `🚘 *${detalleUnidad}*${bloquePrecioInline}\n\n` +
        `💡 Recuerda que los mantenimientos deben realizarse cada *10,000 km o 6 meses, lo que ocurra primero*, para cuidar el buen funcionamiento de tu unidad y conservar vigente su garantía.\n\n` +
        `💙 *¡Queremos acompañarte desde el primer servicio!* Agenda tu cita para ${mesLower} y disfruta de la atención que *Hyundai Coatzacoalcos* tiene para ti. 🚗✨`,

        // Paso 1: Segundo contacto (30 días)
        `${icoMes}💙 ¡Hola, ${nombre}! Esperamos que estés teniendo una excelente semana.\n\n` +
        `Hace unos días te compartimos información sobre el primer mantenimiento de tu *${unidad}* y queremos asegurarnos de que tengas presente que *${mesLower}* es el mes indicado para realizarlo.${bloquePrecioParrafo}\n\n` +
        `En *Hyundai Coatzacoalcos* nos encantará recibirte y ayudarte a mantener tu unidad en excelentes condiciones. 🚗✨\n\n` +
        `¿Te gustaría que te compartiéramos algunas fechas disponibles para programar tu visita?`,

        // Paso 2: Tercer contacto (21 días)
        `🚗✨ *¡Cuidar tu Hyundai hoy es invertir en su buen funcionamiento mañana!*\n\n` +
        `¡Hola, ${nombre}! 💙\n\n` +
        `Queremos recordarte la importancia de realizar los mantenimientos de tu *${unidad}* en los periodos establecidos por Hyundai.\n\n` +
        `Durante cada servicio, tu unidad recibe revisiones y atención preventiva que ayudan a identificar posibles desgastes o situaciones que requieran atención, evitando que pequeños detalles puedan convertirse en problemas mayores.${bloquePrecioParrafo}\n\n` +
        `${icoMes} *¡${mesCap} es una buena oportunidad para poner al día su mantenimiento!*\n\n` +
        `En *Hyundai Coatzacoalcos* estamos listos para atenderte. ¿Te gustaría conocer nuestra disponibilidad?`,

        // Paso 3: Cuarto contacto (15 días)
        `💙 ¡Hola, ${nombre}! ¿Cómo estás?\n\n` +
        `*¡La fecha de tu primer servicio en ${mesLower} está cada vez más cerca!* ${icoMes}🚗\n\n` +
        `Queremos ayudarte a organizar con anticipación la visita de tu *${unidad}*${fechaLarga ? ` (programado para el *${fechaLarga}*)` : ''} para que puedas elegir el día y horario que mejor se adapte a tus actividades.${bloquePrecioParrafo}\n\n` +
        `En *Hyundai Coatzacoalcos* contamos con personal especializado para brindarle el mantenimiento que necesita tu unidad.\n\n` +
        `✨ ¿Qué te resulta más conveniente para tu visita: *entre semana o sábado*?`,

        // Paso 4: Quinto contacto (11 días)
        `⚠️💙 *¡Un recordatorio importante sobre el cuidado de tu Hyundai!*\n\n` +
        `¡Hola, ${nombre}!\n\n` +
        `Queremos hacer especial énfasis en la importancia de realizar el primer mantenimiento de tu *${unidad}* conforme al programa establecido por Hyundai.\n\n` +
        `No cumplir con las condiciones de mantenimiento indicadas en la póliza puede afectar la *cobertura de garantía* de los componentes relacionados, incluyendo *motor y transmisión*, dependiendo de las circunstancias de cada caso.\n\n` +
        `Una reparación de estos componentes podría representar un gasto considerable si no cuenta con cobertura de garantía.${bloquePrecioParrafo}\n\n` +
        `En *Hyundai Coatzacoalcos* queremos ayudarte a cuidar tu inversión y evitar inconvenientes a futuro. 🚗\n\n` +
        `💙 ¿Podemos ayudarte a programar tu mantenimiento?`,

        // Paso 5: Sexto contacto (3 días)
        `${icoMes}🚗 *¡Ya estamos muy cerca de la fecha de tu mantenimiento!*\n\n` +
        `¡Hola, ${nombre}! 💙\n\n` +
        `Queremos recordarte que en los próximos días${fechaLarga ? ` (*${fechaLarga}*)` : ''} corresponde realizar el primer servicio de tu *${unidad}*.${bloquePrecioParrafo}\n\n` +
        `En *Hyundai Coatzacoalcos* nos gustaría ayudarte a programar tu visita con anticipación para que puedas recibir la atención que tu unidad necesita.\n\n` +
        `✨ Si aún no tienes tu cita, ¡todavía estamos a tiempo de organizarla!\n\n` +
        `¿Te compartimos nuestros horarios disponibles?`,

        // Paso 6: Último contacto (0 días)
        `💙🚗 *¡Hoy corresponde el primer mantenimiento de tu Hyundai!*\n\n` +
        `¡Hola, ${nombre}! Esperamos que te encuentres muy bien.\n\n` +
        `De acuerdo con nuestros registros, hoy${fechaExacta ? ` (*${fechaExacta}*)` : ''} es la fecha correspondiente para realizar el primer servicio de tu *${unidad}*.${bloquePrecioParrafo}\n\n` +
        `En *Hyundai Coatzacoalcos* queremos ayudarte a mantenerla en excelentes condiciones y seguir acompañándote durante su vida útil.\n\n` +
        `✨ Si todavía no has programado tu visita, ¡estamos para atenderte!\n\n` +
        `¿Te gustaría que revisáramos disponibilidad para recibirte?`
    ];

    return {
        titulo: SPEECH_TITULOS_PRIMER[idx],
        texto: plantillas[idx]
    };
}
