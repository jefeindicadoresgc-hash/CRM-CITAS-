// =====================================================================
// ARCHIVO: lepa-avatar.js
// OBJETIVO: Lepa estilo Tortuguita Azul con Lentes Oscuros (Squirtle Squad)
// FUNCIONES: Cuerpo articulado SVG (0 imágenes) · Saxofón (4 canciones Web Audio)
//            Cubo Rubik · Dormir (Zzz) · Maldad (comer letras) · 4 Fases + Aventar lentes
// =====================================================================

export const PALETAS_TORTUGA = {
    clasico: {
        id: "clasico",
        nombre: "Clásico Azul",
        piel: "#78c8e8",
        pielSombra: "#4fa3c7",
        panza: "#f6e7a8",
        caparazon: "#b5693d",
        caparazonBorde: "#ffffff",
        lenteFill: "#1a1820",
        lenteMarco: "#100e14",
        lenteBrillo: "#ffffff",
        mejilla: "#ff8ba0"
    },
    escuadron: {
        id: "escuadron",
        nombre: "Líder (Lentes Rojos)",
        piel: "#6ec4e8",
        pielSombra: "#479cc2",
        panza: "#f7eaa8",
        caparazon: "#9e5430",
        caparazonBorde: "#fff8eb",
        lenteFill: "#241418",
        lenteMarco: "#b82525",
        lenteBrillo: "#ff9ea8",
        mejilla: "#ff7e96"
    },
    dorado: {
        id: "dorado",
        nombre: "Shiny / VIP",
        piel: "#84d9cf",
        pielSombra: "#57b2a8",
        panza: "#fbf0be",
        caparazon: "#4b8c52",
        caparazonBorde: "#fffbe6",
        lenteFill: "#1f1b14",
        lenteMarco: "#d49b1a",
        lenteBrillo: "#ffe596",
        mejilla: "#ff9ba8"
    },
    nocturno: {
        id: "nocturno",
        nombre: "Jazz Nocturno",
        piel: "#72b4e8",
        pielSombra: "#4987bd",
        panza: "#f0e3b2",
        caparazon: "#6c4b6e",
        caparazonBorde: "#f5edff",
        lenteFill: "#171326",
        lenteMarco: "#7c3aed",
        lenteBrillo: "#d8b4fe",
        mejilla: "#f48fb1"
    }
};

export const LISTA_PALETAS_TORTUGA = Object.values(PALETAS_TORTUGA);

export function normalizarPaletaTortuga(id) {
    if (PALETAS_TORTUGA[id]) return id;
    const legacy = {
        guao: "clasico",
        icotea: "dorado",
        pochitoque: "clasico",
        blanca: "nocturno",
        chiquiguao: "escuadron",
        mojina: "escuadron",
        rosita: "clasico",
        olivo: "clasico",
        terracota: "escuadron",
        bosque: "dorado",
        cafe: "nocturno"
    };
    return legacy[id] || "clasico";
}

// =====================================================================
// CHISTES ESPONTÁNEOS DE LEPA
// =====================================================================
export const CHISTES_LEPA_TORTUGA = [
    "¿Por qué esta tortuga nunca choca? Porque siempre va con lentes oscuros y el caparazón asegurado. 😎🐢",
    "Cliente en taller: —¿Y cuánto tarda el cambio de aceite? Asesor: —Lo que tarda Lepa en aventarse un solo de saxofón. 🎷😂",
    "¿Cuál es el colmo de un mecánico? Tener una hija llamada Llanta y que le salga ponchada. 🔧😆",
    "—Doctor, cada vez que manejo escucho un ruidito raro. —¿Y ya le subiste al estéreo? —Sí, pero el cliente soy yo. 🚗🎶",
    "¿Qué le dice un semáforo a otro? ¡No me mires que me estoy cambiando! 🚦😄",
    "Un cliente entra al taller: —Oiga, mi coche no arranca. —¿Tiene gasolina? —¡Ah! ¿También hay que ponerle? ⛽😅",
    "¿Qué hace una tortuga azul en un Hyundai Turbo? ¡Por fin sabe qué es ir más rápido que un solo de sax! 🏎️🎷",
    "Si no me hacen caso 5 veces seguidas, aviso que sí aviento los lentes… y traigo repuesto. 😎💨",
    "—Oiga, ¿este aceite es sintético? —Claro, tan sintético que hasta cae bien. 🛢️😆",
    "¿Por qué el calendario siempre está cansado? Porque tiene los días contados… ¡como las citas de hoy! 📅😉",
    "Un coche va al psicólogo: —Siento que me faltan tornillos. —Tranquilo, en el de 20,000 km te ajustamos. 🔩😄",
    "A veces me pongo a armar el Cubo Rubik mientras espero que contesten el teléfono… ya casi me sale una cara. 🧊😅",
    "¿Por qué uso lentes oscuros en oficina? Porque el brillo de cumplir la meta al 100% encandila. 😎✨",
    "¿Qué le dijo un filtro de aire a otro? —¡Respira profundo, que hoy viene día movido! 🌬️🚗"
];

let colaChistes = [];

export function obtenerChisteAleatorioLepa() {
    if (colaChistes.length === 0) {
        colaChistes = CHISTES_LEPA_TORTUGA.map((_, i) => i);
        for (let i = colaChistes.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [colaChistes[i], colaChistes[j]] = [colaChistes[j], colaChistes[i]];
        }
    }
    return CHISTES_LEPA_TORTUGA[colaChistes.pop()];
}

// =====================================================================
// SINTETIZADOR DE SAXOFÓN WEB AUDIO API (0 KB DE MP3 · 4 CANCIONES)
// =====================================================================
const SAX_SONIDO_KEY = "lepa_sax_sonido_v1";

export function estaSonidoSaxActivo() {
    return localStorage.getItem(SAX_SONIDO_KEY) !== "0"; // Activo por defecto
}

export function toggleSonidoSax() {
    const nuevo = !estaSonidoSaxActivo();
    try { localStorage.setItem(SAX_SONIDO_KEY, nuevo ? "1" : "0"); } catch { /* noop */ }
    return nuevo;
}

// Notas en Hz + duración en segundos (4 melodías pegajosas tipo saxofón)
export const CANCIONES_SAX = [
    {
        id: "epic",
        nombre: "Epic Sax Groove",
        notas: [
            [493.88, 0.24], [493.88, 0.14], [493.88, 0.14], [493.88, 0.24],
            [440.00, 0.14], [493.88, 0.34], [0, 0.08],
            [493.88, 0.24], [493.88, 0.14], [493.88, 0.14], [493.88, 0.24],
            [440.00, 0.14], [493.88, 0.32], [0, 0.08],
            [587.33, 0.28], [493.88, 0.22], [440.00, 0.22], [392.00, 0.24],
            [329.63, 0.38], [392.00, 0.18], [440.00, 0.36]
        ]
    },
    {
        id: "jazz",
        nombre: "Smooth Jazz Coatza",
        notas: [
            [329.63, 0.26], [392.00, 0.20], [493.88, 0.32], [587.33, 0.22],
            [523.25, 0.34], [493.88, 0.18], [440.00, 0.36], [0, 0.10],
            [392.00, 0.24], [440.00, 0.20], [493.88, 0.28], [659.25, 0.42],
            [587.33, 0.24], [493.88, 0.42]
        ]
    },
    {
        id: "fiesta",
        nombre: "Sabrosura Sax",
        notas: [
            [349.23, 0.16], [440.00, 0.16], [523.25, 0.24], [440.00, 0.16],
            [523.25, 0.28], [587.33, 0.20], [523.25, 0.24], [440.00, 0.28],
            [0, 0.08], [349.23, 0.16], [440.00, 0.16], [523.25, 0.22],
            [659.25, 0.34], [587.33, 0.20], [523.25, 0.40]
        ]
    },
    {
        id: "victoria",
        nombre: "Fanfarria Meta 100%",
        notas: [
            [392.00, 0.16], [493.88, 0.16], [587.33, 0.18], [783.99, 0.34],
            [659.25, 0.16], [783.99, 0.46], [0, 0.06],
            [587.33, 0.16], [659.25, 0.16], [783.99, 0.44]
        ]
    }
];

let saxAudioCtx = null;
let saxTimers = [];
let idxCancionSax = 0;

export function detenerSaxofonAudio() {
    saxTimers.forEach(t => clearTimeout(t));
    saxTimers = [];
    if (saxAudioCtx) {
        try { saxAudioCtx.close(); } catch { /* noop */ }
        saxAudioCtx = null;
    }
}

export function reproducirCancionSax(idPreferida = null) {
    detenerSaxofonAudio();
    const cancion = idPreferida
        ? (CANCIONES_SAX.find(c => c.id === idPreferida) || CANCIONES_SAX[0])
        : CANCIONES_SAX[idxCancionSax++ % CANCIONES_SAX.length];

    if (!estaSonidoSaxActivo()) return cancion;

    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return cancion;
        const ctx = new AudioCtx();
        saxAudioCtx = ctx;

        let t = ctx.currentTime + 0.04;
        cancion.notas.forEach(([freq, dur]) => {
            if (freq > 0) {
                const osc = ctx.createOscillator();
                const filter = ctx.createBiquadFilter();
                const gain = ctx.createGain();
                const vibrato = ctx.createOscillator();
                const vibGain = ctx.createGain();

                // Timbre cálido tipo saxofón (diente de sierra filtrado + vibrato ligero)
                osc.type = "sawtooth";
                osc.frequency.setValueAtTime(freq, t);

                filter.type = "bandpass";
                filter.frequency.setValueAtTime(freq * 2.1, t);
                filter.Q.setValueAtTime(1.8, t);

                vibrato.frequency.value = 5.4;
                vibGain.gain.value = 4.2;
                vibrato.connect(vibGain);
                vibGain.connect(osc.frequency);

                gain.gain.setValueAtTime(0.001, t);
                gain.gain.exponentialRampToValueAtTime(0.11, t + 0.035);
                gain.gain.exponentialRampToValueAtTime(0.075, t + dur * 0.72);
                gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

                osc.connect(filter);
                filter.connect(gain);
                gain.connect(ctx.destination);

                osc.start(t);
                vibrato.start(t);
                osc.stop(t + dur + 0.02);
                vibrato.stop(t + dur + 0.02);
            }
            t += dur + 0.03;
        });

        const totalMs = Math.ceil((t - ctx.currentTime + 0.2) * 1000);
        saxTimers.push(setTimeout(() => {
            if (saxAudioCtx === ctx) detenerSaxofonAudio();
        }, totalMs));
    } catch { /* navegador bloqueó autoplay hasta clic */ }

    return cancion;
}

// =====================================================================
// TRAVESURA INOFENSIVA: COMERSE 2-3 LETRAS DE UN TÍTULO Y DEVOLVERLAS A LOS 6s
// =====================================================================
let travesuraActiva = null;

export function ejecutarTravesuraComerLetras() {
    if (travesuraActiva) return null;

    // Buscar un título visible en pantalla (CRM o Prepiking)
    const selectores = ["#table-title", ".titulo-seccion", ".daily-goal-title", ".admin-panel-title"];
    let target = null;
    for (const sel of selectores) {
        const el = document.querySelector(sel);
        if (el && el.offsetParent !== null && el.childNodes.length === 1 && el.childNodes[0].nodeType === 3) {
            const txt = el.textContent.trim();
            if (txt.length >= 8) { target = el; break; }
        }
    }
    if (!target) return null;

    const textoOriginal = target.textContent;
    const inicio = Math.max(2, Math.min(textoOriginal.length - 4, Math.floor(textoOriginal.length * 0.45)));
    const comidas = textoOriginal.slice(inicio, inicio + 3);
    const antes = textoOriginal.slice(0, inicio);
    const despues = textoOriginal.slice(inicio + 3);

    // Ocultar suavemente esas 3 letras con un hueco mordido
    target.innerHTML = `${antes}<span class="lepa-hueco-mordido" title="¡Lepa se comió estas letras!">${"&nbsp;".repeat(comidas.length)}</span>${despues}`;

    const restaurar = () => {
        if (target && target.isConnected) {
            target.textContent = textoOriginal;
        }
        travesuraActiva = null;
    };

    const timer = setTimeout(restaurar, 7000);
    travesuraActiva = { restaurar, timer };
    return { comidas: comidas.trim() || "letras", restaurar };
}

// =====================================================================
// GESTOR DE FASES DE ÁNIMO POR PENDIENTE IGNORADO (localStorage diario)
// =====================================================================
const ESCALADO_STORAGE_KEY = "lepa_tortuga_escalado_v1";

function fechaHoyStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function leerEscaladoHoy() {
    const hoy = fechaHoyStr();
    try {
        const raw = JSON.parse(localStorage.getItem(ESCALADO_STORAGE_KEY) || "null");
        if (raw && raw.fecha === hoy && raw.conteos && typeof raw.conteos === "object") return raw;
    } catch { /* ignorar */ }
    return { fecha: hoy, conteos: {} };
}

function guardarEscaladoHoy(data) {
    try { localStorage.setItem(ESCALADO_STORAGE_KEY, JSON.stringify(data)); } catch { /* cuota */ }
}

export function obtenerConteoIgnorado(clavePendiente) {
    if (!clavePendiente) return 0;
    return Number(leerEscaladoHoy().conteos[clavePendiente] || 0);
}

export function registrarIgnorado(clavePendiente) {
    if (!clavePendiente) return 0;
    const st = leerEscaladoHoy();
    const nuevo = Number(st.conteos[clavePendiente] || 0) + 1;
    st.conteos[clavePendiente] = nuevo;
    guardarEscaladoHoy(st);
    return nuevo;
}

export function limpiarIgnorado(clavePendiente) {
    if (!clavePendiente) return;
    const st = leerEscaladoHoy();
    if (st.conteos[clavePendiente]) {
        delete st.conteos[clavePendiente];
        guardarEscaladoHoy(st);
    }
}

export function calcularFasePorIgnorados(veces) {
    if (veces >= 5) return { fase: 3, modo: "enojada", etiqueta: "Gruñona" };
    if (veces >= 3) return { fase: 2, modo: "molesta", etiqueta: "Impaciente" };
    if (veces >= 1) return { fase: 1, modo: "atenta", etiqueta: "Atenta" };
    return { fase: 0, modo: "normal", etiqueta: "Cool" };
}

export function obtenerPrefijoFase(fase, nombre = "") {
    const nom = nombre ? `, ${nombre}` : "";
    if (fase >= 3) return `<strong>¡Oye${nom}! Ya van varias veces y me hiciste aventar los lentes 😤</strong><br>`;
    if (fase === 2) return `<strong>Mmm…${nom}, ya te avisé de esto hace rato 😎👇</strong><br>`;
    if (fase === 1) return `<strong>Psst${nom}, recordatorio rápido:</strong><br>`;
    return `<strong>Qué onda${nom}, te echo la mano:</strong><br>`;
}

// =====================================================================
// GENERADOR SVG: SQUIRTLE CON LENTES OSCUROS + SAXOFÓN + RUBIK + DORMIR + MALDAD
// =====================================================================
export function generarSvgTortuga(modo = "normal", tam = 94, paletaId = "clasico", cuerpoCompleto = true) {
    const p = PALETAS_TORTUGA[normalizarPaletaTortuga(paletaId)] || PALETAS_TORTUGA.clasico;
    const ink = "#1e242b";
    const m = modo === "alerta" ? "atenta" : modo;

    // 1. Lentes icónicos puntiagudos estilo Squirtle Squad
    const lentesBaseSvg = `
        <path d="M27 42 L57 45 L53 56 Q41 59 30 53 Z" fill="${p.lenteFill}" stroke="${p.lenteMarco}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M93 42 L63 45 L67 56 Q79 59 90 53 Z" fill="${p.lenteFill}" stroke="${p.lenteMarco}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M56 46 Q60 44 64 46" stroke="${p.lenteMarco}" stroke-width="2.6" fill="none"/>
        <path d="M34 45.5 L45 47" stroke="${p.lenteBrillo}" stroke-width="2.1" stroke-linecap="round" opacity="0.72"/>
        <path d="M74 47 L85 45.5" stroke="${p.lenteBrillo}" stroke-width="2.1" stroke-linecap="round" opacity="0.72"/>
    `;

    let ojos = ""; // Ocultos detrás de sus lentes oscuros en modo normal/cool
    let lentes = `<g class="lepa-lentes">${lentesBaseSvg}</g>`;
    let boca = `<path d="M51 61 Q60 67.5 69 60.5" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" fill="none"/>`;
    let accesorioMano = "";
    let extra = "";
    let bufanda = "";
    let mejillasOp = "0.45";
    let mejillasColor = p.mejilla;

    if (m === "saludar" || m === "exito") {
        boca = `
            <path d="M50 59.5 Q60 70 70 59.5 Z" fill="#e05669" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
            <ellipse cx="60" cy="64.8" rx="4.5" ry="2.2" fill="#ff9eb0"/>
        `;
        extra = `
            <g class="lepa-destellos">
                <path d="M102 14 L104 19 L109 21 L104 23 L102 28 L100 23 L95 21 L100 19 Z" fill="#f5b700" stroke="${ink}" stroke-width="1"/>
                <circle cx="18" cy="20" r="3.2" fill="#38bdf8"/>
            </g>
        `;
    } else if (m === "sax") {
        // ¡MODO SAXOFÓN EPIC SAX! (Saxo dorado + notas musicales + cachetes inflados)
        mejillasOp = "0.75";
        boca = `<circle cx="66" cy="61" r="3.4" fill="#c94b5e" stroke="${ink}" stroke-width="1.8"/>`;
        accesorioMano = `
            <g class="lepa-saxofon">
                <!-- Boquilla y cuello -->
                <path d="M68 61 C79 62, 84 68, 86 78 L88 94 C89 104, 102 104, 104 93 L106 81" fill="none" stroke="#d99a16" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M68 61 C79 62, 84 68, 86 78 L88 94 C89 104, 102 104, 104 93 L106 81" fill="none" stroke="#ffd859" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
                <!-- Campana dorada del saxofón -->
                <path d="M98 82 L114 75 L112 88 L100 88 Z" fill="#f5b700" stroke="${ink}" stroke-width="1.8" stroke-linejoin="round"/>
                <ellipse cx="112.5" cy="81.5" rx="3.2" ry="6.5" fill="#8f5d08" stroke="${ink}" stroke-width="1.5"/>
                <!-- Llaves del saxofón -->
                <circle cx="87" cy="81" r="1.8" fill="#fff7cc" stroke="${ink}" stroke-width="0.9"/>
                <circle cx="88" cy="87" r="1.8" fill="#fff7cc" stroke="${ink}" stroke-width="0.9"/>
                <circle cx="89" cy="93" r="1.8" fill="#fff7cc" stroke="${ink}" stroke-width="0.9"/>
            </g>
        `;
        extra = `
            <g class="lepa-notas-sax">
                <text x="102" y="42" font-size="16" font-weight="900" fill="#a855f7">♪</text>
                <text x="112" y="25" font-size="14" font-weight="900" fill="#f59e0b">♫</text>
                <text x="14" y="30" font-size="13" font-weight="900" fill="#ec4899">♪</text>
            </g>
        `;
    } else if (m === "rubik") {
        // ¡MODO CUBO RUBIK!
        boca = `<path d="M55 61.5 Q60 63.5 65 60.5" stroke="${ink}" stroke-width="2.2" stroke-linecap="round" fill="none"/>`;
        accesorioMano = `
            <g class="lepa-rubik">
                <rect x="47" y="81" width="26" height="26" rx="3.5" fill="#1e242b" stroke="${ink}" stroke-width="2"/>
                <rect x="50" y="84" width="6" height="6" rx="1" fill="#ef4444"/>
                <rect x="57" y="84" width="6" height="6" rx="1" fill="#facc15"/>
                <rect x="64" y="84" width="6" height="6" rx="1" fill="#3b82f6"/>
                <rect x="50" y="91" width="6" height="6" rx="1" fill="#22c55e"/>
                <rect x="57" y="91" width="6" height="6" rx="1" fill="#ffffff"/>
                <rect x="64" y="91" width="6" height="6" rx="1" fill="#f97316"/>
                <rect x="50" y="98" width="6" height="6" rx="1" fill="#facc15"/>
                <rect x="57" y="98" width="6" height="6" rx="1" fill="#3b82f6"/>
                <rect x="64" y="98" width="6" height="6" rx="1" fill="#ef4444"/>
            </g>
        `;
        extra = `
            <g class="lepa-destellos">
                <circle cx="96" cy="24" r="3" fill="#3b82f6"/>
                <circle cx="104" cy="15" r="4.5" fill="#facc15"/>
            </g>
        `;
    } else if (m === "dormida") {
        // ¡MODO DORMIDA (Lentes subidos en la frente + ojos cerrados + Zzz)!
        ojos = `
            <path d="M40 52 Q46 56 52 52" stroke="${ink}" stroke-width="2.5" stroke-linecap="round" fill="none"/>
            <path d="M68 52 Q74 56 80 52" stroke="${ink}" stroke-width="2.5" stroke-linecap="round" fill="none"/>
        `;
        lentes = `<g class="lepa-lentes" transform="translate(0, -15) scale(0.92)" transform-origin="60 45">${lentesBaseSvg}</g>`;
        boca = `<ellipse cx="60" cy="61.5" rx="3.4" ry="2.8" fill="#d96578" stroke="${ink}" stroke-width="1.8"/>`;
        extra = `
            <g class="lepa-zzz">
                <text x="88" y="34" font-size="11" font-weight="800" fill="#64748b">z</text>
                <text x="96" y="23" font-size="14" font-weight="800" fill="#475569">Z</text>
                <text x="105" y="13" font-size="17" font-weight="900" fill="#334155">Z</text>
            </g>
        `;
    } else if (m === "maldad") {
        // ¡MODO TRAVESURA / COMER LETRAS! (Sonrisa traviesa + migajitas)
        boca = `
            <path d="M49 58.5 Q60 69.5 71 58.5 Z" fill="#d94f63" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
            <path d="M53 59 L56 62 L59 59 L62 62 L65 59" stroke="#ffffff" stroke-width="2" fill="none" stroke-linejoin="round"/>
        `;
        extra = `
            <g class="lepa-risa-fx">
                <text x="90" y="24" font-size="12" font-weight="900" fill="#b45309">ñam!</text>
                <circle cx="24" cy="24" r="2.8" fill="#c98a1c"/>
            </g>
        `;
    } else if (m === "chiste") {
        boca = `
            <path d="M50 58.5 Q60 69.5 70 58.5 Z" fill="#e05669" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
            <ellipse cx="60" cy="64" rx="4.5" ry="2.1" fill="#ff9eb0"/>
        `;
        extra = `
            <g class="lepa-risa-fx">
                <rect x="86" y="8" width="28" height="17" rx="8.5" fill="#c98a1c" stroke="#ffffff" stroke-width="1.4"/>
                <text x="100" y="20" text-anchor="middle" font-size="10.5" font-weight="900" fill="#ffffff">ja!</text>
            </g>
        `;
    } else if (m === "atenta") {
        // FASE 1: Asoma la ceja levantada por arriba de los lentes
        ojos = `
            <circle cx="74" cy="43.5" r="3.4" fill="#231b16"/>
            <circle cx="73" cy="42.5" r="1.2" fill="#ffffff"/>
            <path d="M67 36.5 Q74 32 82 36" stroke="${ink}" stroke-width="2.6" stroke-linecap="round" fill="none"/>
        `;
        lentes = `<g class="lepa-lentes lepa-lentes-ladeados">${lentesBaseSvg}</g>`;
        boca = `<path d="M54 62 Q60 60 66 62" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" fill="none"/>`;
        extra = `
            <g class="lepa-exclamacion">
                <circle cx="99" cy="20" r="9.5" fill="#c98a1c" stroke="#ffffff" stroke-width="1.8"/>
                <text x="99" y="24.2" text-anchor="middle" font-size="12.5" font-weight="900" fill="#ffffff">?</text>
            </g>
        `;
    } else if (m === "molesta") {
        // FASE 2: Se baja los lentes oscuros para mirar feo por encima!
        ojos = `
            <circle cx="46" cy="45.5" r="4.6" fill="#231b16"/>
            <circle cx="44.8" cy="44.3" r="1.4" fill="#ffffff"/>
            <circle cx="74" cy="45.5" r="4.6" fill="#231b16"/>
            <circle cx="72.8" cy="44.3" r="1.4" fill="#ffffff"/>
            <path d="M37 39.5 L53 43.5" stroke="${ink}" stroke-width="2.9" stroke-linecap="round"/>
            <path d="M83 39.5 L67 43.5" stroke="${ink}" stroke-width="2.9" stroke-linecap="round"/>
        `;
        lentes = `<g class="lepa-lentes lepa-lentes-bajados" transform="translate(0, 8)">${lentesBaseSvg}</g>`;
        boca = `<path d="M53.5 64.5 Q60 61.5 66.5 64.5" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" fill="none"/>`;
        extra = `
            <g class="lepa-gota">
                <path d="M96 20 C96 20, 102 28, 102 32 A6 6 0 1 1 90 32 C90 28, 96 20, 96 20 Z" fill="#38bdf8" stroke="${ink}" stroke-width="1.6"/>
                <circle cx="94" cy="31" r="1.4" fill="#ffffff"/>
            </g>
        `;
    } else if (m === "enojada") {
        // FASE 3: ¡AVIENTA LOS LENTES OSCUROS AL AIRE + VAPOR + VENA CÓMICA!
        mejillasColor = "#d64545";
        mejillasOp = "0.8";
        ojos = `
            <circle cx="46" cy="49.5" r="5" fill="#231b16"/>
            <circle cx="44.8" cy="48" r="1.5" fill="#ffffff"/>
            <circle cx="74" cy="49.5" r="5" fill="#231b16"/>
            <circle cx="72.8" cy="48" r="1.5" fill="#ffffff"/>
            <path d="M36 39 L54 45.5" stroke="${ink}" stroke-width="3.3" stroke-linecap="round"/>
            <path d="M84 39 L66 45.5" stroke="${ink}" stroke-width="3.3" stroke-linecap="round"/>
        `;
        lentes = `<g class="lepa-lentes lepa-lentes-voladores">${lentesBaseSvg}</g>`;
        boca = `
            <path d="M51 65 Q60 56 69 65 Z" fill="#a82d2d" stroke="${ink}" stroke-width="2.2" stroke-linejoin="round"/>
            <line x1="55" y1="62.2" x2="65" y2="62.2" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/>
        `;
        extra = `
            <g class="lepa-vena" stroke="#b82525" stroke-width="2.2" fill="none" stroke-linecap="round">
                <path d="M82 30 Q85 33 88 30"/><path d="M82 36 Q85 33 88 36"/>
                <path d="M82 30 Q85 33 82 36"/><path d="M88 30 Q85 33 88 36"/>
            </g>
            <g class="lepa-vapor">
                <circle cx="19" cy="24" r="5" fill="#ffffff" stroke="${ink}" stroke-width="1.5"/>
                <circle cx="13" cy="16" r="3.6" fill="#ffffff" stroke="${ink}" stroke-width="1.3"/>
                <circle cx="102" cy="22" r="5" fill="#ffffff" stroke="${ink}" stroke-width="1.5"/>
                <circle cx="108" cy="14" r="3.5" fill="#ffffff" stroke="${ink}" stroke-width="1.3"/>
            </g>
        `;
    } else if (m === "pensando") {
        boca = `<ellipse cx="62" cy="61" rx="3" ry="2.2" fill="${ink}"/>`;
        extra = `
            <circle cx="95" cy="24" r="3.2" fill="#0284c7" opacity="0.8"/>
            <circle cx="104" cy="15" r="5" fill="#0284c7" opacity="0.9"/>
        `;
    } else if (m === "hablando") {
        boca = `<ellipse cx="60" cy="61.5" rx="4.8" ry="3.6" fill="#e05669" stroke="${ink}" stroke-width="2"/>`;
    } else if (m === "norte") {
        bufanda = `
            <path d="M36 73 Q60 82 84 73 L82 82 Q60 90 38 82 Z" fill="#1d4ed8" stroke="${ink}" stroke-width="2"/>
            <path d="M74 79 L87 92 L78 96 L69 83 Z" fill="#3b82f6" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/>
        `;
    }

    const vista = cuerpoCompleto ? "0 0 124 128" : "12 14 96 74";
    const alto = cuerpoCompleto ? Math.round((tam * 128) / 124) : Math.round((tam * 74) / 96);

    const bloqueCuerpo = cuerpoCompleto ? `
        <ellipse class="lepa-sombra-piso" cx="60" cy="121" rx="28" ry="5" fill="#1e242b" opacity="0.16"/>

        <!-- Colita en espiral azul estilo Squirtle -->
        <g class="lepa-cola">
            <path d="M84 99 C104 102, 117 90, 114 75 C111 64, 96 63, 94 74 C93 80, 99 83, 103 79" fill="${p.piel}" stroke="${ink}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="M101 76 C105 74, 108 78, 104 82" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>
        </g>

        <!-- Caparazón trasero café-miel con borde blanco -->
        <g class="lepa-caparazon">
            <ellipse cx="60" cy="85" rx="34" ry="27" fill="${p.caparazon}" stroke="${ink}" stroke-width="2.6"/>
            <ellipse cx="60" cy="87" rx="30" ry="24" fill="none" stroke="${p.caparazonBorde}" stroke-width="4.2"/>
        </g>

        <!-- Patitas azules rechonchas -->
        <g class="lepa-pata-izq">
            <ellipse cx="45" cy="112" rx="11" ry="8.5" fill="${p.pielSombra}" stroke="${ink}" stroke-width="2.4"/>
            <circle cx="38" cy="116" r="2" fill="#ffffff" stroke="${ink}" stroke-width="1"/>
            <circle cx="44" cy="117.5" r="2" fill="#ffffff" stroke="${ink}" stroke-width="1"/>
        </g>
        <g class="lepa-pata-der">
            <ellipse cx="75" cy="112" rx="11" ry="8.5" fill="${p.piel}" stroke="${ink}" stroke-width="2.4"/>
            <circle cx="76" cy="117.5" r="2" fill="#ffffff" stroke="${ink}" stroke-width="1"/>
            <circle cx="82" cy="116" r="2" fill="#ffffff" stroke="${ink}" stroke-width="1"/>
        </g>

        <!-- Pancita crema con segmentos de caparazón -->
        <g class="lepa-torso">
            <path d="M35 73 C33 98, 43 111, 60 111 C77 111, 87 98, 85 73 Z" fill="${p.panza}" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>
            <line x1="60" y1="75" x2="60" y2="109" stroke="#b99c58" stroke-width="1.6" opacity="0.6"/>
            <path d="M38 89 Q60 94 82 89" fill="none" stroke="#b99c58" stroke-width="1.6" opacity="0.6"/>
            <path d="M42 101 Q60 105 78 101" fill="none" stroke="#b99c58" stroke-width="1.5" opacity="0.5"/>
            ${bufanda}
        </g>

        <!-- Bracito izquierdo -->
        <g class="lepa-brazo-izq">
            <path d="M37 79 C23 82, 21 94, 31 97 C37 99, 41 92, 41 85" fill="${p.piel}" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </g>

        <!-- Bracito derecho (saluda, sostiene el saxo o avienta lentes) -->
        <g class="lepa-brazo-der">
            <path d="M83 79 C97 82, 99 94, 89 97 C83 99, 79 92, 79 85" fill="${p.piel}" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
        </g>

        ${accesorioMano}
    ` : `
        <path d="M24 85 C24 52, 40 36, 60 36 C80 36, 96 52, 96 85 Z" fill="${p.caparazon}" stroke="${ink}" stroke-width="2.4"/>
    `;

    return `
        <svg class="lepa-svg-caricatura lepa-mood-${m}" viewBox="${vista}" width="${tam}" height="${alto}" aria-hidden="true">
            <g class="lepa-cuerpo-wrap">
                ${bloqueCuerpo}

                <!-- Cabeza redondeada azul estilo Squirtle -->
                <g class="lepa-cabeza">
                    <ellipse cx="60" cy="51" rx="30.5" ry="26" fill="${p.piel}" stroke="${ink}" stroke-width="2.6"/>
                    <path d="M35 61 C42 73, 78 73, 85 61 C77 76, 43 76, 35 61 Z" fill="${p.pielSombra}" opacity="0.5"/>
                    <ellipse cx="48" cy="33" rx="10" ry="4" fill="#ffffff" opacity="0.45" transform="rotate(-12 48 33)"/>

                    <!-- Chapitas -->
                    <ellipse cx="36" cy="58.5" rx="4.8" ry="2.6" fill="${mejillasColor}" opacity="${mejillasOp}"/>
                    <ellipse cx="84" cy="58.5" rx="4.8" ry="2.6" fill="${mejillasColor}" opacity="${mejillasOp}"/>

                    <!-- Naricita -->
                    <circle cx="58.4" cy="55.5" r="0.9" fill="${ink}" opacity="0.65"/>
                    <circle cx="61.6" cy="55.5" r="0.9" fill="${ink}" opacity="0.65"/>

                    ${ojos}
                    ${lentes}
                    ${boca}
                    ${extra}
                </g>
            </g>
        </svg>
    `;
}

// Llamador discreto en la esquina (asomando cabecita azul + lentes oscuros)
export function generarSvgTortugaLlamador(paletaId = "clasico", faseEnojo = 0) {
    const p = PALETAS_TORTUGA[normalizarPaletaTortuga(paletaId)] || PALETAS_TORTUGA.clasico;
    const ink = "#1e242b";
    const cejas = faseEnojo >= 2
        ? `<path d="M22 21 L35 25" stroke="${ink}" stroke-width="2.5" stroke-linecap="round"/><path d="M58 21 L45 25" stroke="${ink}" stroke-width="2.5" stroke-linecap="round"/>`
        : "";
    return `
        <svg viewBox="0 0 80 44" width="58" height="32" aria-hidden="true">
            <path d="M16 44 C17 15, 63 15, 64 44 Z" fill="${p.piel}" stroke="${ink}" stroke-width="2.4"/>
            <path d="M18 28 L38 30 L35 38 Q27 40 20 36 Z" fill="${p.lenteFill}" stroke="${p.lenteMarco}" stroke-width="1.9" stroke-linejoin="round"/>
            <path d="M62 28 L42 30 L45 38 Q53 40 60 36 Z" fill="${p.lenteFill}" stroke="${p.lenteMarco}" stroke-width="1.9" stroke-linejoin="round"/>
            <path d="M37 31 Q40 29.5 43 31" stroke="${p.lenteMarco}" stroke-width="2" fill="none"/>
            <path d="M23 31 L30 32" stroke="${p.lenteBrillo}" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>
            <path d="M50 32 L57 31" stroke="${p.lenteBrillo}" stroke-width="1.6" stroke-linecap="round" opacity="0.7"/>
            ${cejas}
        </svg>
    `;
}

export function generarSvgTortugaMini(modo = "normal", paletaId = "clasico") {
    return generarSvgTortuga(modo, 40, paletaId, false);
}
