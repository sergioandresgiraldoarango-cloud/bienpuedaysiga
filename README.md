# Bien Pueda y Siga — Landing

Landing de concepto de **Bien Pueda y Siga** (tienda virtual: dropshipping + emprendimientos de Manizales).
Sitio estático de una sola página. Dominio objetivo: `bienpuedaysiga.com`.

## Identidad (v1)
- Cerámica/terracota `#C05640` · Ámbar `#E4A039` · Verde `#33513F` · Crema `#FBF3E6`.
- Fuentes: system stack + Georgia para títulos.

## Pendientes de contenido
- ⚠️ **Número de WhatsApp:** hoy los botones de contacto van al **correo** (`hola@bienpuedaysiga.com`).
  Cuando se defina el número, cambiar los `mailto:` por `https://wa.me/57XXXXXXXXXX` (buscar el TODO en `index.html`).

## Desplegar en Netlify (desde GitHub)
1. Subir el contenido de esta carpeta a un repo de GitHub.
2. Netlify → Add new site → Import from GitHub → elegir el repo.
3. Build command vacío · Publish directory `.` (ya en `netlify.toml`).
4. Conectar dominio `bienpuedaysiga.com` en Domain settings y apuntar el DNS a Netlify.

> Cada `git push` a main redespliega solo.
