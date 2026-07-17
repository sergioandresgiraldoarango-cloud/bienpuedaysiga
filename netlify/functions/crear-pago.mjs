// BPYS — crea un pago Bold para el checkout.
// El cliente manda SOLO {items:[{slug,qty}], cliente:{...}}; los precios se recalculan
// aquí desde los catálogos publicados (el navegador nunca dicta montos), se genera el
// orderId y la firma de integridad de Bold con la llave secreta (solo en env de Netlify).
// Además avisa por correo a BPYS (Resend) con el detalle del pedido, marcado PENDIENTE DE PAGO.
//
// Env requeridas: BOLD_IDENTITY, BOLD_SECRET.
// Opcionales: RESEND_API_KEY, RESEND_FROM, PEDIDOS_EMAIL_BPYS.

import { createHash } from "node:crypto";

const CATALOGOS = ["catalogo-positive.json", "catalogo-vedana.json"];
const MAX_LINEAS = 40;
const MAX_QTY = 20;

const fmt = (n) => "$" + Math.round(n).toLocaleString("es-CO");

async function cargarCatalogos(baseUrl) {
  const cats = {};
  for (const archivo of CATALOGOS) {
    const res = await fetch(`${baseUrl}/data/${archivo}`);
    if (res.ok) cats[archivo.includes("positive") ? "positive" : "vedana"] = await res.json();
  }
  return cats;
}

function limpiarTexto(v, max = 200) {
  return String(v || "").replace(/[<>]/g, "").trim().slice(0, max);
}

export default async (req) => {
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  // Diagnóstico fail-closed: reporta qué CLAVES faltan (nunca valores) para poder
  // configurar sin adivinar. Mismo patrón del generador del dashboard.
  const requeridas = ["BOLD_IDENTITY", "BOLD_SECRET", "RESEND_API_KEY", "PEDIDOS_EMAIL_BPYS"];
  const faltan = requeridas.filter((k) => !process.env[k]);
  if (faltan.length) {
    return json(
      { error: "Pagos en configuración. Escríbenos por WhatsApp y tomamos tu pedido.", faltan },
      503
    );
  }
  const identity = process.env.BOLD_IDENTITY;
  const secret = process.env.BOLD_SECRET;

  let body;
  try { body = await req.json(); } catch { return json({ error: "Solicitud inválida" }, 400); }

  const items = Array.isArray(body.items) ? body.items.slice(0, MAX_LINEAS) : [];
  if (!items.length) return json({ error: "El carrito está vacío" }, 400);

  const cliente = {
    nombre: limpiarTexto(body.cliente?.nombre, 120),
    celular: limpiarTexto(body.cliente?.celular, 30),
    email: limpiarTexto(body.cliente?.email, 120),
    direccion: limpiarTexto(body.cliente?.direccion, 200),
    ciudad: limpiarTexto(body.cliente?.ciudad, 80),
    departamento: limpiarTexto(body.cliente?.departamento, 80),
    notas: limpiarTexto(body.cliente?.notas, 300),
  };
  if (!cliente.nombre || !cliente.celular || !cliente.email || !cliente.direccion || !cliente.ciudad) {
    return json({ error: "Faltan datos de entrega" }, 400);
  }

  const baseUrl = process.env.URL || process.env.DEPLOY_PRIME_URL || "https://bienpuedaysiga.com";
  const catalogos = await cargarCatalogos(baseUrl);

  // Recalcular el pedido desde el catálogo (fuente de verdad).
  const grupos = {}; // por proveedor
  for (const it of items) {
    const qty = Math.max(1, Math.min(MAX_QTY, parseInt(it.qty, 10) || 1));
    let encontrado = null, prov = null;
    for (const [k, cat] of Object.entries(catalogos)) {
      const p = (cat.productos || []).find((x) => x.slug === it.slug);
      if (p) { encontrado = p; prov = k; break; }
    }
    if (!encontrado) return json({ error: `Producto no disponible: ${limpiarTexto(it.slug, 60)}` }, 400);
    grupos[prov] = grupos[prov] || { lineas: [], subtotal: 0 };
    grupos[prov].lineas.push({ nombre: encontrado.nombre, presentacion: encontrado.presentacion, precio: encontrado.precio, qty });
    grupos[prov].subtotal += encontrado.precio * qty;
  }

  // Envío por proveedor: gratis desde el umbral; si hay fleteFijo configurado en el catálogo, se cobra.
  let total = 0;
  const resumenEnvio = [];
  for (const [prov, g] of Object.entries(grupos)) {
    const envioCfg = catalogos[prov]?.envio || {};
    const umbral = envioCfg.gratisDesde ?? 130000;
    const flete = g.subtotal >= umbral ? 0 : (envioCfg.fleteFijo ?? 0);
    g.flete = flete;
    g.envioNota = g.subtotal >= umbral ? "GRATIS" : (flete > 0 ? fmt(flete) : "por cobrar aparte");
    total += g.subtotal + flete;
    resumenEnvio.push(`${prov}: ${g.envioNota}`);
  }
  if (total < 1000) return json({ error: "Monto inválido" }, 400);

  const orderId = "BPYS-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
  const amount = String(Math.round(total));
  const currency = "COP";
  const signature = createHash("sha256").update(`${orderId}${amount}${currency}${secret}`).digest("hex");

  // El correo interno con el detalle del pedido es OBLIGATORIO antes de ofrecer el pago:
  // Bold solo registra monto+referencia — sin este correo, un pago quedaría sin dirección
  // ni productos (pedido fantasma). El correo al ALIADO lo reenvía Sergio tras verificar
  // el pago en Bold (v1); la automatización total llega con el webhook.
  {
    const filas = Object.entries(grupos)
      .map(([prov, g]) =>
        `<h3 style="margin:14px 0 4px">${prov === "positive" ? "Positive Market (naturales)" : "Vedana (vegano)"}</h3>` +
        g.lineas.map((l) => `<div>${l.qty} × ${l.nombre} (${l.presentacion || ""}) — ${fmt(l.precio * l.qty)}</div>`).join("") +
        `<div><b>Subtotal: ${fmt(g.subtotal)} · Envío: ${g.envioNota}</b></div>`
      )
      .join("");
    const html = `<h2>🛒 Pedido ${orderId} — ⚠️ PENDIENTE DE PAGO</h2>
      <p><b>Verifica en el panel de Bold que el pago quede APROBADO antes de reenviar al aliado.</b></p>
      <p><b>Cliente:</b> ${cliente.nombre} · ${cliente.celular} · ${cliente.email}<br>
      <b>Entrega:</b> ${cliente.direccion}, ${cliente.ciudad}, ${cliente.departamento}<br>
      ${cliente.notas ? `<b>Notas:</b> ${cliente.notas}` : ""}</p>
      ${filas}
      <p style="font-size:18px"><b>TOTAL: ${fmt(total)}</b></p>`;
    let enviado = false;
    let detalle = null; // diagnóstico temporal de configuración (sin secretos)
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: process.env.RESEND_FROM || "BPYS Pedidos <onboarding@resend.dev>",
          to: [process.env.PEDIDOS_EMAIL_BPYS],
          subject: `🛒 Pedido ${orderId} · ${fmt(total)} · PENDIENTE DE PAGO`,
          html,
        }),
      });
      enviado = r.ok;
      if (!r.ok) {
        detalle = (await r.text()).slice(0, 300);
        console.error("Resend respondió", r.status, detalle);
      }
    } catch (e) {
      detalle = e.message;
      console.error("Aviso de pedido no enviado:", e.message);
    }
    if (!enviado) {
      // Sin registro del pedido NO se ofrece el pago (evita pedidos fantasma).
      return json(
        { error: "No pudimos registrar tu pedido. Inténtalo de nuevo o escríbenos por WhatsApp.", detalle },
        502
      );
    }
  }

  return json({
    orderId,
    amount: Math.round(total),
    currency,
    signature,
    apiKey: identity,
    descripcion: `Pedido Bien Pueda y Siga ${orderId}`,
    redirectionUrl: `${baseUrl}/gracias.html`,
  });
};
