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

  // Decide qué es cada evento por su nombre. Importa el orden: «Policlínico San Lázaro» es consulta, no quirófano.
  const SITIOS = [["santa isabel", "santaisabel"], ["san lazaro", "sanlazaro"], ["cruz roja", "cruzroja"], ["huvm", "huvm"]];
  function clasificar(titulo, delPlanning) {
    const t = titulo.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (/salient/.test(t)) return "saliente";
    if (/\bguardia\b/.test(t) && !/sin guardia/.test(t)) return "guardia";
    if (/libranza|libre disposicion|vacaciones/.test(t)) return "libre";
    if (/sesion clinica|reunion jefe/.test(t) || (delPlanning && /\b(sesion|reunion)\b/.test(t))) return "sesion";
    if (/policlinico|\bpoli\b|\byesos\b|ambulatorio|\bceem\b/.test(t)) return "consulta";
    const sitio = SITIOS.find(([nombre]) => t.includes(nombre));
    if (sitio) return sitio[1];
    if (/quirofano|\bq\d{1,3}\b/.test(t)) return "quirofano";
    return delPlanning ? "consulta" : "personal";
  }
  const QUIROFANOS = ["quirofano", ...SITIOS.map(([, clase]) => clase)];
  const esTurno = (e, t) => (t === "quirofano" ? QUIROFANOS.includes(e.clase) : e.clase === t);
  const ORDEN = ["guardia", "saliente", ...QUIROFANOS, "consulta", "sesion", "libre", "personal"];

  // «SAN LÁZARO Q3» se lee mejor como «San Lázaro Q3». Las siglas se quedan igual.
  function nombreLegible(titulo) {
    if (titulo !== titulo.toUpperCase()) return titulo;
    return titulo.replace(/\p{L}+\d*/gu, (p) => {
      if (/^(HUVM|CEEM|PAP|SJ|CA|Q\d+)$/.test(p)) return p;
      if (/^(Y|DE|DEL|LA|EL|EN)$/.test(p)) return p.toLowerCase();
      return { REUNION: "Reunión", SESION: "Sesión", CLINICA: "Clínica" }[p] || p[0] + p.slice(1).toLowerCase();
    });
  }

  // El planning trae a los compañeros en la descripción: título, «Programados» y nombres separados por comas.
  function leerCompaneros(e) {
    const lineas = (e.description || "").replace(/<[^>]*>/g, "\n").split(/\\+n|\n/).map((l) => l.replace(/\\+,/g, ",").trim());
    return lineas.filter((l) => l !== (e.summary || "").trim())
      .flatMap((l) => l.split(",")).map((n) => n.trim().replace(/\s+/g, " "))
      .filter((n) => n.includes(" ")); // Los encabezados son de una sola palabra.
  }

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
    const unicos = new Map(); // El mismo evento puede llegar por dos calendarios: vale el que trae compañeros.
    for (const e of copia?.eventos || []) {
      const clave = `${e.titulo}|${e.inicio}|${e.fin}`;
      if (!unicos.has(clave) || (e.companeros?.length && !unicos.get(clave).companeros?.length)) unicos.set(clave, e);
    }
    const eventos = [...unicos.values()].map((e) => {
      const clase = clasificar(e.titulo, e.delPlanning);
      const conEquipo = clase === "guardia" || QUIROFANOS.includes(clase);
      return { ...e, clase, titulo: nombreLegible(e.titulo), companeros: conEquipo ? (e.companeros || []).map(nombreLegible) : [] };
    });
    for (const e of eventos) for (const d of diasDe(e)) porDia.set(d, [...(porDia.get(d) || []), e]);
    for (const l of porDia.values()) l.sort((a, b) => ORDEN.indexOf(a.clase) - ORDEN.indexOf(b.clase) || b.todoElDia - a.todoElDia || new Date(a.inicio) - new Date(b.inicio));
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
          // El planning del hospital llega como calendario suscrito por enlace.
          .then((l) => l.map((e) => ({ ...e, delPlanning: c.id.endsWith("@import.calendar.google.com") })))
          .catch((e) => { if (e.estado === 404) return []; throw e; })));
      if (mia !== ronda) return;
      const eventos = listas.flat()
        .filter((e) => e.status !== "cancelled" && !eventoAutomatico(e) && e.start && e.end && !e.attendees?.some((a) => a.self && a.responseStatus === "declined"))
        .map((e) => ({ titulo: e.summary || "Sin título", todoElDia: !!e.start.date, inicio: e.start.date || e.start.dateTime, fin: e.end.date || e.end.dateTime, delPlanning: e.delPlanning, companeros: e.delPlanning ? leerCompaneros(e) : [] }));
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
    tiene: (d, t) => (porDia.get(d) || []).some((e) => esTurno(e, t)),
    esQuirofano: (e) => esTurno(e, "quirofano"),
    dias: () => [...porDia.keys()],
    estado: () => ({ conectado: vigente(), hora: copia?.hora, error }),
  };
})();
