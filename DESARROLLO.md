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


## Fuentes de recorridos y líneas (v6)
- Accesos rápidos: catálogo oficial de [CODESA](https://www.codesa.com.uy/p/recorridos.html), catálogo de Maldonado Turismo y mapa oficial de Micro, complementados con las líneas recibidas por GPS. El filtro de línea es exacto.
- Maldonado Turismo: `turismo-paradas.json` es una instantánea de nombres, coordenadas y asociaciones de paradas publicadas por la empresa, consultada el 23/12/2026. No contiene horarios estimados ni identificadores de coches. Actualizar esta instantánea si cambia el catálogo. Las paradas se seleccionan según el perfil de viaje y, si hay varias variantes sin identificar, solo se muestran las comunes. Los coches se identifican mediante numeración local por línea, no oficial.
- Micro: se consulta el mapa oficial público `https://microltda.com/api/mapa/maldonado?v=2` desde el navegador. Se elige el sentido por el destino publicado y, si hay variantes, el trazado más cercano a la posición, señalando explícitamente la incertidumbre. Las paradas de la línea se filtran por proximidad al trazado; no representan una confirmación de que todos los coches paren en cada una. La salida solo se muestra si la empresa la publica; se enlazan los horarios oficiales. No se requiere cambiar el Worker ni agregar credenciales.


## Desvío temporal de La Barra (v7)
La temporada 2026/2027 aplica del 15/12/2026 a las 05:00 al 28/02/2027 inclusive, hora uruguaya, según [Resolución IDM 12187/2026](https://www.puntanews.com.uy/resolucion-idm-121872026-modificacion), [CODESA](https://www.codesa.com.uy/p/servicios-de-verano.html) y [Micro](https://microltda.com/avisos/horarios-de-verano-2026). La app identifica geométricamente los trayectos que atraviesan La Barra y sustituye solo ese segmento; preserva el mapa oficial si ya incluye el desvío. En sentido oeste incluye el giro indicativo de la temporada por Jaureguiberry; para CODESA 5 se usa el paso por San Salvador según [su recorrido](https://www.codesa.com.uy/p/linea-5-ida.html). La geometría vial deriva de OpenStreetMap contributors (ODbL 1.0, https://www.openstreetmap.org/copyright), consultada el 23/12/2026. La app omite paradas de la zona alejadas del recorrido; en Turismo muestra como referencia las paradas físicas del atajo publicadas en los KML de CODESA, por sentido. No implica confirmar todas las paradas de Turismo. Fuera del período se vuelve al trazado de la fuente, sin forzar una temporada futura aún no anunciada. No se cambian otros desvíos estacionales ni GPS.


## Planificador de viajes (v8)
- Pantalla principal de origen y destino con permiso de geolocalización únicamente cuando el usuario toca «Mi ubicación». Las coordenadas GPS exactas no se envían a un servicio de búsqueda. Para direcciones escritas se usa la API pública de IDE Uruguay mediante búsqueda explícita y caché temporal; los nombres de paradas se buscan localmente. También se puede marcar cada punto en el mapa. No se guardan las ubicaciones personales ni se agregan credenciales.
- `codesa-viajes.json` reúne 25 recorridos y sus paradas publicados por CODESA y consultados el 23/12/2026, con geometría simplificada a 4 metros para evitar decenas de consultas por usuario. Para un recorrido activo no incluido se consulta el archivo oficial vía Worker, con límite de concurrencia y pausa ante errores. Micro y Maldonado Turismo usan las fuentes públicas ya integradas. Los desvíos de verano de v7 se conservan.
- Se evalúan solo coches GPS recientes, paradas publicadas cercanas a origen y destino dentro de 950 m y en el orden correcto del recorrido, antes de que el coche pase la parada de subida. Se buscan viajes directos y, cuando no hay uno viable, un posible trasbordo entre dos coches actualmente visibles. No utiliza horarios de coches que todavía no salieron, ni garantiza que un trasbordo sea posible. Se estiman espera y viaje por distancia a lo largo del trazado, velocidad GPS o progreso reciente cuando hay muestras; en su defecto se usa referencia conservadora. Se presentan intervalos, no predicciones oficiales, y un margen de caminata basado en distancia recta (no navegación peatonal).
- Vista de líneas sigue disponible. El mapa ocupa más pantalla en móvil; los recorridos se destacan al elegir un resultado. La actualización de la app se difiere mientras se consulta un viaje.
