# Maldobus

Prototipo de seguimiento de transporte público de Maldonado, Uruguay. Usa Leaflet y teselas de OpenStreetMap. El navegador consulta un Cloudflare Worker propio; no contiene contraseñas, claves privadas ni tokens.

## Probar

1. Abrir index.html desde un servidor estático (por ejemplo, GitHub Pages).
2. La API actual de posiciones se consulta desde app.js. Los GPS se actualizan cada 15 segundos mientras la pestaña está visible.
3. Para activar los recorridos, sustituir el contenido del Worker existente por worker.mjs en el editor de Cloudflare y desplegarlo. Los recursos KMZ de CODESA y JSON de Maldonado Turismo y Micro se solicitan únicamente a sus hosts y rutas fijos.

## Estado y límites de esta versión

- CODESA: lee XML; selección de trayecto y paradas a partir de archivos KMZ oficiales cuando están disponibles.
- Maldonado Turismo: lee JSON y solicita el trazado por identificador de viaje cuando la fuente lo proporciona.
- Micro: lee JSON y solicita los detalles del coche; el trazado y paradas dependen del formato y los datos publicados por la empresa.
- Las fuentes pueden no informar todos los coches, horarios o geometrías. No se inventan recorridos, ETA ni posiciones. La pantalla distingue datos no actualizados y faltantes.
- El mapa usa servicios públicos de OpenStreetMap; respetar su atribución y política de teselas. La ubicación del usuario se usa solamente en su dispositivo.
- Antes de un lanzamiento público hay que comprobar las condiciones de reutilización de datos, confirmar el formato de posiciones y recorridos con coches en servicio de las tres empresas y considerar protección de la cuota del Worker. El backend usa caché y una lista fija de endpoints; no permite actuar como proxy arbitrario.
- La primera versión del Worker solo devuelve posiciones. La versión de worker.mjs añade rutas y no tiene secretos.

Fuentes oficiales: [CODESA](https://ip.codesa.com.uy/pub/seguimiento.htm), [Maldonado Turismo](https://gps.maldonadoturismo.com/gps/seguimiento.html), [Micro Ltda.](https://microltda.com/en-vivo).

## Publicación de una nueva versión web

El acceso instalado en iPhone detecta nuevas versiones mediante `updater.js`. Cada vez que se cambie la interfaz (HTML, JS o CSS):

1. Incrementar el número de `maldobus-version` en `index.html` y el texto de la versión visible.
2. Cambiar el sufijo de versión de los recursos que se modificaron para invalidar su caché.
3. Actualizar `version.json` con ese mismo número de versión, preferiblemente en el mismo commit que los archivos de la interfaz.
4. Comprobar que GitHub Pages sirve el HTML y el manifiesto de versión nuevos. La caché de Pages puede retrasar unos minutos su propagación.

La app comprueba el manifiesto cuando se abre, vuelve a estar visible y cada minuto mientras está activa. No recarga automáticamente si hay una ficha de coche abierta o si se está escribiendo una búsqueda; espera a que el usuario termine. No se añaden credenciales ni servicios externos.
