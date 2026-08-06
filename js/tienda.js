/* BPYS — motor de tienda: catálogo + carrito compartido (localStorage).
   Usado por naturales.html y vegano.html (grid con filtros) y por checkout.html (solo carrito).
   El carrito guarda {slug, qty, proveedor}; los precios SIEMPRE se recalculan del catálogo
   (y el servidor los recalcula de nuevo en el checkout — el cliente nunca manda precios). */

const BPYS = (() => {
  const CART_KEY = "bpys-carrito-v1";
  const CATALOGOS = {
    positive: "data/catalogo-positive.json",
    vedana: "data/catalogo-vedana.json",
  };
  const PROVEEDOR_NOMBRE = {
    positive: "Naturales · Positive Market",
    vedana: "Vegano · Vedana",
  };

  let catalogos = {}; // { positive: {envio, productos:[...]}, vedana: {...} }

  const fmt = (n) => "$" + Math.round(n).toLocaleString("es-CO");

  async function cargarCatalogos(claves) {
    const faltan = (claves || Object.keys(CATALOGOS)).filter((k) => !catalogos[k]);
    await Promise.all(
      faltan.map(async (k) => {
        const r = await fetch(CATALOGOS[k]);
        if (r.ok) catalogos[k] = await r.json();
      })
    );
    return catalogos;
  }

  function buscarProducto(slug) {
    for (const [prov, cat] of Object.entries(catalogos)) {
      const p = (cat.productos || []).find((x) => x.slug === slug);
      if (p) return { ...p, proveedor: prov };
    }
    return null;
  }

  /* ---------- carrito ---------- */
  function leerCarrito() {
    try { return JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch { return []; }
  }
  function guardarCarrito(items) {
    localStorage.setItem(CART_KEY, JSON.stringify(items));
    pintarBurbuja();
    document.dispatchEvent(new CustomEvent("bpys:carrito"));
  }
  function agregar(slug, proveedor) {
    const items = leerCarrito();
    const it = items.find((x) => x.slug === slug);
    if (it) it.qty = Math.min(20, it.qty + 1);
    else items.push({ slug, proveedor, qty: 1 });
    guardarCarrito(items);
    abrirPanel();
  }
  function cambiarQty(slug, delta) {
    let items = leerCarrito();
    const it = items.find((x) => x.slug === slug);
    if (!it) return;
    it.qty += delta;
    if (it.qty <= 0) items = items.filter((x) => x.slug !== slug);
    guardarCarrito(items);
  }
  function totalUnidades() {
    return leerCarrito().reduce((s, x) => s + x.qty, 0);
  }

  /* Subtotales y envío POR PROVEEDOR (cada aliado despacha por separado). */
  function resumen() {
    const items = leerCarrito()
      .map((x) => {
        const p = buscarProducto(x.slug);
        return p ? { ...x, nombre: p.nombre, precio: p.precio, presentacion: p.presentacion, img: p.img, proveedor: p.proveedor } : null;
      })
      .filter(Boolean);
    const porProveedor = {};
    for (const it of items) {
      porProveedor[it.proveedor] = porProveedor[it.proveedor] || { items: [], subtotal: 0 };
      porProveedor[it.proveedor].items.push(it);
      porProveedor[it.proveedor].subtotal += it.precio * it.qty;
    }
    for (const [prov, g] of Object.entries(porProveedor)) {
      const umbral = (catalogos[prov] && catalogos[prov].envio && catalogos[prov].envio.gratisDesde) || 130000;
      g.umbral = umbral;
      g.envioGratis = g.subtotal >= umbral;
      g.faltaParaGratis = g.envioGratis ? 0 : umbral - g.subtotal;
      g.nombre = PROVEEDOR_NOMBRE[prov] || prov;
    }
    const subtotal = items.reduce((s, x) => s + x.precio * x.qty, 0);
    return { items, porProveedor, subtotal };
  }

  /* ---------- UI: burbuja + panel ---------- */
  function pintarBurbuja() {
    const b = document.getElementById("bpys-cart-btn");
    if (!b) return;
    const n = totalUnidades();
    b.querySelector(".n").textContent = n;
    b.style.display = n > 0 ? "flex" : "flex";
  }

  function abrirPanel() { const p = document.getElementById("bpys-cart-panel"); if (p) { pintarPanel(); p.classList.add("open"); } }
  function cerrarPanel() { const p = document.getElementById("bpys-cart-panel"); if (p) p.classList.remove("open"); }

  function pintarPanel() {
    const cont = document.getElementById("bpys-cart-items");
    if (!cont) return;
    const r = resumen();
    if (!r.items.length) {
      cont.innerHTML = '<p class="cart-vacio">Tu carrito está vacío. ¡Bien pueda, mire a ver qué le gusta!</p>';
      document.getElementById("bpys-cart-footer").style.display = "none";
      return;
    }
    let html = "";
    for (const [prov, g] of Object.entries(r.porProveedor)) {
      html += `<div class="cart-grupo"><p class="cart-prov">${g.nombre}</p>`;
      for (const it of g.items) {
        html += `<div class="cart-item">
          <img src="${it.img}" alt="" onerror="this.style.visibility='hidden'">
          <div class="ci-info"><p class="ci-nombre">${it.nombre}</p><p class="ci-meta">${it.presentacion} · ${fmt(it.precio)}</p></div>
          <div class="ci-qty">
            <button aria-label="Quitar uno" onclick="BPYS.cambiarQty('${it.slug}',-1)">−</button>
            <span>${it.qty}</span>
            <button aria-label="Agregar uno" onclick="BPYS.cambiarQty('${it.slug}',1)">+</button>
          </div>
        </div>`;
      }
      html += g.envioGratis
        ? `<p class="cart-envio ok">🚚 ¡Envío gratis de ${g.nombre.split("·")[1] || "este aliado"}!</p>`
        : `<p class="cart-envio">Agrega ${fmt(g.faltaParaGratis)} más de este aliado y el envío es GRATIS</p>`;
      html += "</div>";
    }
    cont.innerHTML = html;
    const foot = document.getElementById("bpys-cart-footer");
    foot.style.display = "block";
    foot.querySelector(".subtotal").textContent = fmt(r.subtotal);
  }

  function montarCarritoUI() {
    if (document.getElementById("bpys-cart-btn")) return;
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <button id="bpys-cart-btn" aria-label="Ver carrito" onclick="BPYS.abrirPanel()">🛒<span class="n">0</span></button>
      <div id="bpys-cart-panel" aria-label="Carrito de compras">
        <div class="cart-head"><p>Tu carrito</p><button aria-label="Cerrar" onclick="BPYS.cerrarPanel()">✕</button></div>
        <div id="bpys-cart-items"></div>
        <div id="bpys-cart-footer" style="display:none">
          <p class="cart-sub">Subtotal <b class="subtotal"></b></p>
          <p class="cart-nota">El envío se calcula por aliado en el siguiente paso.</p>
          <a class="cart-pagar" href="checkout.html">Ir a pagar</a>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    pintarBurbuja();
    document.addEventListener("bpys:carrito", pintarPanel);
  }

  /* ---------- UI: grid de sección ---------- */
  function pintarGrid(opts) {
    const { contenedor, proveedor, categoriaActiva, q } = opts;
    const cont = document.querySelector(contenedor);
    const cat = catalogos[proveedor];
    if (!cont || !cat) return;
    let lista = cat.productos;
    if (categoriaActiva && categoriaActiva !== "todas") lista = lista.filter((p) => p.categoria === categoriaActiva);
    if (q) {
      const t = q.toLowerCase();
      lista = lista.filter((p) => (p.nombre + " " + p.descripcion + " " + p.categoria).toLowerCase().includes(t));
    }
    cont.innerHTML = lista
      .map(
        (p) => `<article class="prod">
        <button class="p-foto${p.img ? "" : " sin-foto"}" onclick="BPYS.verDetalle('${p.slug}')" aria-label="Ver ${p.nombre}">
          ${p.img ? `<img src="${p.img}" alt="${p.nombre}" loading="lazy" onerror="this.parentElement.classList.add('sin-foto')">` : ""}
        </button>
        <div class="p-body">
          <p class="p-cat">${p.categoria}</p>
          <h3 class="p-nombre">${p.nombre}</h3>
          <p class="p-pres">${p.presentacion || ""}</p>
          <p class="p-precio">${fmt(p.precio)}</p>
          <button class="p-add" onclick="BPYS.agregar('${p.slug}','${proveedor}')">Agregar 🛒</button>
        </div>
      </article>`
      )
      .join("");
    const cuenta = document.querySelector("[data-cuenta]");
    if (cuenta) cuenta.textContent = lista.length + " productos";
  }

  function verDetalle(slug) {
    const p = buscarProducto(slug);
    if (!p) return;
    let m = document.getElementById("bpys-modal");
    if (!m) {
      m = document.createElement("div");
      m.id = "bpys-modal";
      m.onclick = (e) => { if (e.target === m) m.classList.remove("open"); };
      document.body.appendChild(m);
    }
    m.innerHTML = `<div class="modal-card">
      <button class="m-cerrar" aria-label="Cerrar" onclick="document.getElementById('bpys-modal').classList.remove('open')">✕</button>
      ${p.img ? `<img src="${p.img}" alt="${p.nombre}" onerror="this.style.display='none'">` : ""}
      <p class="p-cat">${p.categoria} · ${p.presentacion || ""}</p>
      <h3>${p.nombre}</h3>
      <p class="m-desc">${p.descripcion || ""}</p>
      ${p.dosificacion ? `<p class="m-dosis"><b>Modo de uso:</b> ${p.dosificacion}</p>` : ""}
      <p class="p-precio">${fmt(p.precio)}</p>
      <button class="p-add" onclick="BPYS.agregar('${p.slug}','${p.proveedor}')">Agregar al carrito 🛒</button>
    </div>`;
    m.classList.add("open");
  }

  /* Página de sección: monta filtros + grid + carrito */
  async function montarSeccion(proveedor) {
    await cargarCatalogos();
    montarCarritoUI();
    const cat = catalogos[proveedor];
    if (!cat) return;
    const cats = ["todas", ...new Set(cat.productos.map((p) => p.categoria))];
    let activa = "todas", q = "";
    const chips = document.querySelector("[data-chips]");
    const pintar = () => {
      if (chips)
        chips.innerHTML = cats
          .map((c) => `<button class="chip ${c === activa ? "on" : ""}" data-cat="${c}">${c === "todas" ? "Todo" : c}</button>`)
          .join("");
      pintarGrid({ contenedor: "[data-grid]", proveedor, categoriaActiva: activa, q });
    };
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]");
      if (b) { activa = b.getAttribute("data-cat"); pintar(); }
    });
    const buscador = document.querySelector("[data-buscar]");
    if (buscador) buscador.addEventListener("input", (e) => { q = e.target.value; pintar(); });
    pintar();
  }

  return { cargarCatalogos, montarSeccion, montarCarritoUI, agregar, cambiarQty, abrirPanel, cerrarPanel, resumen, verDetalle, fmt, leerCarrito, guardarCarrito };
})();
