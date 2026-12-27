"use strict";

// Identificador público de la aplicación en Google Cloud. No es una contraseña.
// Si está vacío, la página no muestra nada de Google Calendar.
const GOOGLE_CLIENTE = "625882317197-bv5ocv39jrg8f1sjv2ahh7ruovumvd64.apps.googleusercontent.com";

const calendario = (() => {
  const API = "https://www.googleapis.com/calendar/v3";
  const PERMISO = "https://www.googleapis.com/auth/calendar.readonly";
  const CLAVE_TOKEN = "mi-dia-a-dia-google-token";
  const CLAVE_EVENTOS = "mi-dia-a-dia-google-eventos";
  const CADA = 2 * 60 * 1000;

  // Colores que Google Calendar permite poner a un evento suelto.
  const COLORES = ["", "#7986cb", "#33b679", "#8e24aa", "#e67c73", "#f6bf26", "#f4511e", "#039be5", "#616161", "#3f51b5", "#0b8043", "#d50000"];

  let token = null; // { valor, caduca }
  let copia = null; // { hora, eventos }
  let porDia = new Map();
  let cliente = null;
  let error = "";
  let cargando = false;
  let ronda = 0; // Descarta respuestas que llegan después de desconectar.
  let alCambiar = () => {};

  const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  const escribir = (k, v) => {
    try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch { /* sin espacio: sigue en memoria */ }
  };
  const vigente = () => !!token && token.caduca > Date.now() + 30000;

  // «Guardia trauma» cuenta como guardia; «Saliente de guardia» o «Sin guardia», no.
  const esGuardia = (t) => /(^|[^\p{L}])guardia([^\p{L}]|$)/iu.test(t) && !/salient|sin guardia/i.test(t);

  // «Quirófano» o un nombre que acaba en Q y número, como «Hospital Q3».
  const esQuirofano = (t) => /quir[oó]fano/i.test(t) || /(^|\s)Q\d{1,3}$/.test(t.trim());

  // Lo que Google añade solo: festivos, fases de la luna, cumpleaños de contactos...
  const calendarioAutomatico = (c) => /@group\.v\.calendar\.google\.com$/.test(c.id);
  const eventoAutomatico = (e) => e.eventType === "birthday" && (!!e.birthdayProperties?.contact || e.birthdayProperties?.type === "self");

  function diasDe(e) {
    if (e.todoElDia) {
      const r = [];
      for (let d = e.inicio; d < e.fin && r.length < 400; d = sumar(d, 1)) r.push(d);
      return r;
    }
    const ini = new Date(e.inicio), fin = new Date(e.fin);
    // Lo que dura hasta 24 h (una guardia, una cena) pertenece al día en que empieza.
    if (fin - ini <= 864e5) return [iso(ini)];
    const ultimo = iso(new Date(fin - 1)), r = [];
    for (let d = iso(ini); d <= ultimo && r.length < 400; d = sumar(d, 1)) r.push(d);
    return r;
  }
  function indexar() {
    porDia = new Map();
    for (const e of copia?.eventos || []) for (const d of diasDe(e)) porDia.set(d, [...(porDia.get(d) || []), e]);
    for (const l of porDia.values()) l.sort((a, b) => b.todoElDia - a.todoElDia || new Date(a.inicio) - new Date(b.inicio));
  }

  async function pedir(ruta, parametros) {
    const elementos = [];
    let pagina = "";
    do {
      const q = new URLSearchParams({ ...parametros, ...(pagina && { pageToken: pagina }) });
      const r = await fetch(`${API}${ruta}?${q}`, { headers: { Authorization: `Bearer ${token?.valor}` } });
      if (!r.ok) throw Object.assign(new Error("google"), { estado: r.status });
      const j = await r.json();
      elementos.push(...(j.items || []));
      pagina = j.nextPageToken;
    } while (pagina);
    return elementos;
  }

  async function actualizar() {
    if (!vigente() || cargando) return;
    const mia = ++ronda;
    cargando = true;
    try {
      const d = hoy();
      const rango = { timeMin: fecha(sumar(d, -186)).toISOString(), timeMax: fecha(sumar(d, 400)).toISOString() };
      const calendarios = (await pedir("/users/me/calendarList", { maxResults: 250 })).filter((c) => (c.selected || c.primary) && !calendarioAutomatico(c));
      const listas = await Promise.all(calendarios.map((c) =>
        pedir(`/calendars/${encodeURIComponent(c.id)}/events`, { ...rango, singleEvents: true, orderBy: "startTime", maxResults: 2500 })
          .then((l) => l.map((e) => ({ ...e, color: COLORES[e.colorId] || c.backgroundColor })))
          .catch((e) => { if (e.estado === 404) return []; throw e; })));
      if (mia !== ronda) return;
      const eventos = listas.flat()
        .filter((e) => e.status !== "cancelled" && !eventoAutomatico(e) && e.start && e.end && !e.attendees?.some((a) => a.self && a.responseStatus === "declined"))
        .map((e) => ({ titulo: e.summary || "Sin título", todoElDia: !!e.start.date, inicio: e.start.date || e.start.dateTime, fin: e.end.date || e.end.dateTime, color: /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : "#039be5" }));
      copia = { hora: Date.now(), eventos };
      error = "";
      indexar();
      escribir(CLAVE_EVENTOS, copia);
    } catch (e) {
      if (mia !== ronda) return;
      if (e.estado === 401) { token = null; escribir(CLAVE_TOKEN, null); }
      else if (e.estado === 403) error = "Google no ha dado acceso al calendario. Comprueba que la API de Google Calendar está activada.";
      else error = "No se ha podido leer Google Calendar. Se volverá a intentar en unos minutos.";
    } finally {
      if (mia === ronda) { cargando = false; alCambiar(); }
    }
  }

  function conectar() {
    if (!cliente) { error = "Google todavía no ha cargado. Espera un momento y vuelve a intentarlo."; return alCambiar(); }
    cliente.requestAccessToken();
  }
  function desconectar() {
    ronda++;
    cargando = false;
    if (token && window.google?.accounts) google.accounts.oauth2.revoke(token.valor, () => {});
    token = null; copia = null; error = "";
    escribir(CLAVE_TOKEN, null);
    escribir(CLAVE_EVENTOS, null);
    indexar();
    alCambiar();
  }
  function recibir(r) {
    if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, PERMISO)) {
      error = "No se ha dado permiso para ver el calendario.";
      return alCambiar();
    }
    token = { valor: r.access_token, caduca: Date.now() + Number(r.expires_in) * 1000 };
    escribir(CLAVE_TOKEN, token);
    error = "";
    alCambiar();
    actualizar();
  }

  function iniciar(fn) {
    if (!GOOGLE_CLIENTE) return;
    alCambiar = fn;
    token = leer(CLAVE_TOKEN);
    copia = leer(CLAVE_EVENTOS);
    if (!Array.isArray(copia?.eventos)) copia = null;
    indexar();
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.onload = () => {
      cliente = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENTE, scope: PERMISO, callback: recibir,
        error_callback: (e) => {
          error = e.type === "popup_failed_to_open" ? "El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes para esta página." : "";
          alCambiar();
        },
      });
    };
    document.head.append(s);
    actualizar();
    setInterval(() => { if (!document.hidden) { if (vigente()) actualizar(); else alCambiar(); } }, CADA);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) actualizar(); });
  }

  return {
    activo: !!GOOGLE_CLIENTE, iniciar, conectar, desconectar, actualizar,
    eventos: (d) => porDia.get(d) || [],
    esQuirofano: (e) => esQuirofano(e.titulo),
    guardia: (d) => (porDia.get(d) || []).some((e) => esGuardia(e.titulo)),
    quirofano: (d) => (porDia.get(d) || []).some((e) => esQuirofano(e.titulo)),
    dias: () => [...porDia.keys()],
    estado: () => ({ conectado: vigente(), hora: copia?.hora, error }),
  };
})();
