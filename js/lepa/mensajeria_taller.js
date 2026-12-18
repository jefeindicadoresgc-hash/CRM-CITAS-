// ============================================================================
// MENSAJERÃA OFICIAL DE LEPA â€” MULTI-ÃREA (CITAS/CRM â†” ASESORES â†” REFACCIONES â†” GARANTÃAS â†” TALLER)
// Nodo compartido RTDB `mensajes_lepa` con limitToLast(60) para mÃ­nimo consumo Firebase.
// Soporta aviso flotante no bloqueante con sonido + dictado por voz (es-MX).
// ============================================================================
import { ref, onValue, push, set, update, query, limitToLast } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-database.js";
import { generarSvgTortugaMini, normalizarPaletaTortuga } from "./lepa-avatar.js?v=4.0";

const DESTINATARIOS = [
    { id: "citas:control",    nombre: "Control de Citas Â· CRM",         grupo: "citas" },
    { id: "asesor:jared",     nombre: "Luis Jared Â· Asesor",            grupo: "asesor" },
    { id: "asesor:eugenia",   nombre: "Eugenia Narcia Â· Asesora",       grupo: "asesor" },
    { id: "refacciones:area", nombre: "Refacciones",                    grupo: "refacciones" },
    { id: "garantias:area",   nombre: "GarantÃ­as",                      grupo: "garantias" },
    { id: "taller:jefe",      nombre: "Jefe de Taller Â· Asesor TÃ©cnico", grupo: "taller" },
    { id: "taller:daniel",    nombre: "Daniel Â· TÃ©cnico",               grupo: "taller" },
    { id: "taller:jorge",     nombre: "Jorge Â· TÃ©cnico",                grupo: "taller" },
    { id: "taller:luis",      nombre: "Luis Â· TÃ©cnico",                 grupo: "taller" }
];

const CHIPS_POR_ROL = {
    citas: {
        enviar: [
            "Â¿Tienen disponible kit/refacciÃ³n para esta unidad?",
            "Cliente solicita cotizaciÃ³n especial",
            "Â¿Aplica garantÃ­a o campaÃ±a para este VIN?",
            "Cliente confirmÃ³ asistencia / adelanta llegada",
            "Favor de apoyar con estatus para avisar al cliente"
        ],
        responder: [
            "Enterado, ya le aviso al cliente",
            "Cita agendada / reagendada",
            "Le marco al cliente ahora mismo",
            "Recibido, gracias"
        ]
    },
    refacciones: {
        enviar: [
            "Pieza disponible en almacÃ©n",
            "Pieza en backorder, confirmo fecha estimada",
            "CotizaciÃ³n lista y cargada en tablero",
            "Necesito VIN completo para verificar existencia",
            "Pieza llegÃ³, lista para citar cliente"
        ],
        responder: [
            "SÃ­ hay existencia en almacÃ©n",
            "En backorder, reviso fecha y confirmo",
            "Ya quedÃ³ cargada la cotizaciÃ³n",
            "Recibido, lo reviso enseguida"
        ]
    },
    garantias: {
        enviar: [
            "Aplica garantÃ­a, favor de citar a revisiÃ³n",
            "Se requiere diagnÃ³stico y evidencia fotogrÃ¡fica",
            "GarantÃ­a autorizada por planta",
            "En espera de autorizaciÃ³n de garantÃ­a",
            "Favor de validar historial de mantenimientos"
        ],
        responder: [
            "Enterado, ya valido la pÃ³liza",
            "SÃ­ procede en garantÃ­a",
            "Requiere revisiÃ³n fÃ­sica en taller primero",
            "Recibido, gracias"
        ]
    },
    asesor: {
        enviar: [
            "Cliente autorizÃ³ adicional",
            "Cliente NO autorizÃ³ adicional",
            "Â¿Tienen existencia de refacciÃ³n para esta unidad?",
            "Â¿Apoyo para confirmar si aplica garantÃ­a?",
            "Cliente pregunta hora de entrega",
            "Unidad con prioridad (cliente esperando)"
        ],
        responder: [
            "Enterado, ya le cotizo al cliente",
            "Autorizado, adelante con el trabajo",
            "Le marco al cliente ahora mismo",
            "Voy a bahÃ­a en un momento",
            "Recibido, gracias"
        ]
    }
};

let dbRef = null;
let miId = "";
let miNombre = "";
let miRol = "asesor"; // citas | asesor | refacciones | garantias
let modoFlotante = true; // true = aviso flotante no bloqueante con sonido; false = bloqueante solo para Taller->Asesor
let mensajesCache = [];
let colaPendientes = [];
let mensajeActivo = null;
let sonidoTocado = new Set();
let contextoEnvio = null;
let domMontado = false;
let reconocimientoActivo = null;
let badgeCallback = null;

function esc(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function horaAhora() {
    return new Date().toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function nombreDestino(id) {
    return DESTINATARIOS.find(d => d.id === id)?.nombre || id;
}

function paletaUsuarioActual() {
    try {
        return normalizarPaletaTortuga(localStorage.getItem("lepa_paleta_tortuga_v1") || "guao");
    } catch {
        return "guao";
    }
}

function avatarLepaMsg(alerta = false) {
    return generarSvgTortugaMini(alerta ? "atenta" : "saludar", paletaUsuarioActual());
}

function reproducirChime() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        [659.25, 880].forEach((freq, i) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = freq;
            const t0 = ctx.currentTime + i * 0.14;
            gain.gain.setValueAtTime(0.001, t0);
            gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.03);
            gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.32);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(t0);
            osc.stop(t0 + 0.34);
        });
    } catch { /* autoplay bloqueado */ }
}

function detenerDictado() {
    if (reconocimientoActivo) {
        try { reconocimientoActivo.stop(); } catch { /* noop */ }
        reconocimientoActivo = null;
    }
    document.querySelectorAll(".lp-btn-voz").forEach(b => {
        b.classList.remove("escuchando");
        const lbl = b.querySelector(".voz-lbl");
        if (lbl) lbl.textContent = "Dictar por voz";
    });
}

function toggleVoz(textarea, btn, estadoEl) {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
        if (estadoEl) estadoEl.textContent = "Usa Chrome o Edge para dictado por voz, o escribe tu mensaje.";
        return;
    }
    if (reconocimientoActivo) {
        detenerDictado();
        return;
    }
    const rec = new SpeechRec();
    rec.lang = "es-MX";
    rec.continuous = false;
    rec.interimResults = true;
    const base = textarea.value.trim();
    reconocimientoActivo = rec;
    btn.classList.add("escuchando");
    const lbl = btn.querySelector(".voz-lbl");
    if (lbl) lbl.textContent = "Escuchando...";
    if (estadoEl) estadoEl.textContent = "Habla claro cerca del micrÃ³fono...";

    rec.onresult = (e) => {
        let trans = "";
        for (let i = 0; i < e.results.length; i++) trans += e.results[i][0].transcript;
        textarea.value = base ? `${base} ${trans.trim()}` : trans.trim();
    };
    rec.onerror = () => detenerDictado();
    rec.onend = () => {
        detenerDictado();
        if (estadoEl) estadoEl.textContent = "Texto listo para enviar.";
    };
    try { rec.start(); } catch { detenerDictado(); }
}

function inyectarEstilosBase() {
    if (document.getElementById("lp-msg-unified-css")) return;
    const st = document.createElement("style");
    st.id = "lp-msg-unified-css";
    st.textContent = `
        .lp-msg-overlay { display:none; position:fixed; inset:0; align-items:center; justify-content:center; padding:16px; z-index:12000; background:rgba(35,31,28,0.52); backdrop-filter:blur(4px); }
        .lp-msg-overlay.abierto { display:flex; }
        .lp-msg-card { width:100%; max-width:540px; max-height:90vh; overflow-y:auto; background:#f8f6f1; color:#231f1c; border:1px solid rgba(84,74,63,0.22); border-radius:18px; padding:20px; box-shadow:0 22px 52px rgba(24,24,24,0.24); font-family:inherit; }
        .lp-msg-head { display:flex; justify-content:space-between; align-items:center; gap:12px; padding-bottom:10px; margin-bottom:12px; border-bottom:1px solid rgba(84,74,63,0.16); }
        .lp-label { display:block; font-size:11px; font-weight:700; letter-spacing:0.4px; text-transform:uppercase; color:#6e655c; margin:8px 0 5px 0; }
        .lp-select, .lp-textarea { width:100%; padding:10px 12px; border-radius:12px; border:1px solid rgba(84,74,63,0.22); background:#ffffff; color:#231f1c; font-family:inherit; font-size:13px; outline:none; }
        .lp-select:focus, .lp-textarea:focus { border-color:#231f1c; }
        .lp-voz-row { display:flex; justify-content:space-between; align-items:center; gap:8px; margin:10px 0 6px 0; }
        .lp-btn-voz { border:1px solid #bae6fd; background:#e0f2fe; color:#0369a1; border-radius:999px; padding:5px 12px; font-size:12px; font-weight:700; cursor:pointer; }
        .lp-btn-voz.escuchando { background:#722227; border-color:#722227; color:#ffffff; }
        .lp-chips { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
        .lp-chip { border:1px solid rgba(84,74,63,0.2); background:#ffffff; color:#231f1c; border-radius:999px; padding:4px 10px; font-size:11.5px; font-weight:600; cursor:pointer; }
        .lp-chip:hover { background:#231f1c; color:#f7f5f0; }
        .lp-voz-est { min-height:16px; margin-top:4px; font-size:11.5px; font-weight:600; color:#6e655c; }
        .lp-btn-dark { background:#231f1c; color:#f7f5f0; border:1px solid #231f1c; border-radius:999px; padding:8px 16px; font-size:12px; font-weight:700; cursor:pointer; }
        .lp-btn-light { background:#ffffff; color:#231f1c; border:1px solid rgba(84,74,63,0.25); border-radius:999px; padding:8px 15px; font-size:12px; font-weight:600; cursor:pointer; }
        .lp-bandeja-lista { display:flex; flex-direction:column; gap:8px; max-height:360px; overflow-y:auto; }
        .lp-bandeja-it { padding:10px 12px; border-radius:12px; background:#ffffff; border:1px solid rgba(84,74,63,0.16); border-left:4px solid #231f1c; }
        .lp-bandeja-it.propio { border-left-color:#547a53; }
        .lp-bandeja-it.recibido { border-left-color:#0369a1; }

        /* Aviso Flotante NO bloqueante con sonido */
        .lp-float-card {
            display:none;
            position:fixed;
            right:18px;
            bottom:18px;
            width:min(390px, calc(100vw - 28px));
            max-height:82vh;
            overflow-y:auto;
            background:#fcfbf8;
            color:#231f1c;
            border:2px solid #231f1c;
            border-top:5px solid #c98a1c;
            border-radius:18px;
            padding:15px 16px;
            box-shadow:0 20px 48px rgba(24,24,24,0.28);
            z-index:22000;
            flex-direction:column;
            gap:10px;
            animation: lpFloatIn 0.28s cubic-bezier(0.22, 1.2, 0.36, 1);
        }
        .lp-float-card.abierto { display:flex; }
        .lp-float-tag { display:inline-block; font-size:10px; font-weight:800; letter-spacing:0.5px; padding:2px 8px; border-radius:999px; background:#c98a1c; color:#ffffff; }
        .lp-float-veh { padding:7px 10px; border-radius:10px; background:#f2efe8; font-size:12px; border:1px solid rgba(84,74,63,0.14); }
        .lp-float-texto { padding:11px 12px; border-radius:12px; background:#fff9eb; border:1px solid #e6c675; font-size:13.5px; font-weight:700; line-height:1.42; }
        .lp-float-actions { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
        .lp-float-min { background:none; border:none; font-size:15px; cursor:pointer; color:#6e655c; padding:2px 6px; }
        @keyframes lpFloatIn { 0% { opacity:0; transform:translateY(18px) scale(0.96); } 100% { opacity:1; transform:translateY(0) scale(1); } }
    `;
    document.head.appendChild(st);
}

function chipsDelRol() {
    return CHIPS_POR_ROL[miRol] || CHIPS_POR_ROL.asesor;
}

function montarDom() {
    if (domMontado) return;
    domMontado = true;
    inyectarEstilosBase();

    const chips = chipsDelRol();
    const root = document.createElement("div");
    root.id = "lepaMensajeriaAsesorRoot";
    root.innerHTML = `
        <!-- Modal Enviar Mensaje -->
        <div id="modalLepaAsesorEnviar" class="lp-msg-overlay">
            <div class="lp-msg-card">
                <div class="lp-msg-head">
                    <div style="display:flex; align-items:center; gap:10px;">
                        <span id="lpEnvAvatar">${avatarLepaMsg(false)}</span>
                        <div>
                            <h3 style="margin:0; font-size:1.08rem;">Mensaje RÃ¡pido Â· Lepa</h3>
                            <div id="lpAsesorEnvCtx" style="font-size:0.76rem; color:#6e655c;"></div>
                        </div>
                    </div>
                    <button type="button" id="lpCerrarEnv" style="background:none; border:none; font-size:1rem; cursor:pointer;">âœ•</button>
                </div>

                <form id="lpFormEnviar" autocomplete="off">
                    <label class="lp-label" for="lpEnvDestino">Enviar a</label>
                    <select id="lpEnvDestino" class="lp-select"></select>

                    <label class="lp-label">Mensajes rÃ¡pidos</label>
                    <div class="lp-chips" id="lpEnvChips">
                        ${chips.enviar.map(c => `<button type="button" class="lp-chip" data-lp-env="${esc(c)}">${esc(c)}</button>`).join("")}
                    </div>

                    <div class="lp-voz-row">
                        <label class="lp-label" for="lpEnvTexto" style="margin:0;">Mensaje *</label>
                        <button type="button" class="lp-btn-voz" id="lpBtnVozEnv">ðŸŽ¤ <span class="voz-lbl">Dictar por voz</span></button>
                    </div>
                    <textarea id="lpEnvTexto" class="lp-textarea" rows="3" placeholder="Escribe o dicta tu mensaje con el micrÃ³fono..."></textarea>
                    <div id="lpEnvEstado" class="lp-voz-est"></div>

                    <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
                        <button type="button" class="lp-btn-light" id="lpCancelEnv">Cancelar</button>
                        <button type="submit" class="lp-btn-dark" id="lpSubmitEnv">Enviar Mensaje</button>
                    </div>
                </form>
            </div>
        </div>

        <!-- Aviso Flotante NO bloqueante con sonido (Citas, CRM, Refacciones, GarantÃ­as y respuestas) -->
        <div id="lpFloatAviso" class="lp-float-card" role="status" aria-live="polite">
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:10px;">
                <div style="display:flex; align-items:center; gap:9px;">
                    <span id="lpFloatAvatar">${avatarLepaMsg(true)}</span>
                    <div>
                        <span class="lp-float-tag" id="lpFloatCola">MENSAJE LEPA</span>
                        <div id="lpFloatTitulo" style="font-size:14px; font-weight:800; margin-top:2px;">Mensaje nuevo</div>
                        <div id="lpFloatMeta" style="font-size:11px; color:#6e655c;"></div>
                    </div>
                </div>
                <button type="button" class="lp-float-min" id="lpFloatMin" title="Ocultar por ahora (queda en Bandeja)">âœ•</button>
            </div>

            <div id="lpFloatVeh" class="lp-float-veh oculto"></div>
            <div id="lpFloatTexto" class="lp-float-texto"></div>

            <div>
                <div class="lp-voz-row" style="margin-top:2px;">
                    <span class="lp-label" style="margin:0;">Responder (opcional)</span>
                    <button type="button" class="lp-btn-voz" id="lpBtnVozFloat">ðŸŽ¤ <span class="voz-lbl">Dictar por voz</span></button>
                </div>
                <div class="lp-chips" id="lpFloatChips">
                    ${chips.responder.map(c => `<button type="button" class="lp-chip" data-lp-resp="${esc(c)}">${esc(c)}</button>`).join("")}
                </div>
                <textarea id="lpFloatResp" class="lp-textarea" rows="2" placeholder="Escribe o dicta tu respuesta rÃ¡pida..."></textarea>
                <div id="lpFloatEst" class="lp-voz-est"></div>
            </div>

            <div class="lp-float-actions">
                <button type="button" class="lp-btn-light" id="lpBtnFloatEnterado">âœ“ Enterado</button>
                <button type="button" class="lp-btn-dark" id="lpBtnFloatResponder">Responder</button>
            </div>
        </div>

        <!-- Ventana Central Bloqueante (conservada para avisos urgentes Taller -> Asesor) -->
        <div id="modalLepaAsesorBloqueo" class="lp-bloq-overlay" role="alertdialog" aria-modal="true">
            <div class="lp-bloq-card">
                <div class="lp-bloq-head">
                    <span id="lpBloqAvatar">${avatarLepaMsg(true)}</span>
                    <div style="flex:1;">
                        <span class="lp-bloq-tag" id="lpBloqCola">MENSAJE OFICIAL DE LEPA Â· TALLER</span>
                        <h2 id="lpBloqTitulo" style="margin:4px 0 0 0; font-size:1.25rem;">Mensaje del Taller</h2>
                        <div id="lpBloqMeta" style="font-size:0.76rem; color:#6e655c;"></div>
                    </div>
                </div>

                <div id="lpBloqVehiculo" class="lp-bloq-veh oculto"></div>
                <div id="lpBloqTexto" class="lp-bloq-texto"></div>

                <div>
                    <div class="lp-voz-row">
                        <span class="lp-label" style="margin:0;">Responder (opcional)</span>
                        <button type="button" class="lp-btn-voz" id="lpBtnVozResp">ðŸŽ¤ <span class="voz-lbl">Dictar por voz</span></button>
                    </div>
                    <div class="lp-chips" id="lpBloqChips">
                        ${chips.responder.map(c => `<button type="button" class="lp-chip" data-lp-resp="${esc(c)}">${esc(c)}</button>`).join("")}
                    </div>
                    <textarea id="lpBloqResp" class="lp-textarea" rows="2" placeholder="Escribe o dicta una respuesta..."></textarea>
                    <div id="lpBloqEst" class="lp-voz-est"></div>
                </div>

                <div class="lp-bloq-actions">
                    <button type="button" class="lp-btn-light" id="lpBtnEnterado" style="height:42px; width:100%;">âœ“ Enterado / Atendido</button>
                    <button type="button" class="lp-btn-dark" id="lpBtnResponder" style="height:42px; width:100%;">Enviar Respuesta y Cerrar</button>
                </div>
            </div>
        </div>

        <!-- Bandeja / Historial de Mensajes -->
        <div id="modalLepaAsesorBandeja" class="lp-msg-overlay">
            <div class="lp-msg-card">
                <div class="lp-msg-head">
                    <div style="display:flex; align-items:center; gap:9px;">
                        <span id="lpBandAvatar">${avatarLepaMsg(false)}</span>
                        <div>
                            <h3 style="margin:0; font-size:1.1rem;">Bandeja de Mensajes Â· Lepa</h3>
                            <div style="font-size:0.75rem; color:#6e655c;">Citas Â· Asesores Â· Refacciones Â· GarantÃ­as Â· Taller</div>
                        </div>
                    </div>
                    <button type="button" id="lpCerrarBandeja" style="background:none; border:none; font-size:1rem; cursor:pointer;">âœ•</button>
                </div>
                <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:10px; flex-wrap:wrap;">
                    <button type="button" class="lp-btn-dark" id="lpNuevoDesdeBandeja">+ Nuevo Mensaje</button>
                    <button type="button" class="lp-btn-light" id="lpVerPendientesBtn" style="display:none;">Ver aviso pendiente</button>
                </div>
                <div id="lpBandejaLista" class="lp-bandeja-lista"></div>
            </div>
        </div>
    `;
    document.body.appendChild(root);

    const cerrarEnv = () => { detenerDictado(); document.getElementById("modalLepaAsesorEnviar").classList.remove("abierto"); };
    document.getElementById("lpCerrarEnv").addEventListener("click", cerrarEnv);
    document.getElementById("lpCancelEnv").addEventListener("click", cerrarEnv);

    document.getElementById("lpEnvChips").addEventListener("click", (e) => {
        const b = e.target.closest("[data-lp-env]");
        if (!b) return;
        const ta = document.getElementById("lpEnvTexto");
        ta.value = ta.value.trim() ? `${ta.value.trim()}. ${b.dataset.lpEnv}` : b.dataset.lpEnv;
    });
    document.getElementById("lpBtnVozEnv").addEventListener("click", (e) => {
        toggleVoz(document.getElementById("lpEnvTexto"), e.currentTarget, document.getElementById("lpEnvEstado"));
    });

    document.getElementById("lpFormEnviar").addEventListener("submit", async (e) => {
        e.preventDefault();
        detenerDictado();
        const para = document.getElementById("lpEnvDestino").value;
        const texto = document.getElementById("lpEnvTexto").value.trim();
        const est = document.getElementById("lpEnvEstado");
        if (!para || !texto) { est.textContent = "Selecciona destinatario y escribe o dicta tu mensaje."; return; }
        const btn = document.getElementById("lpSubmitEnv");
        btn.disabled = true;
        try {
            await enviarMensaje({ para, texto, cita: contextoEnvio });
            cerrarEnv();
        } catch (err) {
            console.error(err);
            est.textContent = "Error al enviar el mensaje.";
        } finally {
            btn.disabled = false;
        }
    });

    // Eventos aviso flotante
    document.getElementById("lpFloatChips").addEventListener("click", (e) => {
        const b = e.target.closest("[data-lp-resp]");
        if (b) document.getElementById("lpFloatResp").value = b.dataset.lpResp;
    });
    document.getElementById("lpBtnVozFloat").addEventListener("click", (e) => {
        toggleVoz(document.getElementById("lpFloatResp"), e.currentTarget, document.getElementById("lpFloatEst"));
    });
    document.getElementById("lpBtnFloatEnterado").addEventListener("click", () => atenderActivo(false, true));
    document.getElementById("lpBtnFloatResponder").addEventListener("click", () => atenderActivo(true, true));
    document.getElementById("lpFloatMin").addEventListener("click", () => {
        detenerDictado();
        document.getElementById("lpFloatAviso").classList.remove("abierto");
    });

    // Eventos ventana bloqueante (Taller -> Asesor)
    document.getElementById("lpBloqChips").addEventListener("click", (e) => {
        const b = e.target.closest("[data-lp-resp]");
        if (b) document.getElementById("lpBloqResp").value = b.dataset.lpResp;
    });
    document.getElementById("lpBtnVozResp").addEventListener("click", (e) => {
        toggleVoz(document.getElementById("lpBloqResp"), e.currentTarget, document.getElementById("lpBloqEst"));
    });
    document.getElementById("lpBtnEnterado").addEventListener("click", () => atenderActivo(false, false));
    document.getElementById("lpBtnResponder").addEventListener("click", () => atenderActivo(true, false));

    // Bandeja
    const cerrarBand = () => document.getElementById("modalLepaAsesorBandeja").classList.remove("abierto");
    document.getElementById("lpCerrarBandeja").addEventListener("click", cerrarBand);
    document.getElementById("lpNuevoDesdeBandeja").addEventListener("click", () => { cerrarBand(); abrirModalMensajeAsesor(null); });
    document.getElementById("lpVerPendientesBtn").addEventListener("click", () => {
        cerrarBand();
        mostrarSiguientePendiente(true);
    });
}

async function enviarMensaje({ para, texto, cita = null, esRespuestaDe = "" }) {
    const newRef = push(ref(dbRef, "mensajes_lepa"));
    await set(newRef, {
        id: newRef.key,
        de: miId,
        deNombre: miNombre,
        para,
        paraNombre: nombreDestino(para),
        folio: String(cita?.Folio || cita?.folio || cita?.orden || ""),
        vehiculo: String(cita?.Vehiculo || cita?.vehiculo || cita?.auto || ""),
        placas: String(cita?.Placas || cita?.placas || cita?.vin || ""),
        cliente: String(cita?.Cliente || cita?.cliente || ""),
        texto,
        esRespuestaDe,
        estado: "pendiente",
        ts: Date.now(),
        hora: horaAhora(),
        atendidoTs: null,
        respuestaTexto: ""
    });
}

function mostrarSiguientePendiente(forzarMostrar = false) {
    const ovBloq = document.getElementById("modalLepaAsesorBloqueo");
    const cardFloat = document.getElementById("lpFloatAviso");
    if (!ovBloq || !cardFloat) return;

    if (colaPendientes.length === 0) {
        mensajeActivo = null;
        detenerDictado();
        ovBloq.classList.remove("abierto");
        cardFloat.classList.remove("abierto");
        return;
    }

    const msg = colaPendientes[0];
    const esNuevo = !sonidoTocado.has(msg.id);
    mensajeActivo = msg;

    // Si es un aviso de Taller hacia Asesor y modoFlotante estÃ¡ en false -> bloqueante; todo lo demÃ¡s -> flotante no bloqueante
    const usarBloqueante = !modoFlotante && String(msg.de || "").startsWith("taller:");

    const infoVeh = [
        msg.vehiculo ? `<strong>${esc(msg.vehiculo)}</strong>` : "",
        msg.placas ? `<strong>${esc(msg.placas)}</strong>` : "",
        msg.folio ? `Folio/Orden ${esc(msg.folio)}` : "",
        msg.cliente ? esc(msg.cliente) : ""
    ].filter(Boolean).join(" Â· ");

    if (usarBloqueante) {
        cardFloat.classList.remove("abierto");
        document.getElementById("lpBloqAvatar").innerHTML = avatarLepaMsg(true);
        document.getElementById("lpBloqCola").textContent = colaPendientes.length > 1
            ? `MENSAJE OFICIAL DE LEPA (${colaPendientes.length} PENDIENTES) Â· TALLER`
            : "MENSAJE OFICIAL DE LEPA Â· TALLER";
        document.getElementById("lpBloqTitulo").textContent = msg.esRespuestaDe
            ? `Respuesta de ${msg.deNombre || msg.de}`
            : `Aviso de ${msg.deNombre || msg.de}`;
        document.getElementById("lpBloqMeta").textContent = `Enviado a las ${msg.hora || "-"}`;

        const veh = document.getElementById("lpBloqVehiculo");
        veh.classList.toggle("oculto", !infoVeh);
        if (infoVeh) veh.innerHTML = infoVeh;

        document.getElementById("lpBloqTexto").textContent = msg.texto || "";
        document.getElementById("lpBloqResp").value = "";
        document.getElementById("lpBloqEst").textContent = "";
        ovBloq.classList.add("abierto");
    } else {
        ovBloq.classList.remove("abierto");
        if (!esNuevo && !forzarMostrar && !cardFloat.classList.contains("abierto")) return;
        document.getElementById("lpFloatAvatar").innerHTML = avatarLepaMsg(true);
        document.getElementById("lpFloatCola").textContent = colaPendientes.length > 1
            ? `MENSAJE LEPA (1 DE ${colaPendientes.length})`
            : "MENSAJE LEPA";
        document.getElementById("lpFloatTitulo").textContent = msg.esRespuestaDe
            ? `Respuesta de ${msg.deNombre || msg.de}`
            : `De: ${msg.deNombre || msg.de}`;
        document.getElementById("lpFloatMeta").textContent = `Recibido a las ${msg.hora || "-"}`;

        const veh = document.getElementById("lpFloatVeh");
        veh.classList.toggle("oculto", !infoVeh);
        if (infoVeh) veh.innerHTML = infoVeh;

        document.getElementById("lpFloatTexto").textContent = msg.texto || "";
        document.getElementById("lpFloatResp").value = "";
        document.getElementById("lpFloatEst").textContent = "";
        cardFloat.classList.add("abierto");
    }

    if (esNuevo) {
        sonidoTocado.add(msg.id);
        reproducirChime();
    }
}

async function atenderActivo(conRespuesta, desdeFlotante) {
    if (!mensajeActivo || !dbRef) return;
    detenerDictado();
    const msg = mensajeActivo;
    const taId = desdeFlotante ? "lpFloatResp" : "lpBloqResp";
    const estId = desdeFlotante ? "lpFloatEst" : "lpBloqEst";
    const b1 = document.getElementById(desdeFlotante ? "lpBtnFloatEnterado" : "lpBtnEnterado");
    const b2 = document.getElementById(desdeFlotante ? "lpBtnFloatResponder" : "lpBtnResponder");

    const resp = document.getElementById(taId).value.trim();
    if (conRespuesta && !resp) {
        document.getElementById(estId).textContent = "Escribe o dicta tu respuesta (o presiona Enterado).";
        return;
    }

    b1.disabled = true; b2.disabled = true;
    try {
        await update(ref(dbRef, `mensajes_lepa/${msg.id}`), {
            estado: "atendido",
            atendidoTs: Date.now(),
            atendidoHora: horaAhora(),
            respuestaTexto: conRespuesta ? resp : "Enterado / Atendido"
        });
        if (conRespuesta && resp && msg.de && msg.de !== miId) {
            await enviarMensaje({
                para: msg.de,
                texto: resp,
                cita: { Folio: msg.folio, Vehiculo: msg.vehiculo, Placas: msg.placas, Cliente: msg.cliente },
                esRespuestaDe: msg.id
            });
        }
        colaPendientes = colaPendientes.filter(m => m.id !== msg.id);
        mostrarSiguientePendiente(true);
    } catch (err) {
        console.error(err);
        document.getElementById(estId).textContent = "Error al guardar. Reintenta.";
    } finally {
        b1.disabled = false; b2.disabled = false;
    }
}

function renderBandeja() {
    const cont = document.getElementById("lpBandejaLista");
    const btnPend = document.getElementById("lpVerPendientesBtn");
    if (!cont) return;

    if (btnPend) {
        btnPend.style.display = colaPendientes.length > 0 ? "inline-block" : "none";
        btnPend.textContent = `ðŸ”” Ver pendiente (${colaPendientes.length})`;
    }

    const mios = mensajesCache
        .filter(m => m.de === miId || m.para === miId)
        .sort((a, b) => (b.ts || 0) - (a.ts || 0))
        .slice(0, 40);

    if (mios.length === 0) {
        cont.innerHTML = `<div style="padding:18px; text-align:center; color:#6e655c; font-size:0.82rem;">Sin mensajes recientes todavÃ­a.</div>`;
        return;
    }

    cont.innerHTML = mios.map(m => {
        const propio = m.de === miId;
        const est = m.estado === "atendido"
            ? `âœ“ Atendido ${m.atendidoHora || ""}${m.respuestaTexto ? ` Â· "${m.respuestaTexto}"` : ""}`
            : "â³ Pendiente de atender";
        return `
            <div class="lp-bandeja-it ${propio ? "propio" : "recibido"}">
                <div style="display:flex; justify-content:space-between; font-size:0.78rem;">
                    <span>${propio ? `Para: <strong>${esc(m.paraNombre || m.para)}</strong>` : `De: <strong>${esc(m.deNombre || m.de)}</strong>`}</span>
                    <span style="color:#6e655c;">${esc(m.hora || "")}</span>
                </div>
                ${(m.vehiculo || m.placas || m.cliente) ? `<div style="font-size:0.74rem; color:#6e655c;">${esc([m.cliente, m.vehiculo, m.placas].filter(Boolean).join(" Â· "))}</div>` : ""}
                <div style="font-size:0.84rem; font-weight:600; margin-top:4px;">${esc(m.texto)}</div>
                <div style="font-size:0.72rem; margin-top:4px; color:${m.estado === "atendido" ? "#365235" : "#9a6309"}; font-weight:700;">${esc(est)}</div>
            </div>
        `;
    }).join("");
}

export function abrirModalMensajeAsesor(cita = null, destinoSugerido = "") {
    montarDom();
    contextoEnvio = cita;
    const av = document.getElementById("lpEnvAvatar");
    if (av) av.innerHTML = avatarLepaMsg(false);

    const sel = document.getElementById("lpEnvDestino");
    const opts = DESTINATARIOS.filter(d => d.id !== miId);
    sel.innerHTML = opts.map(d => `<option value="${d.id}">${esc(d.nombre)}</option>`).join("");

    if (destinoSugerido && opts.some(o => o.id === destinoSugerido)) {
        sel.value = destinoSugerido;
    } else if (cita) {
        const tec = String(cita.tecnico || "").trim().toLowerCase();
        const ase = String(cita.Asesor || cita.asesor || "").toUpperCase();
        if (miRol === "citas") {
            if (ase.includes("JARED")) sel.value = "asesor:jared";
            else if (ase.includes("EUGENIA")) sel.value = "asesor:eugenia";
            else sel.value = "refacciones:area";
        } else if (tec && opts.some(o => o.id === `taller:${tec}`)) {
            sel.value = `taller:${tec}`;
        } else {
            sel.value = opts[0]?.id || "";
        }
    } else {
        const defaultPorRol = {
            citas: "refacciones:area",
            refacciones: "citas:control",
            garantias: "citas:control",
            asesor: "taller:jefe"
        };
        const def = defaultPorRol[miRol];
        sel.value = opts.some(o => o.id === def) ? def : (opts[0]?.id || "");
    }

    const ctxEl = document.getElementById("lpAsesorEnvCtx");
    if (cita) {
        const partes = [cita.Cliente || cita.cliente, cita.Vehiculo || cita.auto, cita.Placas || cita.vin, cita.Folio || cita.orden].filter(Boolean);
        ctxEl.textContent = partes.join(" Â· ");
    } else {
        ctxEl.textContent = "Aviso flotante con sonido Â· Dictado por voz disponible.";
    }

    document.getElementById("lpEnvTexto").value = "";
    document.getElementById("lpEnvEstado").textContent = "";
    document.getElementById("modalLepaAsesorEnviar").classList.add("abierto");
}

export function abrirBandejaAsesor() {
    montarDom();
    const av = document.getElementById("lpBandAvatar");
    if (av) av.innerHTML = avatarLepaMsg(false);
    renderBandeja();
    document.getElementById("modalLepaAsesorBandeja").classList.add("abierto");
}

export function abrirGuiaAsesor() { /* guÃ­a silenciosa para no interrumpir */ }

// API unificada para Citas, CRM, Refacciones, GarantÃ­as y Asesores
export function iniciarMensajeriaArea({ db, canalId, nombreVisible, rol = "citas", flotante = true, onBadgeChange = null }) {
    dbRef = db;
    miId = canalId;
    miNombre = nombreVisible;
    miRol = rol;
    modoFlotante = Boolean(flotante);
    badgeCallback = typeof onBadgeChange === "function" ? onBadgeChange : null;

    // Si ya estaba montado con otro rol, refrescar chips
    if (domMontado) {
        const chips = chipsDelRol();
        const envC = document.getElementById("lpEnvChips");
        const fltC = document.getElementById("lpFloatChips");
        if (envC) envC.innerHTML = chips.enviar.map(c => `<button type="button" class="lp-chip" data-lp-env="${esc(c)}">${esc(c)}</button>`).join("");
        if (fltC) fltC.innerHTML = chips.responder.map(c => `<button type="button" class="lp-chip" data-lp-resp="${esc(c)}">${esc(c)}</button>`).join("");
    } else {
        montarDom();
    }

    // Bajo consumo RTDB: solo los Ãºltimos 60 mensajes
    const qMensajes = query(ref(dbRef, "mensajes_lepa"), limitToLast(60));
    onValue(qMensajes, (snap) => {
        const raw = snap.val() || {};
        mensajesCache = Object.entries(raw)
            .map(([k, v]) => (v ? { ...v, id: v.id || k } : null))
            .filter(Boolean);

        const limite = Date.now() - 48 * 3600 * 1000;
        colaPendientes = mensajesCache
            .filter(m => m.para === miId && m.estado === "pendiente" && (m.ts || Date.now()) >= limite)
            .sort((a, b) => (a.ts || 0) - (b.ts || 0));

        if (badgeCallback) badgeCallback(colaPendientes.length);
        mostrarSiguientePendiente(false);

        if (document.getElementById("modalLepaAsesorBandeja")?.classList.contains("abierto")) {
            renderBandeja();
        }
    }, (err) => console.error("Error escuchando mensajes_lepa:", err));
}

// Compatibilidad 100% con motor_asesor.js
export function iniciarMensajeriaAsesor({ db, asesorId, asesorNombre }) {
    iniciarMensajeriaArea({
        db,
        canalId: `asesor:${String(asesorId || "").toLowerCase()}`,
        nombreVisible: `${asesorNombre} (Asesor)`,
        rol: "asesor",
        flotante: false
    });
}

