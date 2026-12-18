// =====================================================================
// ARCHIVO: lepa-gemini.js
// OBJETIVO: Conecta a Lepa con Gemini 2.5 Flash + Google Search Grounding
// SOPORTA:
//   1) URL de Cloudflare Worker (recomendado para todo el equipo en GitHub Pages)
//   2) Clave local AIza... guardada SOLO en el navegador (localStorage, nunca en GitHub)
// =====================================================================

// Cuando despliegues tu Worker (ver cloudflare-worker/README.md), pega aquí su URL:
export const LEPA_GEMINI_ENDPOINT_DEFAULT = "";

const ENDPOINT_STORAGE_KEY = "lepa_gemini_endpoint_v1";
const CACHE_STORAGE_KEY = "lepa_gemini_cache_v1";
const MODEL_DIRECTO = "gemini-2.5-flash";

export function obtenerEndpointGemini() {
    try {
        const custom = (localStorage.getItem(ENDPOINT_STORAGE_KEY) || "").trim();
        if (custom) return custom;
    } catch { /* noop */ }
    return LEPA_GEMINI_ENDPOINT_DEFAULT;
}

export function guardarEndpointGemini(valor) {
    try {
        const limpio = String(valor || "").trim().replace(/\/+$/, "");
        if (limpio) localStorage.setItem(ENDPOINT_STORAGE_KEY, limpio);
        else localStorage.removeItem(ENDPOINT_STORAGE_KEY);
    } catch { /* noop */ }
}

function fechaHoyStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function leerCache(clave) {
    try {
        const raw = JSON.parse(localStorage.getItem(CACHE_STORAGE_KEY) || "null");
        if (raw && raw.fecha === fechaHoyStr() && raw.items && raw.items[clave]) return raw.items[clave];
    } catch { /* noop */ }
    return null;
}

function guardarCache(clave, valor) {
    try {
        const hoy = fechaHoyStr();
        let raw = JSON.parse(localStorage.getItem(CACHE_STORAGE_KEY) || "null");
        if (!raw || raw.fecha !== hoy || !raw.items) raw = { fecha: hoy, items: {} };
        const keys = Object.keys(raw.items);
        if (keys.length > 40) delete raw.items[keys[0]];
        raw.items[clave] = valor;
        localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(raw));
    } catch { /* noop */ }
}

function escapar(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function formatearMarkdownBasico(texto) {
    return escapar(texto)
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>")
        .replace(/\n/g, "<br>");
}

function construirHtmlRespuesta(respuesta, fuentes) {
    const fuentesHtml = Array.isArray(fuentes) && fuentes.length > 0
        ? `<div style="margin-top:6px; padding-top:5px; border-top:1px solid rgba(84,74,63,0.14); font-size:10px;">
                <strong>Fuentes Google:</strong>
                ${fuentes.map(f => `<a href="${escapar(f.url)}" target="_blank" rel="noopener noreferrer" class="lepa-google-link" style="margin-right:6px;">↗ ${escapar(f.titulo)}</a>`).join("")}
           </div>`
        : "";

    return `<div style="font-size:10px; font-weight:800; color:#547a53; letter-spacing:0.4px; margin-bottom:3px;">✨ GEMINI + GOOGLE</div>${formatearMarkdownBasico(respuesta)}${fuentesHtml}`;
}

export async function consultarLepaGemini({ pregunta, rol = "Postventa Hyundai", nombre = "" }) {
    const q = String(pregunta || "").trim();
    if (!q) return null;

    const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(q + " Hyundai")}`;
    const configVal = obtenerEndpointGemini();

    if (!configVal) {
        return {
            ok: false,
            sinConfigurar: true,
            modo: "pensando",
            html: `
                No tengo ese dato en tu tablero, pero puedes consultarlo directo en Google:<br>
                <a href="${googleUrl}" target="_blank" rel="noopener noreferrer" class="lepa-google-link">🔎 Buscar “${escapar(q)}” en Google</a>
                <div style="font-size:10px; opacity:0.78; margin-top:5px;">Tip: pega tu URL de Worker o tu clave local de Google AI Studio en la pestaña <strong>Lepa 😎</strong> para que yo te conteste aquí mismo con Gemini + Google.</div>
            `
        };
    }

    const cacheKey = `${rol.toLowerCase()}::${q.toLowerCase()}`;
    const cached = leerCache(cacheKey);
    if (cached) return cached;

    try {
        const ctrl = new AbortController();
        const tId = setTimeout(() => ctrl.abort(), 16000);
        let respuesta = "";
        let fuentes = [];

        // MODO B: Clave directa AIza... guardada solo en localStorage de esta PC
        if (configVal.startsWith("AIza")) {
            const systemInstruction =
                `Eres Lepa, una tortuguita azul con lentes oscuros amigable, práctica y experta que apoya al equipo de postventa de Hyundai Coatzacoalcos (México). ` +
                `Estás ayudando a ${nombre || "compañero"} (rol: ${rol}). ` +
                `Responde en español de México de forma clara, directa y útil en máximo 4 a 6 líneas o viñetas cortas. ` +
                `Usa Google Search cuando haga falta confirmar datos técnicos, códigos OBD-II, aceites o especificaciones Hyundai.`;

            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_DIRECTO}:generateContent?key=${encodeURIComponent(configVal)}`;
            const res = await fetch(apiUrl, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    system_instruction: { parts: [{ text: systemInstruction }] },
                    contents: [{ role: "user", parts: [{ text: q }] }],
                    tools: [{ google_search: {} }],
                    generationConfig: { temperature: 0.4, maxOutputTokens: 420 }
                }),
                signal: ctrl.signal
            });
            clearTimeout(tId);

            const data = await res.json();
            if (!res.ok) throw new Error(data?.error?.message || "Error Gemini API");

            const candidate = data?.candidates?.[0];
            respuesta = (candidate?.content?.parts || []).map(p => p.text || "").join("\n").trim();
            const chunks = candidate?.groundingMetadata?.groundingChunks || [];
            const vistas = new Set();
            for (const ch of chunks) {
                const uri = ch?.web?.uri;
                const title = ch?.web?.title;
                if (uri && title && !vistas.has(uri)) {
                    vistas.add(uri);
                    fuentes.push({ titulo: title, url: uri });
                    if (fuentes.length >= 3) break;
                }
            }
        }
        // MODO A: Cloudflare Worker (seguro para todo el equipo en GitHub Pages)
        else {
            const res = await fetch(configVal, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ pregunta: q, rol, nombre }),
                signal: ctrl.signal
            });
            clearTimeout(tId);

            const data = await res.json();
            if (!res.ok || !data?.ok || !data?.respuesta) {
                throw new Error(data?.error || "Sin respuesta del Worker");
            }
            respuesta = data.respuesta;
            fuentes = data.fuentes || [];
        }

        if (!respuesta) throw new Error("Respuesta vacía");

        const resultado = {
            ok: true,
            modo: "hablando",
            html: construirHtmlRespuesta(respuesta, fuentes)
        };
        guardarCache(cacheKey, resultado);
        return resultado;
    } catch (err) {
        console.warn("Lepa Gemini fallback:", err);
        return {
            ok: false,
            modo: "pensando",
            html: `
                No pude conectar con Gemini ahorita (${escapar(err?.message || "revisa tu clave/URL")}), pero aquí tienes la búsqueda directa en Google:<br>
                <a href="${googleUrl}" target="_blank" rel="noopener noreferrer" class="lepa-google-link">🔎 Buscar “${escapar(q)}” en Google</a>
            `
        };
    }
}
