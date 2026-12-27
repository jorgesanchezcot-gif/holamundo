"use strict";

const CLAVE = "mi-dia-a-dia";
const TURNOS = {
  guardia: ["Guardia", "Gua"], quirofano: ["Quirófano", "Qx"], consulta: ["Consulta", "Con"],
  planta: ["Planta", "Pla"], sesion: ["Sesión", "Ses"], vacaciones: ["Vacaciones", "Vac"],
};
const REGIONES = ["Cadera", "Rodilla", "Pie y tobillo", "Hombro y codo", "Mano y muñeca", "Columna", "Pelvis", "Infantil", "Tumores", "Otra"];
const ROLES = ["Primer cirujano", "Primer ayudante", "Segundo ayudante", "Observador"];
const AREAS = ["Casa", "Hospital", "Estudio", "Papeleo", "Personal"];
const GASTOS = ["Casa", "Comida", "Transporte", "Ocio", "Formación", "Otros"];
const DIAS_SEMANA = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
const INGRESOS = ["Nómina", "Guardias", "Otros"];

/* ---------- Fechas (siempre en hora local, como "AAAA-MM-DD") ---------- */
const dos = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const fecha = (s) => { const [a, m, d] = s.split("-").map(Number); return new Date(a, m - 1, d, 12); };
const sumar = (s, n) => { const d = fecha(s); d.setDate(d.getDate() + n); return iso(d); };
const hoy = () => iso(new Date());
const formato = (s, op) => new Intl.DateTimeFormat("es-ES", op).format(fecha(s));
const corta = (s) => formato(s, { weekday: "short", day: "numeric", month: "short" });
const mayuscula = (s) => s[0].toUpperCase() + s.slice(1);
const nombreMes = (mes) => mayuscula(formato(`${mes}-01`, { month: "long", year: "numeric" }));
const moverMes = (mes, n) => { const d = fecha(`${mes}-01`); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };

/* ---------- Dinero (en céntimos) ---------- */
const euros = (c) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", useGrouping: "always" }).format(c / 100);
function centimos(texto) {
  let t = texto.replace(/[\s€]/g, "");
  if (t.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  return /^\d{1,9}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN;
}

/* ---------- Datos ---------- */
const VACIO = () => ({ version: 1, turnos: {}, operaciones: [], planes: [], movimientos: [], objetivos: [], tareas: [], compra: [] });

// Comprueba y limpia lo que viene del almacenamiento o de una copia restaurada.
function validar(x) {
  if (!x || typeof x !== "object" || x.version !== 1) throw new Error("formato");
  const esFecha = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(fecha(s)) === s;
  const T = (v) => typeof v === "string";
  const F = (v) => v === "" || esFecha(v);
  const N = (v) => Number.isSafeInteger(v) && v >= 0;
  const B = (v) => typeof v === "boolean";
  const lista = (nombre, campos) => {
    if (!Array.isArray(x[nombre])) throw new Error("formato");
    return x[nombre].map((o) => {
      const r = { id: crypto.randomUUID() };
      for (const [k, ok] of Object.entries(campos)) {
        if (!o || !ok(o[k])) throw new Error("formato");
        r[k] = o[k];
      }
      return r;
    });
  };
  const turnos = {};
  for (const [d, ts] of Object.entries(x.turnos || {})) {
    if (!esFecha(d) || !Array.isArray(ts)) throw new Error("formato");
    const buenos = Object.keys(TURNOS).filter((t) => ts.includes(t));
    if (buenos.length) turnos[d] = buenos;
  }
  return {
    version: 1, turnos,
    operaciones: lista("operaciones", { fecha: esFecha, intervencion: T, region: T, rol: T }),
    planes: lista("planes", { titulo: T, fecha: F, hora: T, hecho: B }),
    movimientos: lista("movimientos", { fecha: esFecha, tipo: (v) => v === "gasto" || v === "ingreso", concepto: T, categoria: T, importe: N }),
    objetivos: lista("objetivos", { nombre: T, meta: (v) => N(v) && v > 0, ahorrado: N }),
    tareas: lista("tareas", { texto: T, area: T, fecha: F, hecha: F }),
    compra: lista("compra", { texto: T, hecho: B }),
  };
}

let datos = VACIO();
let bloqueado = false; // Si lo guardado no se puede leer, no se sobrescribe.
function cargar() {
  try {
    const crudo = localStorage.getItem(CLAVE);
    datos = crudo ? validar(JSON.parse(crudo)) : VACIO();
    bloqueado = false;
  } catch {
    bloqueado = true;
  }
}
function guardar() {
  if (bloqueado) return avisar("No se ha guardado: los datos de este navegador no se pueden leer. Restaura una copia.");
  try { localStorage.setItem(CLAVE, JSON.stringify(datos)); }
  catch { avisar("El navegador no ha dejado guardar los cambios. Descarga una copia antes de cerrar."); }
}
// Todo cambio pasa por aquí. Con mensaje, se puede deshacer.
function cambiar(fn, mensaje) {
  const antes = JSON.stringify(datos);
  fn(datos);
  if (mensaje) avisar(mensaje, () => { datos = JSON.parse(antes); guardar(); pintar(); });
  guardar();
  pintar();
}
const nuevo = (nombre, obj) => cambiar((d) => d[nombre].push({ id: crypto.randomUUID(), ...obj }));
const borrar = (nombre, id, mensaje) => cambiar((d) => { d[nombre] = d[nombre].filter((o) => o.id !== id); }, mensaje);
const editar = (nombre, id, cambios) => cambiar((d) => Object.assign(d[nombre].find((o) => o.id === id), cambios));

/* ---------- Turnos ---------- */
const marcado = (d, t) => (datos.turnos[d] || []).includes(t);
const hay = (d, t) => marcado(d, t) || calendario.tiene(d, t);
// Días con ese turno a partir de una fecha, apuntados aquí o en Google.
const proximos = (t, desde) => [...new Set([...Object.keys(datos.turnos), ...calendario.dias()])].filter((d) => d >= desde && hay(d, t)).sort();
const turnosDe = (d) => Object.keys(TURNOS).filter((t) => hay(d, t));
const saliente = (d) => hay(sumar(d, -1), "guardia");
const planesDe = (d) => datos.planes.filter((p) => p.fecha === d && !p.hecho);
const porFecha = (a, b) => (a.fecha + (a.hora || "")).localeCompare(b.fecha + (b.hora || ""));

/* ---------- Utilidades de pantalla ---------- */
function h(etiqueta, props, ...hijos) {
  const e = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...hijos.flat(3).filter((x) => x != null && x !== false));
  return e;
}
let relojAviso;
function avisar(texto, deshacer) {
  clearTimeout(relojAviso);
  const caja = document.getElementById("aviso");
  const cerrar = () => caja.replaceChildren();
  caja.replaceChildren(h("div", {}, h("span", {}, texto),
    h("button", { type: "button", onclick: () => { cerrar(); if (deshacer) deshacer(); } }, deshacer ? "Deshacer" : "Cerrar")));
  relojAviso = setTimeout(cerrar, 8000);
}
const campo = (texto, clase, control) => h("label", { class: clase }, texto, control);
const opciones = (nombre, lista, foco) => h("select", { name: nombre, "data-foco": foco }, lista.map((o) => h("option", {}, o)));
const quitar = (que, accion) => h("button", { type: "button", class: "quitar", "aria-label": `Quitar ${que}`, onclick: accion }, "×");
const vacio = (t) => h("p", { class: "vacio" }, t);
const seccion = (titulo, ...hijos) => h("section", {}, h("h2", {}, titulo), hijos);
function formulario(alEnviar, ...hijos) {
  return h("form", { onsubmit: (ev) => {
    ev.preventDefault();
    const v = Object.fromEntries([...new FormData(ev.target)].map(([k, x]) => [k, x.trim()]));
    alEnviar(v, ev.target);
  } }, hijos);
}
// Lee un importe; si no vale, lo señala en el propio campo.
function importe(form, nombre) {
  const c = form.elements[nombre];
  const n = centimos(c.value);
  if (n > 0) return n;
  c.setCustomValidity("Escribe un importe mayor que cero, por ejemplo 24,50.");
  c.reportValidity();
  c.addEventListener("input", () => c.setCustomValidity(""), { once: true });
  return null;
}
function etiquetasDia(d) {
  const e = [];
  const google = calendario.eventos(d);
  if (saliente(d) && !google.some((g) => g.clase === "saliente" || g.clase === "libre")) e.push(["saliente", "Saliente", "Sal"]);
  for (const t of datos.turnos[d] || []) e.push([t, ...TURNOS[t]]);
  const n = planesDe(d).length;
  if (n) e.push(["plan", n > 1 ? `${n} planes` : "Plan", n > 1 ? `${n} pl.` : "Plan"]);
  for (const g of google) e.push(["google", g.titulo, g.titulo, g]);
  return e;
}
const LEYENDA = [["guardia", "Guardia"], ["saliente", "Saliente"], ["santaisabel", "Quirófano Santa Isabel"], ["sanlazaro", "Quirófano San Lázaro"],
  ["cruzroja", "Quirófano Cruz Roja"], ["huvm", "Quirófano HUVM"], ["quirofano", "Quirófano"], ["consulta", "Consulta"], ["planta", "Planta"],
  ["sesion", "Sesión o reunión"], ["libre", "Libre"], ["vacaciones", "Vacaciones"], ["personal", "Personal"], ["plan", "Plan"]];
// Solo lo que sale en ese mes.
function leyenda(dias) {
  const usados = new Set(dias.flatMap((d) => etiquetasDia(d).map(([t, , , evento]) => (evento ? evento.clase : t))));
  return h("ul", { class: "leyenda", "aria-label": "Colores" }, LEYENDA.filter(([t]) => usados.has(t)).map(([t, n]) =>
    h("li", {}, h("span", { class: `punto t-${t}` }), n)));
}
const MAX_ETIQUETAS = 4;
const recortar = (l) => (l.length > MAX_ETIQUETAS
  ? [...l.slice(0, MAX_ETIQUETAS - 1), h("span", { class: "turno t-plan" }, `+${l.length - MAX_ETIQUETAS + 1}`)] : l);
const pintarEtiquetas = (d) => recortar(etiquetasDia(d).map(([t, largo, corto, evento]) =>
  h("span", { title: largo, class: evento ? `turno t-google t-${evento.clase}` : `turno t-${t}` }, h("span", { class: "ent" }, largo), h("span", { class: "abr" }, corto), evento && equipo(evento))));
// Compañeros en pequeño. En el móvil no caben en la casilla y salen en el detalle del día.
const equipo = (e) => e.companeros.length > 0 && h("small", { class: "ent equipo" }, e.companeros.join(", "));

function selectorMes(mes, alCambiar, titulo = "h2") {
  return h("div", { class: "mes" }, h(titulo, {}, nombreMes(mes)),
    h("button", { type: "button", "aria-label": "Mes anterior", "data-foco": "mes-ant", onclick: () => alCambiar(moverMes(mes, -1)) }, "‹"),
    h("button", { type: "button", "aria-label": "Mes siguiente", "data-foco": "mes-sig", onclick: () => alCambiar(moverMes(mes, 1)) }, "›"));
}

/* ---------- Estado de pantalla ---------- */
const ui = { mes: hoy().slice(0, 7), mesDinero: hoy().slice(0, 7), mesHoy: hoy().slice(0, 7), diaElegido: hoy(), pincel: "guardia", tipo: "gasto", fechaPlan: "" };

/* ---------- Tareas ---------- */
function filaTarea(t) {
  const tarde = t.fecha && !t.hecha && t.fecha < hoy();
  const cuando = !t.fecha ? "" : tarde ? `Pendiente desde el ${corta(t.fecha)}` : t.fecha === hoy() ? "Hoy" : corta(t.fecha);
  return h("li", { class: t.hecha && "hecha" },
    h("label", { class: "marcar" },
      h("input", { type: "checkbox", checked: !!t.hecha, "data-foco": `t-${t.id}`, onchange: () => editar("tareas", t.id, { hecha: t.hecha ? "" : hoy() }) }),
      h("span", { class: "texto" }, t.texto, h("small", { class: tarde && "tarde" }, [t.area, cuando].filter(Boolean).join(". ")))),
    quitar(t.texto, () => borrar("tareas", t.id, "Tarea quitada.")));
}
const ordenTareas = (a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999");
function formTarea(fechaInicial) {
  return formulario((v) => nuevo("tareas", { texto: v.texto, area: v.area, fecha: v.fecha, hecha: "" }),
    campo("Nueva tarea", "ancho", h("input", { name: "texto", required: true, maxlength: 200, autocomplete: "off", "data-foco": "tarea" })),
    campo("Área", "", opciones("area", AREAS)),
    campo("Fecha", "", h("input", { name: "fecha", type: "date", value: fechaInicial })),
    h("button", { class: "principal" }, "Añadir"));
}

/* ---------- Google Calendar ---------- */
const horaDe = (x) => new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit" }).format(new Date(x));
function barraGoogle(d) {
  const { conectado, hora, error } = calendario.estado();
  const cuando = hora && `${iso(new Date(hora)) === d ? "" : `${corta(iso(new Date(hora)))}, `}${horaDe(hora)}`;
  return h("div", { class: "fila google" },
    !conectado && h("button", { type: "button", class: "principal", "data-foco": "google", onclick: calendario.conectar }, hora ? "Volver a conectar Google Calendar" : "Conectar Google Calendar"),
    (conectado || hora) && h("button", { type: "button", onclick: calendario.desconectar }, "Desconectar Google Calendar"),
    cuando && h("span", { class: "nota" }, `Actualizado: ${cuando}`),
    error && h("p", { class: "nota" }, error));
}
// Mes entero con todo: Google Calendar, turnos y planes.
function calendarioMes(d) {
  const [a, m] = ui.mesHoy.split("-").map(Number);
  const total = new Date(a, m, 0).getDate();
  const hueco = (new Date(a, m - 1, 1).getDay() + 6) % 7;
  const elegido = ui.diaElegido;
  const largo = { weekday: "long", day: "numeric", month: "long" };
  const empieza = (x, e) => !e.todoElDia && iso(new Date(e.inicio)) === x;
  const eventos = calendario.eventos(elegido);
  const turnos = etiquetasDia(elegido).filter(([t]) => t !== "google" && t !== "plan");
  const planes = planesDe(elegido).sort(porFecha);
  const linea = (punto, texto, detalle) => h("li", {}, punto, h("span", { class: "texto" }, texto, detalle && h("small", {}, detalle)));
  const diasMes = Array.from({ length: total }, (_, i) => `${ui.mesHoy}-${dos(i + 1)}`);
  return h("section", { class: "grande" },
    leyenda(diasMes),
    h("div", { class: "calendario" },
      DIAS_SEMANA.map((s) => h("span", {}, s)),
      Array.from({ length: hueco }, () => h("i")),
      diasMes.map((x) => {
        const propios = etiquetasDia(x).filter(([t]) => t !== "google" && t !== "plan");
        const suyos = planesDe(x).sort(porFecha);
        const evs = calendario.eventos(x);
        const nombres = [...propios.map(([, n]) => n), ...evs.map((e) => [e.titulo, ...e.companeros].join(", ")), ...suyos.map((p) => p.titulo)];
        return h("button", { type: "button", class: `dia${x === d ? " hoy" : ""}`, "data-foco": `m-${x}`, "aria-pressed": String(x === elegido),
          "aria-label": `${formato(x, largo)}: ${nombres.join(", ") || "sin eventos"}`,
          onclick: () => { ui.diaElegido = x; pintar(); },
        }, h("b", {}, String(fecha(x).getDate())), recortar([
          ...propios.map(([t, n, corto]) => h("span", { class: `turno t-${t}` }, h("span", { class: "ent" }, n), h("span", { class: "abr" }, corto))),
          ...evs.map((e) => h("span", { title: e.titulo, class: `turno t-google t-${e.clase}` },
            empieza(x, e) && h("span", { class: "ent" }, `${horaDe(e.inicio)} `), e.titulo, equipo(e))),
          ...suyos.map((p) => h("span", { class: "turno t-google t-plan", title: p.titulo }, p.hora && h("span", { class: "ent" }, `${p.hora} `), p.titulo)),
        ]));
      }),
      Array.from({ length: (7 - ((hueco + total) % 7)) % 7 }, () => h("i"))),
    h("h2", { class: "detalle" }, mayuscula(formato(elegido, largo))),
    eventos.length + turnos.length + planes.length ? h("ul", { class: "lista" },
      turnos.map(([t, n]) => linea(h("span", { class: `punto t-${t}` }), n)),
      eventos.map((e) => linea(h("span", { class: `punto t-${e.clase}` }), e.titulo,
        [e.todoElDia ? (e.clase === "consulta" && /\btarde\b/i.test(e.titulo) ? "Por la tarde" : "Todo el día") : empieza(elegido, e) ? `${horaDe(e.inicio)} a ${horaDe(e.fin)}` : "Continúa",
          e.companeros.length && `Con ${e.companeros.join(", ")}`].filter(Boolean).join(". "))),
      planes.map((p) => linea(h("span", { class: "punto t-plan" }), p.titulo, p.hora ? `Plan, ${p.hora}` : "Plan")))
      : vacio("Nada apuntado este día."));
}
// Las actualizaciones automáticas no deben borrar lo que se está escribiendo.
function pintarSinMolestar() {
  const escribiendo = [...vista.querySelectorAll("form input")].some((i) => i.value !== i.defaultValue)
    || (vista.contains(document.activeElement) && document.activeElement.matches("form select, form input[type=date], form input[type=time]"));
  if (!escribiendo) pintar();
}

/* ---------- Vistas ---------- */
function vistaHoy() {
  const d = hoy();
  const turnos = [saliente(d) && "saliente de guardia", ...turnosDe(d).map((t) => TURNOS[t][0].toLowerCase())].filter(Boolean);
  const proxima = proximos("guardia", sumar(d, 1))[0];
  const quirofano = proximos("quirofano", sumar(d, 1))[0];
  const dias = proxima && Math.round((fecha(proxima) - fecha(d)) / 864e5);
  const frase = [
    turnos.length ? `Tienes ${turnos.join(", ")}.` : "",
    proxima ? `Próxima guardia: ${corta(proxima)} (${dias === 1 ? "mañana" : `en ${dias} días`}).` : "No tienes próximas guardias apuntadas.",
    quirofano ? `Próximo quirófano: ${corta(quirofano)}.` : "",
  ].filter(Boolean).join(" ");
  const tareas = datos.tareas.filter((t) => (t.hecha ? t.hecha === d : t.fecha && t.fecha <= d)).sort((a, b) => !!a.hecha - !!b.hecha || ordenTareas(a, b));
  const planes = datos.planes.filter((p) => !p.hecho && p.fecha >= d).sort(porFecha).slice(0, 5);
  const m = totales(d.slice(0, 7));
  return [
    selectorMes(ui.mesHoy, (x) => { ui.mesHoy = x; ui.diaElegido = x === hoy().slice(0, 7) ? hoy() : `${x}-01`; pintar(); }, "h1"),
    h("p", { class: "entrada" }, `${mayuscula(formato(d, { weekday: "long", day: "numeric", month: "long" }))}. ${frase}`),
    calendario.activo && !calendario.estado().conectado && barraGoogle(d),
    calendarioMes(d),
    calendario.activo && calendario.estado().conectado && barraGoogle(d),
    h("div", { class: "dos" },
      seccion("Tareas de hoy", formTarea(d), tareas.length ? h("ul", { class: "lista" }, tareas.map(filaTarea)) : vacio("Nada pendiente para hoy.")),
      h("div", {},
        seccion("Próximos planes", planes.length
          ? h("ul", { class: "lista" }, planes.map((p) => h("li", {}, h("span", { class: "texto" }, p.titulo, h("small", {}, cuandoPlan(p))))))
          : vacio("Sin planes con fecha. En Ocio puedes ver qué fines de semana tienes sin guardia.")),
        seccion("Este mes", h("p", { class: "balance" }, euros(m.ingresos - m.gastos)),
          h("p", { class: "nota" }, `${euros(m.ingresos)} de ingresos y ${euros(m.gastos)} de gastos`)))),
  ];
}

function vistaTrabajo() {
  const [a, m] = ui.mes.split("-").map(Number);
  const total = new Date(a, m, 0).getDate();
  const hueco = (new Date(a, m - 1, 1).getDay() + 6) % 7;
  const dias = Array.from({ length: total }, (_, i) => `${ui.mes}-${dos(i + 1)}`);
  const cuenta = Object.entries(TURNOS).map(([t, [n]]) => [n, dias.filter((d) => hay(d, t)).length]).filter(([, n]) => n);
  const nombre = TURNOS[ui.pincel][0].toLowerCase();
  const alternar = (d) => cambiar((x) => {
    const ts = new Set(x.turnos[d] || []);
    if (!ts.delete(ui.pincel)) ts.add(ui.pincel);
    if (ts.size) x.turnos[d] = Object.keys(TURNOS).filter((t) => ts.has(t)); else delete x.turnos[d];
  });
  const quirofanos = proximos("quirofano", hoy()).slice(0, 15);
  const ops = [...datos.operaciones].sort((x, y) => y.fecha.localeCompare(x.fecha));
  const roles = ROLES.map((r) => [r, ops.filter((o) => o.rol === r).length]).filter(([, n]) => n);
  return [
    h("h1", {}, "Trabajo"),
    h("p", { class: "entrada" }, "Elige un turno y toca los días que lo tienes. Vuelve a tocar un día para quitarlo. El saliente aparece solo al día siguiente de cada guardia.",
      calendario.activo && " Las guardias, quirófanos, consultas y sesiones de Google Calendar también cuentan; esos se cambian en su calendario."),
    h("section", {},
      selectorMes(ui.mes, (x) => { ui.mes = x; pintar(); }),
      h("div", { class: "fila pinceles", role: "group", "aria-label": "Turno que vas a marcar" }, Object.entries(TURNOS).map(([t, [n]]) =>
        h("button", { type: "button", class: `t-${t}`, "aria-pressed": String(t === ui.pincel), "data-foco": `p-${t}`, onclick: () => { ui.pincel = t; pintar(); } }, n))),
      leyenda(dias),
      h("div", { class: "calendario" },
        DIAS_SEMANA.map((s) => h("span", {}, s)),
        Array.from({ length: hueco }, () => h("i")),
        dias.map((d) => {
          const puestos = etiquetasDia(d).map(([, n]) => n.toLowerCase());
          return h("button", {
            type: "button", class: `dia${d === hoy() ? " hoy" : ""}`, "data-foco": d,
            "aria-label": `${formato(d, { weekday: "long", day: "numeric", month: "long" })}: ${puestos.join(", ") || "sin turnos"}. ${marcado(d, ui.pincel) ? "Quitar" : "Poner"} ${nombre}`,
            onclick: () => alternar(d),
          }, h("b", {}, String(fecha(d).getDate())), pintarEtiquetas(d));
        }),
        Array.from({ length: (7 - ((hueco + total) % 7)) % 7 }, () => h("i"))),
      h("p", { class: "nota resumen" }, cuenta.length ? `Días este mes. ${cuenta.map(([n, c]) => `${n}: ${c}`).join(", ")}.` : "Todavía no has marcado ningún turno este mes.")),
    seccion("Próximos quirófanos", quirofanos.length
      ? h("ul", { class: "lista" }, quirofanos.map((d) => h("li", {}, h("span", { class: `punto t-${calendario.eventos(d).find(calendario.esQuirofano)?.clase || "quirofano"}` }),
        h("span", { class: "texto" }, calendario.eventos(d).filter(calendario.esQuirofano).map((e) => e.titulo).join(", ") || "Quirófano",
          h("small", {}, formato(d, { weekday: "long", day: "numeric", month: "long" })),
          calendario.eventos(d).filter((e) => calendario.esQuirofano(e) && e.companeros.length).map((e) => h("small", {}, `Con ${e.companeros.join(", ")}`))))))
      : vacio("No tienes próximos quirófanos apuntados.")),
    seccion("Libro quirúrgico",
      h("p", { class: "nota", style: "margin-bottom:16px" }, "No escribas nombres, números de historia ni ningún otro dato de pacientes."),
      formulario((v) => nuevo("operaciones", { fecha: v.fecha, intervencion: v.intervencion, region: v.region, rol: v.rol }),
        campo("Intervención", "ancho", h("input", { name: "intervencion", required: true, maxlength: 200, autocomplete: "off", placeholder: "Clavo endomedular de fémur", "data-foco": "op" })),
        campo("Fecha", "medio", h("input", { name: "fecha", type: "date", required: true, value: hoy() })),
        campo("Región", "medio", opciones("region", REGIONES)),
        campo("Tu papel", "medio", opciones("rol", ROLES)),
        h("button", { class: "principal" }, "Registrar")),
      ops.length ? [
        h("p", { class: "nota", style: "margin-bottom:12px" }, `${ops.length} en total. ${roles.map(([r, n]) => `${r}: ${n}`).join(", ")}.`),
        h("ul", { class: "lista" }, ops.map((o) => h("li", {},
          h("span", { class: "texto" }, o.intervencion, h("small", {}, `${formato(o.fecha, { day: "numeric", month: "short", year: "numeric" })}, ${o.region.toLowerCase()}, ${o.rol.toLowerCase()}`)),
          quitar(o.intervencion, () => borrar("operaciones", o.id, "Intervención quitada.")))))]
        : vacio("Registra tu primera intervención y aquí tendrás el recuento por papel.")),
  ];
}

const cuandoPlan = (p) => (p.fecha ? corta(p.fecha) + (p.hora ? `, ${p.hora}` : "") : "Sin fecha");
function vistaOcio() {
  const d = hoy();
  const sabado = sumar(d, (6 - fecha(d).getDay() + 7) % 7 - (fecha(d).getDay() === 0 ? 7 : 0));
  const findes = Array.from({ length: 6 }, (_, i) => sumar(sabado, i * 7)).map((s) => {
    const dom = sumar(s, 1);
    const ocupado = [[s, "el sábado"], [dom, "el domingo"]].flatMap(([x, n]) => [hay(x, "guardia") && `guardia ${n}`, saliente(x) && `saliente ${n}`]).filter(Boolean);
    return { s, dom, ocupado, planes: [...planesDe(s), ...planesDe(dom)].sort(porFecha) };
  });
  const pendientes = datos.planes.filter((p) => !p.hecho).sort((a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999") || a.hora.localeCompare(b.hora));
  const hechos = datos.planes.filter((p) => p.hecho);
  const fila = (p) => h("li", { class: p.hecho && "hecha" },
    h("label", { class: "marcar" },
      h("input", { type: "checkbox", checked: p.hecho, "data-foco": `pl-${p.id}`, onchange: () => editar("planes", p.id, { hecho: !p.hecho }) }),
      h("span", { class: "texto" }, p.titulo, h("small", {}, cuandoPlan(p)))),
    quitar(p.titulo, () => borrar("planes", p.id, "Plan quitado.")));
  return [
    h("h1", {}, "Ocio"),
    h("p", { class: "entrada" }, "Tus planes, encajados con las guardias que has marcado en Trabajo."),
    h("div", { class: "dos" },
      seccion("Planes",
        formulario((v) => { ui.fechaPlan = ""; nuevo("planes", { titulo: v.titulo, fecha: v.fecha, hora: v.fecha ? v.hora : "", hecho: false }); },
          campo("Nuevo plan", "ancho", h("input", { name: "titulo", required: true, maxlength: 200, autocomplete: "off", "data-foco": "plan" })),
          campo("Fecha (opcional)", "", h("input", { name: "fecha", type: "date", value: ui.fechaPlan })),
          campo("Hora (opcional)", "", h("input", { name: "hora", type: "time" })),
          h("button", { class: "principal" }, "Añadir")),
        pendientes.length ? h("ul", { class: "lista" }, pendientes.map(fila)) : vacio("Apunta un viaje, una cena o cualquier idea. La fecha puede esperar."),
        hechos.length > 0 && h("details", { style: "margin-top:16px" }, h("summary", {}, `Hechos (${hechos.length})`), h("ul", { class: "lista" }, hechos.map(fila)))),
      seccion("Próximos fines de semana", h("ul", { class: "lista" }, findes.map((f) => h("li", {},
        h("span", { class: "texto" }, `${formato(f.s, { day: "numeric", month: "short" })} y ${formato(f.dom, { day: "numeric", month: "short" })}`,
          h("small", { class: f.ocupado.length && "tarde" }, f.ocupado.length ? mayuscula(f.ocupado.join(", ")) : "Sin guardias apuntadas"),
          f.planes.map((p) => h("small", {}, p.titulo)),
          [...new Set([f.s, f.dom].flatMap(calendario.eventos))].map((e) => h("small", {}, e.titulo))),
        !f.ocupado.length && h("button", { type: "button", "aria-label": `Planear el fin de semana del ${corta(f.s)}`, onclick: () => {
          ui.fechaPlan = f.s < d ? d : f.s; pintar(); document.querySelector('[data-foco="plan"]').focus();
        } }, "Planear")))))),
  ];
}

function totales(mes) {
  const r = { ingresos: 0, gastos: 0, categorias: {} };
  for (const x of datos.movimientos) {
    if (!x.fecha.startsWith(mes)) continue;
    if (x.tipo === "ingreso") r.ingresos += x.importe;
    else { r.gastos += x.importe; r.categorias[x.categoria] = (r.categorias[x.categoria] || 0) + x.importe; }
  }
  return r;
}
function vistaAhorro() {
  const t = totales(ui.mesDinero);
  const lista = datos.movimientos.filter((x) => x.fecha.startsWith(ui.mesDinero)).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const cats = Object.entries(t.categorias).sort((a, b) => b[1] - a[1]);
  const fechaInicial = ui.mesDinero === hoy().slice(0, 7) ? hoy() : `${ui.mesDinero}-01`;
  return [
    h("h1", {}, "Ahorro"),
    h("p", { class: "entrada" }, "Lo que entra, lo que sale y para qué estás ahorrando."),
    h("div", { class: "dos" },
      h("section", {},
        selectorMes(ui.mesDinero, (x) => { ui.mesDinero = x; pintar(); }),
        h("p", { class: "balance" }, euros(t.ingresos - t.gastos)),
        h("p", { class: "nota", style: "margin-bottom:24px" }, `${euros(t.ingresos)} de ingresos y ${euros(t.gastos)} de gastos`),
        formulario((v, f) => {
          const n = importe(f, "importe");
          if (!n) return;
          ui.mesDinero = v.fecha.slice(0, 7);
          nuevo("movimientos", { fecha: v.fecha, tipo: ui.tipo, concepto: v.concepto, categoria: v.categoria, importe: n });
        },
          campo("Tipo", "medio", h("select", { name: "tipo", "data-foco": "tipo", onchange: (ev) => {
            ui.tipo = ev.target.value;
            ev.target.form.elements.categoria.replaceChildren(...(ui.tipo === "gasto" ? GASTOS : INGRESOS).map((c) => h("option", {}, c)));
          } }, [["gasto", "Gasto"], ["ingreso", "Ingreso"]].map(([v, n]) => h("option", { value: v, selected: v === ui.tipo }, n)))),
          campo("Importe en euros", "medio", h("input", { name: "importe", inputmode: "decimal", required: true, autocomplete: "off", placeholder: "24,50", "data-foco": "importe" })),
          campo("Concepto", "ancho", h("input", { name: "concepto", required: true, maxlength: 200, autocomplete: "off" })),
          campo("Categoría", "", opciones("categoria", ui.tipo === "gasto" ? GASTOS : INGRESOS)),
          campo("Fecha", "", h("input", { name: "fecha", type: "date", required: true, value: fechaInicial })),
          h("button", { class: "principal" }, "Añadir")),
        lista.length ? h("ul", { class: "lista" }, lista.map((x) => h("li", {},
          h("span", { class: "texto" }, x.concepto, h("small", {}, `${x.categoria}, ${corta(x.fecha)}`)),
          h("span", { class: "cifra" }, (x.tipo === "gasto" ? "−" : "+") + euros(x.importe)),
          quitar(x.concepto, () => borrar("movimientos", x.id, "Movimiento quitado."))))) : vacio("Sin movimientos este mes.")),
      h("div", {},
        seccion("Objetivos",
          h("p", { class: "nota", style: "margin-bottom:16px" }, "Lo que apartas aquí no cuenta como gasto del mes."),
          formulario((v, f) => { const n = importe(f, "meta"); if (n) nuevo("objetivos", { nombre: v.nombre, meta: n, ahorrado: 0 }); },
            campo("Nuevo objetivo", "ancho", h("input", { name: "nombre", required: true, maxlength: 100, autocomplete: "off", "data-foco": "objetivo" })),
            campo("Meta en euros", "medio", h("input", { name: "meta", inputmode: "decimal", required: true, autocomplete: "off" })),
            h("button", { class: "principal", style: "grid-column:span 3" }, "Crear")),
          h("div", {}, datos.objetivos.map((o) => h("div", { class: "objetivo" },
            h("div", { class: "cab" }, h("strong", {}, o.nombre), quitar(o.nombre, () => borrar("objetivos", o.id, "Objetivo quitado."))),
            h("progress", { max: o.meta, value: Math.min(o.ahorrado, o.meta), "aria-label": `Progreso de ${o.nombre}` }),
            h("p", { class: "nota" }, `${euros(o.ahorrado)} de ${euros(o.meta)} (${Math.floor((o.ahorrado / o.meta) * 100)} %)`),
            formulario((v, f) => {
              const n = importe(f, "aporte");
              if (n) cambiar((x) => { x.objetivos.find((y) => y.id === o.id).ahorrado += n; }, `${euros(n)} apartados para ${o.nombre}.`);
            },
              h("input", { name: "aporte", inputmode: "decimal", required: true, autocomplete: "off", "aria-label": `Euros que apartas para ${o.nombre}`, placeholder: "Euros", "data-foco": `ob-${o.id}` }),
              h("button", {}, "Apartar")))))),
        cats.length > 0 && seccion("En qué se va", h("ul", { class: "lista" }, cats.map(([c, n]) =>
          h("li", {}, h("span", { class: "texto" }, c), h("span", { class: "cifra" }, euros(n)))))))),
  ];
}

function vistaDiario() {
  const pendientes = datos.tareas.filter((t) => !t.hecha).sort(ordenTareas);
  const hechas = datos.tareas.filter((t) => t.hecha).sort((a, b) => b.hecha.localeCompare(a.hecha));
  const comprado = datos.compra.some((c) => c.hecho);
  return [
    h("h1", {}, "Día a día"),
    h("p", { class: "entrada" }, "Las tareas con fecha aparecen también en Hoy cuando les toca."),
    h("div", { class: "dos" },
      seccion("Tareas", formTarea(""),
        pendientes.length ? h("ul", { class: "lista" }, pendientes.map(filaTarea)) : vacio("No tienes tareas pendientes."),
        hechas.length > 0 && h("details", { style: "margin-top:16px" }, h("summary", {}, `Hechas (${hechas.length})`), h("ul", { class: "lista" }, hechas.map(filaTarea)))),
      seccion("Lista de la compra",
        formulario((v) => nuevo("compra", { texto: v.texto, hecho: false }),
          h("label", { style: "grid-column:span 4" }, "Qué falta", h("input", { name: "texto", required: true, maxlength: 100, autocomplete: "off", "data-foco": "compra" })),
          h("button", { class: "principal" }, "Añadir")),
        datos.compra.length ? h("ul", { class: "lista" }, datos.compra.map((c) => h("li", { class: c.hecho && "hecha" },
          h("label", { class: "marcar" },
            h("input", { type: "checkbox", checked: c.hecho, "data-foco": `c-${c.id}`, onchange: () => editar("compra", c.id, { hecho: !c.hecho }) }),
            h("span", { class: "texto" }, c.texto)),
          quitar(c.texto, () => borrar("compra", c.id, "Quitado de la compra."))))) : vacio("La lista está vacía."),
        comprado && h("button", { type: "button", style: "margin-top:16px", onclick: () => cambiar((d) => { d.compra = d.compra.filter((c) => !c.hecho); }, "Lo comprado se ha quitado.") }, "Quitar lo comprado"))),
  ];
}

/* ---------- Navegación y arranque ---------- */
const VISTAS = { hoy: vistaHoy, trabajo: vistaTrabajo, ocio: vistaOcio, ahorro: vistaAhorro, diario: vistaDiario };
const vista = document.getElementById("vista");
let diaPintado;
function pintar() {
  const nombre = Object.hasOwn(VISTAS, location.hash.slice(1)) ? location.hash.slice(1) : "hoy";
  const foco = document.activeElement?.dataset?.foco
    || (vista.contains(document.activeElement) && document.activeElement.form?.querySelector("[data-foco]")?.dataset.foco);
  const abiertos = !!vista.querySelector("details[open]") && vista.dataset.nombre === nombre;
  diaPintado = hoy();
  vista.dataset.nombre = nombre;
  vista.replaceChildren(...VISTAS[nombre]().flat().filter(Boolean));
  if (abiertos) vista.querySelectorAll("details").forEach((d) => { d.open = true; });
  document.querySelectorAll(".menu a").forEach((a) => {
    if (a.hash === `#${nombre}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  if (foco) vista.querySelector(`[data-foco="${CSS.escape(foco)}"]`)?.focus({ preventScroll: true });
}
window.addEventListener("hashchange", () => { pintar(); scrollTo(0, 0); vista.focus({ preventScroll: true }); });
window.addEventListener("storage", (e) => { if (e.key === CLAVE || e.key === null) { cargar(); pintar(); } });
document.addEventListener("visibilitychange", () => { if (document.hidden || diaPintado === hoy()) return;
  if (ui.diaElegido === diaPintado) { ui.diaElegido = hoy(); ui.mesHoy = hoy().slice(0, 7); }
  pintar(); });

document.getElementById("exportar").addEventListener("click", () => {
  if (bloqueado) return avisar("No hay datos legibles que descargar.");
  const url = URL.createObjectURL(new Blob([JSON.stringify(datos, null, 2)], { type: "application/json" }));
  h("a", { href: url, download: `mi-dia-a-dia-${hoy()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const archivo = document.getElementById("archivo");
document.getElementById("importar").addEventListener("click", () => archivo.click());
archivo.addEventListener("change", async () => {
  const f = archivo.files[0];
  archivo.value = "";
  if (!f) return;
  let copia;
  try { copia = validar(JSON.parse(await f.text())); }
  catch { return avisar("Ese archivo no es una copia válida. No se ha cambiado nada."); }
  bloqueado = false;
  cambiar(() => { datos = copia; }, "Copia restaurada.");
});

cargar();
calendario.iniciar(pintarSinMolestar);
pintar();
if (bloqueado) avisar("No se han podido leer los datos guardados. Restaura una copia para seguir.");
