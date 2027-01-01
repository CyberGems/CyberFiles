<p align="center">
  <a href="./README.md">English</a> · Español
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberFiles">
    <img src="https://cybergems.org/banners/es/cyberfiles.png" alt="Gestor de archivos de doble panel con pestañas" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberFiles/releases/latest"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FCyberGems%2FCyberFiles%2Fmain%2Fpackage.json&query=%24.version&prefix=%20Descargar%20v&suffix=%20&style=for-the-badge&label=&labelColor=0891B2&color=0891B2" alt="Descargar la última versión" /><img src="https://img.shields.io/badge/Windows_10%2F11_(64--bit)-2563EB?style=for-the-badge" alt="Windows 10/11 (64 bits)" /></a>
  &nbsp;<a href="https://github.com/CyberGems/CyberFiles/releases"><img src="https://img.shields.io/badge/Todas_las_versiones-30363D?style=for-the-badge&logo=github&logoColor=white" alt="Todas las versiones" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Licencia-GPL--3.0-1F2428.svg?style=flat-square&color=334155" alt="Licencia" />&nbsp;
  <img src="https://img.shields.io/badge/Plataforma-Windows_10%2F11-1F2428.svg?style=flat-square&color=334155" alt="Plataforma" />&nbsp;
  <img src="https://img.shields.io/badge/Tauri-2.x-1F2428.svg?style=flat-square&logo=tauri&logoColor=white&color=334155" alt="Tauri" />&nbsp;
  <img src="https://img.shields.io/badge/React-19-1F2428.svg?style=flat-square&logo=react&logoColor=white&color=334155" alt="React" />&nbsp;
  <a href="https://github.com/CyberGems/CyberFiles/wiki/Home-es"><img src="https://img.shields.io/badge/Wiki-Documentaci%C3%B3n-1F2428?style=flat-square&logo=gitbook&logoColor=white&color=334155" alt="Wiki" /></a>&nbsp;
  <a href="https://github.com/CyberGems/CyberFiles/blob/main/CHANGELOG.md"><img src="https://img.shields.io/badge/Notas_de_la_versi%C3%B3n-475569?style=flat-square" alt="Notas de la versión" /></a>
</p>

---

<div align="center">

### Un gestor de archivos de doble panel para Windows pensado para trabajar con el teclado.

</div>

---

## 📑 Índice

- [👋 Introducción](#-introducción)
- [🖼️ Capturas](#️-capturas)
- [🗂️ ¿Por qué CyberFiles?](#️-por-qué-cyberfiles)
- [✨ Funciones principales](#-funciones-principales)
- [⬇️ Instalación](#️-instalación)
- [🧭 Cómo usar la app](#-cómo-usar-la-app)
- [🛠️ Stack tecnológico y arquitectura](#️-stack-tecnológico-y-arquitectura)
- [⌨️ Atajos de teclado](#️-atajos-de-teclado)
- [⭐ Dale una estrella a CyberFiles](#-dale-una-estrella-a-cyberfiles)
- [❤️ Donar](#️-donar)
- [📄 Licencia](#-licencia)
- [❓ Preguntas frecuentes](#-preguntas-frecuentes)
- [🔗 Ver también](#-ver-también)

<details>
<summary><strong>🔗 Enlaces relacionados (fuera de este README)</strong></summary>

- 🌐 [CyberFiles en GitHub](https://github.com/CyberGems/CyberFiles) — código fuente, issues y notas de versión
- 📚 [Documentación y FAQ — Wiki](https://github.com/CyberGems/CyberFiles/wiki/Home-es) — solución de problemas y guías detalladas
- 💾 [Releases](https://github.com/CyberGems/CyberFiles/releases) — instaladores, versiones portátiles y changelog
- 🟣 [Suite CyberGems](https://github.com/CyberGems) — todas las apps de código abierto

</details>

---

## 👋 Introducción

El Explorador de Windows te da un panel, una pestaña y un diálogo para cada cosa. CyberFiles mantiene dos carpetas lado a lado, cada una con sus pestañas e historial, y deja que el teclado haga casi todo: operaciones de copia y movimiento en cola que puedes pausar, cancelar o deshacer, herramientas ZIP y RAR, una lista de Recientes con lo último que abriste y un panel de propiedades que previsualiza texto, imágenes, PDF, medios y archivos comprimidos. El descubrimiento de unidades, los iconos nativos, la Papelera y el diálogo de propiedades de Windows pasan por el Shell real, no por una imitación. Creado con **Tauri 2**, **Rust**, **React** y **TypeScript**.

*Gratuito y de código abierto (GPL-3.0-only): sin anuncios, sin rastreo, sin telemetría y sin cuenta. Todo se ejecuta en tu PC.*

- **Privacidad:** consulta [PRIVACY.es.md](PRIVACY.es.md). CyberFiles no envía tus datos por su cuenta. Las únicas conexiones automáticas están listadas ahí y ninguna contiene datos personales.

> 🌐 La interfaz admite varios idiomas. Consulta [Idiomas y localización](https://github.com/CyberGems/CyberFiles/wiki/Languages-and-Localization-es) para ver la lista actual y cómo cambiarlos.

---

## 🖼️ Capturas

<img src="./docs/screenshots/main-es.png" alt="Ventana de doble panel de CyberFiles mostrando carpetas de Proyecto Orión, barra lateral y vista previa" />

_Espacio de trabajo de doble panel en el tema oscuro de CyberFiles con Acceso rápido, barras de capacidad de unidades y vista previa Markdown en el panel de propiedades._

Consulta la galería completa de capturas en [cybergems.org](https://cybergems.org/es/apps/cyberfiles#capturas).

---

## 🗂️ ¿Por qué CyberFiles?

La mayoría de los gestores de archivos de Windows esconden el segundo panel tras una versión de pago o rodean las operaciones básicas de cuadros de diálogo. CyberFiles mantiene el flujo clásico de dos paneles, añade pestañas y espacios de trabajo encima, y muestra lo que ocurre con cada copia, movimiento y borrado.

| Necesidad | Solución |
|---|---|
| Trabajar en dos carpetas a la vez | Diseños doble vertical, doble horizontal o de panel único, cada panel con sus propias pestañas |
| Conservar un flujo de trabajo entre sesiones | Diseños, sesiones de pestañas y espacios de trabajo guardados, restaurados al iniciar si quieres |
| Volver al archivo que acabas de previsualizar | Una ubicación Recientes alimentada por el propio registro de aperturas de CyberFiles, con columna de última apertura |
| Mover muchos archivos con seguridad | Operaciones en cola con progreso, pausa, cancelación, errores por elemento e historial de deshacer |
| Ver dentro de un archivo sin abrirlo | Panel de propiedades con vistas previas de texto, código, Markdown, HTML, imágenes, PDF, reproducción de medios y archivos comprimidos |
| Manejar archivos comprimidos sin salir | Previsualizar y extraer ZIP y RAR, incluidos los protegidos con contraseña, y crear archivos ZIP |
| Encontrar las cosas rápido | Paleta de comandos, filtro en el panel y buscador global con patrones y expresiones regulares |
| Ordenar un árbol de carpetas caótico | Acceso rápido, árbol de carpetas, vista plana, estilos guardados por carpeta e iconos personalizados |
| No estorbar | Bandeja del sistema, atajo global configurable, instancia única y posición de ventana recordada |

---

## ✨ Funciones principales

### 🗂️ Paneles, pestañas y espacios de trabajo
- **Tres diseños**: doble vertical, doble horizontal y panel único, con un divisor arrastrable entre paneles
- **Pestañas independientes**: cada panel conserva sus pestañas, historial de navegación, filtro y selección
- **Control de pestañas**: duplicar, renombrar, colorear, bloquear o reabrir desde el menú de la pestaña; colocar la barra de pestañas arriba, abajo, a la izquierda o a la derecha; elegir pestañas horizontales o verticales con ancho automático, fijo o uniforme
- **Lista de pestañas**: un botón en la barra abre todas las pestañas abiertas con búsqueda por nombre o ruta, para saltar a cualquiera o cerrarlas una a una o todas de golpe; cuando la barra se llena, unas flechas de desplazamiento mantienen todas las pestañas al alcance y las pestañas parcialmente recortadas se muestran al pasar el cursor
- **Contenido de la pestaña nueva**: elige si una pestaña nueva abre la carpeta predeterminada, la carpeta actual, un duplicado de la pestaña, tu carpeta personal, una pestaña vacía o una ubicación concreta
- **Diseños, sesiones y espacios de trabajo**: guarda el diseño actual, guarda una sesión de pestañas y combina ambos en un espacio de trabajo que se restaura en un paso
- **Comportamiento al iniciar**: continuar donde lo dejaste, abrir Este equipo o cargar una sesión guardada, desde Configuración o la pantalla de bienvenida
- **Avisos de cambios sin guardar**: guardar, actualizar o descartar los cambios pendientes de diseño y sesión al cerrar la ventana
- **Recuperación ante fallos**: las pestañas abiertas, su historial y los filtros activos se copian a disco de forma continua mediante escrituras atómicas, así que tras un cierre forzado o un corte de energía el siguiente arranque ofrece restaurarlos, comparando lo que estaba en curso contra la última sesión guardada; con varias instancias permitidas el snapshot es compartido y gana el último escritor

### 📁 Navegación y vistas
- **Vista Este equipo**: unidades, dispositivos portátiles conectados (MTP/PTP), carpetas habituales de Windows, ubicaciones de red y carpetas avanzadas de Windows en un solo lugar
- **Dispositivos portátiles (MTP/PTP)**: teléfonos, tabletas y cámaras aparecen en Este equipo y en la barra lateral sin duplicar letras de unidad USB; explora rutas `mtp:\`, consulta miniaturas y vistas previas de archivos, lanza transferencias en cola con progreso, recibe avisos en vivo al conectar o desconectar (con actualización al cambiar de modo USB y guía si el dispositivo está bloqueado) y confirma explícitamente los borrados permanentes
- **Unidades de red**: explora dispositivos LAN y recursos SMB, personaliza los hosts guardados con alias, notas, anclaje, insignias de disponibilidad SMB en vivo y exportación/importación en JSON, navega rutas UNC, conecta y desconecta unidades de red e inicia sesión con el diálogo nativo de credenciales; las direcciones aceptan variables de entorno como `%APPDATA%`
- **Barra de direcciones**: la ruta de la carpeta actual con segmentos en los que puedes hacer clic; pulsa un nivel superior para volver, pulsa el segmento actual para actualizar la lista y abre carpetas recientes desde el chevron del borde derecho. Escribe o pega una ruta de carpeta con variables de entorno como `%APPDATA%\CyberSnap\logs` y CyberFiles resuelve los tokens automáticamente, mientras que una ruta de archivo escrita se abre con la app predeterminada de Windows. Suelta una carpeta en la parte vacía de la barra para entrar en ella, o un archivo para mostrar su carpeta con el archivo seleccionado; soltar varios elementos solo funciona cuando comparten una carpeta
- **Barra lateral**: solo ubicaciones, para que el árbol no salga nunca de la pantalla: acceso rápido con árbol de carpetas de carga diferida, unidades con barras de capacidad, carpetas avanzadas de Windows y estado de la Papelera de reciclaje
- **Panel de ubicaciones plegable**: oculta la barra lateral con Ctrl+L, con el botón junto al de propiedades o desde la paleta de comandos, y ambos paneles ocupan todo el ancho; la elección forma parte de los diseños guardados
- **Recientes**: una ubicación virtual que lista los archivos abiertos o previsualizados en CyberFiles, ordenados por última apertura, con columna de última apertura, eliminación por elemento y una acción para vaciar el historial
- **Acceso rápido**: fija hasta 100 carpetas, renombra o elimina accesos y ordénalos A–Z, Z–A o manualmente arrastrando (Alt+Arriba y Alt+Abajo también funcionan)
- **Vistas**: Detalles, Lista, Iconos grandes y Mosaicos, cada una con columnas redimensionables, columnas que se añaden u ocultan (incluida la columna opcional `Atrib` con flags `R`, `H` y `S`), encabezados ordenables y agrupación por fecha o tamaño; cada carpeta recuerda su propia vista, orden y agrupación, y Ctrl+1 a Ctrl+4 cambia entre las cuatro vistas; las carpetas sin estilo guardado abren con una vista por defecto automática
- **Vistas por defecto automáticas**: una carpeta sin estilo guardado abre en Iconos grandes cuando es una carpeta de Imágenes, Música o Vídeos, cuando el Explorador de Windows guardó esa vista para ella (desktop.ini), o cuando la mayoría de su contenido es multimedia; todo lo demás abre en Detalles, y cambiar tú la vista o el zoom la guarda automáticamente para esa carpeta
- **Miniaturas al estilo del Explorador**: las vistas Iconos grandes y Mosaicos dibujan las mismas vistas previas que muestra el Explorador de archivos de Windows, a través del propio pipeline de miniaturas del Shell: fotogramas de vídeo, primeras páginas de PDF y Office, portadas de audio, pilas de fotos para carpetas con imágenes y HEIC o AVIF cuando Windows tiene el códec; los formatos sin proveedor de vistas previas vuelven al icono del archivo, y un interruptor en Configuración desactiva las miniaturas
- **Zoom de vista previa**: Ctrl+rueda del ratón, o Ctrl+= / Ctrl+- , recorre las celdas de Iconos grandes y Mosaicos por cuatro tamaños de pequeño a muy grande, recordado por carpeta; los menús de vistas del panel, del menú contextual y de la cabecera ofrecen los mismos tamaños
- **Gráficos relativos**: barras opcionales detrás de tamaños y fechas que muestran de un vistazo la forma de una carpeta
- **Carga progresiva**: las carpetas grandes cargan mientras te desplazas y la barra de estado mantiene totales exactos de archivos, carpetas y elementos
- **Vista plana**: lista de forma recursiva todas las subcarpetas en una sola lista, con confirmación cuando el árbol es grande
- **Filtro**: reduce la lista actual mientras escribes, sin lanzar una búsqueda completa; escribir rellena el filtro en lugar de saltar a un nombre, la consulta pasa a ser una ficha sobre la lista cuando hay selección, un desplegable bajo la barra guarda el historial con consultas fijadas y limpieza rápida, y Esc siempre sale de él
- **Gestos de mouse**: mantén el botón derecho y arrastra a izquierda o derecha para retroceder o avanzar, o arriba y abajo para ir al inicio o al final de la lista; un clic derecho normal sigue abriendo el menú contextual
- **Bloqueo de estilo de carpeta** (desactivado por defecto): mantén la vista, el orden y el ancho de columnas al navegar, o deja que cada carpeta use su estilo guardado
- **Iconos de carpeta personalizados**: elige icono, color e insignia de estado para una carpeta; CyberFiles lo guarda y nunca modifica Windows

### 🚚 Operaciones con archivos
- **Transferencias entre paneles**: copia con F5 o mueve con F6, o arrastra elementos entre paneles con la acción prevista visible antes de soltar
- **Arrastrar y soltar con Windows**: arrastra archivos y carpetas desde el Escritorio o el Explorador de Windows hacia cualquier panel, fila o tarjeta de carpeta, miga de pan, pestaña (con activación al pasar el cursor), tarjeta de Este equipo o ubicación de la barra lateral, con desplazamiento automático en bordes, reglas de copia o movimiento del Explorador y cambio en vivo con Ctrl o Shift; arrastra elementos más allá del borde de la ventana de CyberFiles para soltarlos mediante Windows OLE en el Escritorio, el Explorador o apps externas (compatible con rutas locales, UNC y MTP)
- **Portapapeles**: cortar, copiar y pegar con los atajos de Windows
- **Centro de operaciones (Ctrl+J)**: copia, movimiento, extracción y creación de ZIP pasan por una cola con progreso, pausa, reanudación, cancelación y errores por elemento; el botón de la barra de estado cuenta las operaciones completadas y fallidas desde tu última revisión, para que no se pase nada entre revisiones
- **Historial de deshacer**: las últimas diez acciones compatibles se revierten desde la barra de herramientas o desde el menú contextual del panel, con el motivo indicado cuando una acción no se puede deshacer
- **Crear y renombrar**: carpeta nueva, documento de texto nuevo, acceso directo nuevo, renombrado individual y un estudio de renombrado múltiple con buscar y reemplazar, prefijo, sufijo, numeración secuencial y cambios de mayúsculas; renombrar y copiar ruta están en la barra de acciones del panel, el campo de nombre ocupa la fila y un clic en el nombre de un elemento seleccionado inicia el renombrado en línea
- **Fechas y atributos (Ctrl+Enter)**: modifica las fechas de Creación, Modificación y Último acceso, aplica la hora actual, copia una fecha a otra, desplaza horas con ajustes relativos `+/−`, cambia Solo lectura, Oculto y Sistema por profundidad de subcarpetas y deshaz con Ctrl+Z
- **Copiar ruta**: Alt+C copia la ruta de la selección, o la de la carpeta actual si no hay selección, desde la barra de acciones, el menú contextual o la paleta de comandos
- **Mostrar más opciones**: los menús contextuales del panel y de la barra lateral incluyen una entrada que abre el menú contextual completo del Explorador para la selección, con las extensiones de Windows y de terceros intactas
- **Borrado a tu manera**: las eliminaciones van a la Papelera de reciclaje mediante el Shell, y Shift+Supr abre el diálogo con el borrado permanente ya marcado; el diálogo puede recordar el modo elegido para que las siguientes eliminaciones lo omitan, y Configuración › Eliminación restaura la confirmación o hace que el borrado permanente sea el predeterminado. La barra lateral muestra el contenido de la Papelera con acciones de restaurar y vaciar, y acepta archivos soltados sobre su fila enviándolos a la papelera
- **Conflictos de nombre**. Al copiar o mover entre carpetas locales, compara rutas, tamaños y fechas de modificación. Puedes omitir, conservar ambos o reemplazar archivos normales. Puedes aplicar la elección al resto de los conflictos compatibles de esa transferencia. Las carpetas se mantienen separadas.
- **Operaciones → Recuperación**. Los archivos reemplazados permanecen en carpetas ocultas en el destino hasta que los recuperes o descartes. Recupéralos antes de mover o borrar la carpeta de destino. Tras una interrupción, CyberFiles ofrece las copias parciales registradas al arrancar. Al recuperar se añade un número si hace falta y se marca la copia incompleta con `.partial`. Descartar requiere confirmación y usa la Papelera.

### 🗜️ Archivos comprimidos y vista previa
- **Vista previa de comprimidos**: lista el contenido de archivos ZIP y RAR, con petición de contraseña en los protegidos
- **Extracción**: extrae aquí o en una carpeta con el nombre del archivo, rechazando rutas no seguras
- **Crear ZIP**: comprime la selección o la carpeta actual en un archivo nuevo
- **Panel de propiedades**: vistas previas de texto, código, Markdown, HTML, imágenes y PDF, además de tamaño, fecha de modificación, ruta completa e insignias de atributos `R`, `H` y `S`; los archivos de audio y vídeo se reproducen directamente en el panel con controles de reproducción, transmitiendo desde el disco sin copiar el archivo, y los formatos que el reproductor no puede manejar ofrecen abrir el archivo con su aplicación; al seleccionar una carpeta se añade un bloque de contenido con sus archivos, carpetas, tipo de contenido y tamaño total
- **Vistas previas de imagen**: PNG, JPEG, GIF, WebP, BMP, TIFF, ICO y SVG en el panel, con la misma miniatura en el tooltip del archivo y en las vistas de elementos
- **Acciones rápidas**: copiar la ruta completa o abrir el diálogo de propiedades original de Windows

### 🔎 Búsqueda y herramientas
- **Paleta de comandos (Ctrl+K)**: salta a comandos y ubicaciones sin dejar el teclado
- **Buscador global de archivos**: busca por nombre o patrón, usa expresiones regulares, filtra por tamaño, tipo o categoría y localiza cualquier resultado en el panel activo
- **Búsqueda en contenido**: busca texto que CyberFiles ya haya previsualizado, con una nota explícita sobre qué se busca
- **Historial de búsquedas**: reutiliza o borra consultas recientes
- **Guía de atajos con búsqueda (?)**: el mapa de teclas completo, filtra por acción, tecla o grupo sin distinguir mayúsculas ni acentos, y está disponible desde la barra de herramientas, la barra de estado y el menú Ayuda de la bandeja; **F1** abre Acerca de
- **Tamaño de carpetas**: mantén el puntero sobre una carpeta para calcular su total, o pídelo desde la columna; los contadores de la barra de estado abren los atajos de selección y explican el total de la carpeta

### 🖥️ Integración con Windows
- **Iconos y propiedades nativos**: los iconos provienen de las aplicaciones asociadas en Windows y el botón de propiedades abre el diálogo real del sistema
- **Terminales y Explorador**: abre el Símbolo del sistema o PowerShell, con variantes de administrador, muestra la carpeta actual en el Explorador de archivos de Windows y salta a carpetas avanzadas de Windows
- **Bandeja del sistema**: un menú con paneles flyout laterales muestra el estado de la ventana, Acceso rápido y carpetas recientes sincronizados en vivo, el atajo global, enlaces de ayuda, otras apps de CyberGems y la configuración
- **Atajo global**: muestra u oculta CyberFiles desde cualquier lugar con una combinación configurable (Alt+Shift+F por defecto)
- **Control de instancias**: instancia única por defecto, con opción de permitir ventanas separadas en cada inicio
- **Menú contextual del Explorador**: una entrada opcional "Abrir en CyberFiles" en el menú contextual de las carpetas abre esa carpeta en una pestaña nueva; se registra solo para tu usuario y se elimina al desactivar la opción o desinstalar la app
- **Gestor de carpetas predeterminado y atajo `Win+E`**: activa **Abrir carpetas y unidades con CyberFiles de forma predeterminada** en **Configuración → General → Integración con Windows** para que tu cuenta abra carpetas y unidades en CyberFiles, y activa por separado el ajuste para interceptar **`Win+E`** con comportamiento configurable si la ventana ya está abierta. Excluye carpetas concretas para que se abran en el Explorador de Windows desde el menú contextual de carpeta o fondo (con insignia visual y respaldo/importación JSON), o desactiva cualquier ajuste, restablece preferencias o desinstala desde la misma cuenta de Windows para restaurar la asociación previa. Disponible en la edición instalada; carpetas virtuales y diálogos del sistema siguen en Windows y las apps que llaman explícitamente al Explorador aún pueden abrirlo.
- **Inicio con Windows**: abre CyberFiles automáticamente al iniciar sesión, con un modo opcional de inicio minimizado que mantiene en la bandeja los arranques del sistema mientras que los que haces tú siempre muestran la ventana
- **Actualizaciones integradas**: el aviso flotante muestra un adelanto de las notas, indica el progreso cuando inicias la descarga y te deja decidir cuándo reiniciar. Las copias instaladas verifican la firma del instalador y las portátiles verifican el ZIP con la suma SHA-256 publicada.
- **Memoria de ventana**: se restauran tamaño, posición y estado maximizado, y al cerrar puedes minimizar a la bandeja o salir con la decisión recordada
- **Detalle en la barra de estado**: recuentos de carpetas, tamaño de la selección, capacidad de la unidad, longitud de la ruta, fecha, hora y zona horaria

### 🎨 Personalización
- **3 temas con 10 tintes de acento**: CyberFiles, Gris y Claro, cada uno con diez tintes de acento, vistas previas en vivo en miniatura y una marca de la app que sigue el tema y el tinte activos
- **Interfaz multilingüe**: interfaz en inglés, español, alemán, francés, italiano y portugués con un catálogo JSON por idioma
- **Formatos de fecha**: estilo de la aplicación, configuración regional del sistema o ISO
- **Opciones de visualización**: resaltado de elementos recientes y estilo de elementos ocultos con tus propios colores, miniaturas de imágenes en tooltips, avisos y tooltips opcionales
- **Escala de la interfaz y avisos**: tamaño de texto del listador con filas y cabeceras escaladas, y duración de los avisos de 1,5 a 15 segundos con pausa al pasar el cursor y botón de cierre
- **Etiquetas de la barra**: muestra el nombre de cada acción junto a su icono a la derecha, izquierda, arriba o abajo, o deja solo los iconos; los atajos de teclado siguen en el tooltip de cada botón
- **Comportamiento al escribir**: elige si la primera letra escrita en un panel rellena el filtro o salta al primer nombre que coincide
- **Búsqueda en la configuración**: filtra los ajustes de todas las pestañas desde un solo campo
- **Restablecimiento de fábrica**: Configuración › General devuelve cada preferencia, estilo de carpeta, acceso rápido e historial a su valor inicial, sin tocar tus archivos
- **Configuración rápida**: asistente inicial de tres pasos (Apariencia, Configuración y Listo) para idioma, tema, tinte de acento, estilo de carpetas, comportamiento al iniciar y menú contextual del Explorador, reabrible desde Configuración

---

## ⬇️ Instalación

### Instalar

1. Descarga la [última versión](https://github.com/CyberGems/CyberFiles/releases/latest)
2. Ejecuta el instalador NSIS, o extrae el ZIP portable y abre `CyberFiles.exe`
3. Sigue la configuración rápida para elegir idioma, tema, tinte de acento, estilo de carpetas, comportamiento al iniciar y menú contextual del Explorador

El instalador ofrece una instalación por usuario o para todo el sistema; la opción para todo el sistema puede pedir aprobación de administrador. El instalador usa la ilustración de CyberFiles y ofrece los seis idiomas de la suite en un diálogo de selección que solo se aplica al instalador; la app conserva su propio ajuste de idioma y sigue Windows en el primer inicio. Una página localizada de Opciones de inicio ofrece iniciar CyberFiles con Windows y refleja una entrada existente al reinstalar. La página final de instalación ofrece ejecutar CyberFiles en cuanto termine. Si falta el entorno Microsoft Edge WebView2 Evergreen Runtime, el instalador descarga su bootstrapper, por lo que necesitas conexión a internet durante la instalación.

Los archivos de la versión incluyen `SHA256SUMS.txt` con las sumas de comprobación de ambos paquetes, para que puedas verificar una descarga antes de ejecutarla.

### Edición portable

El ZIP portable contiene `CyberFiles.exe` y un breve `README.txt`. Extráelo donde quieras y ejecuta el archivo; no hace falta instalador. La configuración y el perfil de WebView2 se guardan en la carpeta `CyberFiles_Data` junto al ejecutable, así que conserva esa carpeta al mover o respaldar la aplicación y mantén la ubicación con permisos de escritura.

El perfil portable es independiente del de una copia instalada, y ambas ediciones pueden ejecutarse a la vez. Los paquetes portables están destinados a Windows 10 y 11 en x64 y requieren WebView2 Evergreen Runtime, que ya está presente en instalaciones actuales de Windows 11 y en muchas de Windows 10 actualizadas.

### 🛡️ Windows SmartScreen

Windows puede mostrar un aviso de SmartScreen la primera vez que ejecutas el instalador de CyberFiles: es una app de hobby sin firma, así que Windows todavía no tiene reputación del archivo. Es lo esperado; el código es público para que puedas inspeccionar exactamente qué hace. Lo mismo puede aparecer al abrir la versión portable.

Para continuar:

<details>
<summary><strong>Ver cómo ejecutar el instalador (paso a paso)</strong></summary>

Windows muestra este aviso con cualquier instalador sin un certificado de firma de código de pago; no significa que el archivo sea inseguro. <strong>No</strong> pulses "No ejecutar":

1. Ejecuta el instalador descargado `CyberFiles_<version>_x64-setup.exe`. Windows puede mostrar el diálogo azul "Windows protegió tu PC".

![Aviso de Windows SmartScreen](https://cybergems.org/branding/smartscreen-warning.svg)

2. Pulsa el enlace pequeño **Más información**. El diálogo expandido muestra tu instalador: `CyberFiles_<version>_x64-setup.exe`.

![Diálogo de SmartScreen tras Más información](https://cybergems.org/branding/smartscreen-runanyway.svg)

3. Pulsa **Ejecutar de todas formas**. El instalador arranca con normalidad.

Puedes verificar el archivo de forma independiente: compara el SHA con el de la versión en GitHub, analízalo en VirusTotal o compílalo desde el código fuente. Más detalles: [guía de SmartScreen en el sitio web](https://cybergems.org/es/download#smartscreen).

</details>

---

## 🧭 Cómo usar la app

CyberFiles se abre en **Este equipo**, mostrando unidades y carpetas habituales de Windows en lugar de pedirte que elijas una carpeta.

1. Selecciona una unidad o carpeta para empezar a navegar; la barra lateral contiene ubicaciones, no archivos.
2. Usa `Tab` para cambiar entre paneles y `F5` para copiar la selección al panel opuesto.
3. Pulsa `?` para abrir la guía de atajos con búsqueda, `F1` para Acerca de o `Ctrl+L` para ocultar el panel de ubicaciones.

Las preferencias de diseño se guardan en este equipo y las carpetas grandes se cargan progresivamente al desplazarte. Abrir una ubicación de la barra lateral en una pestaña nueva está activado por defecto y se puede cambiar en **Configuración**.

Consulta [¿Cómo se usa CyberFiles?](https://github.com/CyberGems/CyberFiles/wiki/How-Do-You-Use-es) para ver ejemplos cotidianos y las guías completas de la wiki.

---

## 🛠️ Stack tecnológico y arquitectura


### Requisitos del sistema

| Requisito | Mínimo |
|---|---|
| **Sistema operativo** | Windows 10 u 11 de 64 bits |
| **Arquitectura** | x64 |
| **Procesador** | Doble núcleo a 2 GHz o equivalente |
| **Memoria** | 4 GB |
| **Espacio en disco** | ~150 MB |
| **Entorno de ejecución** | WebView2 Evergreen Runtime |
| **Privilegios** | Usuario estándar (la instalación global puede pedir Administrador) |

- **Plataforma:** Windows 10 y 11 (x64)
- **Shell de escritorio:** Tauri 2 con Rust
- **Interfaz:** React 19, TypeScript, Vite y Tailwind CSS 4
- **Integración con Windows:** los crates `windows` y `windows-sys` para operaciones del Shell, arrastrar y soltar OLE, acceso a dispositivos portátiles WPD (MTP/PTP), extracción de iconos, información de unidades y la Papelera de reciclaje
- **Archivos comprimidos:** el crate `zip` (con AES) y `unrar-rs`
- **Almacenamiento:** sin base de datos; las preferencias viven en el perfil de WebView y en pequeños archivos JSON de la carpeta de configuración
- **Entorno de ejecución:** Microsoft Edge WebView2 Evergreen Runtime

```
CyberFiles/
├── src/                        Frontend React
│   ├── components/             Paneles, pestañas, diálogos, ajustes, vista previa
│   ├── hooks/                  Hook de arrastre externo del sistema
│   ├── locales/                Un catálogo JSON por idioma (inglés, español, alemán, francés, italiano, portugués)
│   ├── themes/                 Contexto de temas
│   ├── tray/                   Ventana de bandeja, catálogo de la suite y estilos
│   ├── utils/                  Utilidades de archivos, espacios de trabajo, índice de búsqueda
│   ├── App.tsx                 Estructura de la app, estado y teclado
│   └── main.tsx                Punto de entrada del frontend
├── src-tauri/
│   ├── src/main.rs             Comandos, integración con el Shell, bandeja y atajo global
│   ├── src/languages.rs
│   ├── src/update_download.rs
│   ├── src/windows_file_icons.rs
│   ├── src/windows_folder_handler.rs
│   ├── src/windows_outbound_drag.rs
│   ├── src/windows_portable_devices.rs
│   ├── installer.nsh           Script del instalador NSIS y cadenas de idiomas
│   ├── Cargo.toml
│   └── tauri.conf.json
├── scripts/                    Empaquetado portable, comprobaciones i18n, pruebas de humo y helpers de desarrollo
├── public/                     Iconos de la aplicación
├── tray.html                   Entrada de la ventana de bandeja
├── vite.config.ts
└── package.json
```

### Puntos clave de la arquitectura

- **Rust controla el sistema de archivos**: copiar, mover, renombrar, borrar, comprimir y consultar unidades ocurre en comandos nativos, no en el webview
- **Comportamiento fiel al Shell de Windows**: los borrados usan `IFileOperation` con la marca de reciclaje, los iconos vienen de las listas de imágenes del Shell y las propiedades abren el diálogo real de Windows
- **Transferencias en cola**: las operaciones informan del progreso y del resultado por elemento, de modo que los fallos parciales siguen visibles
- **Dos puntos de entrada en el frontend**: `index.html` para la ventana principal y `tray.html` para el menú transparente de la bandeja, compilados por una sola configuración de Vite
- **Interfaz diferida**: el panel de archivos y cada diálogo se cargan bajo demanda, lo que mantiene ligero el arranque

### Compilar desde el código fuente (desarrolladores)

Solo es necesario si quieres trabajar en CyberFiles o compilarlo tú mismo; los usuarios habituales pueden saltarse esta sección.

#### Requisitos

Node.js 22 o superior (el flujo de publicación usa Node 24), un toolchain estable de Rust con el target `x86_64-pc-windows-msvc` y los [requisitos de Tauri para Windows](https://v2.tauri.app/start/prerequisites/): herramientas de compilación de Microsoft C++ y el entorno WebView2. Compilar el instalador también requiere NSIS.

#### Desarrollo

```powershell
npm ci
npm run dev
```

`npm run dev` inicia la app de escritorio mediante Tauri y gestiona el servidor de Vite internamente.

#### Inspección de la interfaz en un navegador

`npm run dev:vite-internal` sirve el renderer en `http://127.0.0.1:1421/` sin el shell de Tauri. La interfaz se muestra ahí para revisar el diseño, los temas, los seis idiomas y los textos sin necesitar una ventana nativa. Una banda en la parte superior indica que CyberFiles es una aplicación de escritorio para Windows y que esa ventana solo sirve para inspeccionarla: las operaciones de archivos, la bandeja y el actualizador son comandos de Rust y responden con el mensaje de solo escritorio. No es una forma compatible de usar la app.

#### Comprobaciones y pruebas

```powershell
npm test
npm run test:native
npm run check
npm run i18n:check
```

`npm test` ejecuta las pruebas unitarias de TypeScript, `npm run test:native` las de Rust, `npm run check` la comprobación de tipos, las guardias de hooks y la compilación del frontend, y `npm run i18n:check` verifica que cada catálogo cubra las claves referenciadas con los mismos marcadores y formas plurales.

`npm run lint` ejecuta la comprobación de tipos junto con las guardias de hooks y la guardia de `any` explícito. Las guardias de hooks también se ejecutan por separado con `npm run check:hooks`. Informan de hooks que se ejecutan condicionalmente y de hooks cuyo array de dependencias omite un valor que el callback lee, las dos mitades de las reglas `react-hooks` de React que ESLint no puede aportar aquí.

#### Compilación

```powershell
npm run build:desktop
npm run build:installer
npm run build:portable
```

El ejecutable de depuración se genera en `src-tauri/target/debug/CyberFiles.exe`. La compilación del instalador crea un paquete NSIS en `src-tauri/target/release/bundle/nsis`, y la portable crea un ZIP en `src-tauri/target/release/bundle/portable`. La primera compilación nativa tarda varios minutos mientras se compilan las dependencias de Rust.

Publicar una etiqueta `v*` cuya versión coincida con `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` compila y publica una versión. Antes de etiquetar, rellena `.github/release-template.md` con las notas; la CI valida esa plantilla y la usa como cuerpo del release. El mensaje de la etiqueta no se usa como resumen.

#### Firma de las versiones

Las copias instaladas verifican cada actualización con una clave minisign. La clave pública vive en `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`); la privada es el secreto `TAURI_SIGNING_PRIVATE_KEY` del repositorio, junto con `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` si la clave tiene contraseña. Sin ese secreto el flujo de publicación se detiene antes de compilar, porque un instalador sin firma se instalaría y luego nunca se actualizaría.

Cada versión escribe además `latest.json` (versión, notas, URL del instalador y firma) y lo publica en la rama `updater`. La app lee esa rama en lugar de `releases/latest/download/latest.json`, para que el manifiesto del actualizador no dependa de qué versión marque GitHub como latest y quede fuera de la lista de releases. Las compilaciones portables descargan el archivo desde el release y verifican la misma firma minisign antes de reemplazarlo, por lo que el ZIP portable se publica junto a su archivo `.sig`.

Secretos opcionales del release:

- `VIRUSTOTAL_API_KEY`: ejecuta el escaneo de VirusTotal del instalador y del ZIP portable. Sin él, el escaneo se omite y el release continúa.
- `WINGET_PAT`: activa el flujo de envío a winget. Sin él, el kit de winget queda inactivo y no se abre ningún PR.

### 🧪 Estado del proyecto

CyberFiles es una versión preliminar temprana centrada en Windows. La versión actual valida el instalador empaquetado, la edición portable y los flujos ampliados de gestión de archivos. Otras plataformas de escritorio no se han validado.

Tres limitaciones actuales son intencionadas y están documentadas:

- **Las ubicaciones de red no se pueden usar como destino de borrado.** El borrado a la Papelera acepta solo rutas locales canónicas en unidades fijas o extraíbles; las rutas UNC, las unidades de red asignadas, los medios ópticos y las raíces del sistema de archivos se rechazan con un error por elemento. Usa el Explorador de Windows para borrar en red.
- **Los dispositivos portátiles borran de forma permanente.** El almacenamiento MTP/PTP no tiene Papelera de reciclaje en Windows, así que eliminar elementos de un teléfono o cámara los borra de forma permanente tras una confirmación explícita.
- **Vaciar la Papelera sigue el comportamiento de Windows.** Pasa una ruta nula al Shell, que vacía las Papeleras de todas las unidades, así que su alcance puede ser mayor que el del indicador de estado. Es permanente y no se puede deshacer.

Consulta [Operaciones de archivos y seguridad](https://github.com/CyberGems/CyberFiles/wiki/File-Operations-and-Safety-es) para la lista completa de comportamientos.

### 🌍 Ayuda a traducir

¿Encontraste una redacción mejor o un error en una traducción? Abre un pull request contra el catálogo de un idioma en este repositorio. Cambia solo el valor traducido, usa un pull request por idioma y ejecuta la verificación de localización antes de enviarlo. Consulta la [guía de traducciones](https://github.com/CyberGems/CyberFiles/wiki/Languages-and-Localization-es) para la ruta del catálogo y el comando.

### 🤝 Contribuir

Las contribuciones son bienvenidas. Abre un issue describiendo el cambio antes de empezar un trabajo grande y envía pull requests contra la rama principal. Mantén cada texto visible para el usuario en todos los idiomas que se envían y actualiza todos los catálogos en el mismo cambio; `npm run i18n:check` verifica los catálogos.

### 🙏 Agradecimientos

CyberFiles se apoya en componentes de código abierto como [Tauri](https://tauri.app/), [React](https://react.dev/), [Vite](https://vite.dev/), [Tailwind CSS](https://tailwindcss.com/), [Lucide](https://lucide.dev/), el crate [`zip`](https://crates.io/crates/zip) y [`unrar-rs`](https://crates.io/crates/unrar-rs), gracias a sus autores y mantenedores.

La compatibilidad con RAR incluye código fuente de UnRAR. Sus términos de licencia se reproducen en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## ⌨️ Atajos de teclado

| Tecla | Acción |
|---|---|
| `Tab` | Cambiar entre el panel izquierdo y el derecho |
| `F1` | Abrir Acerca de |
| `?` | Abrir la guía buscable de atajos de teclado |
| `F2` | Renombrar el elemento seleccionado |
| `Alt+C` | Copiar la ruta de la selección, o la de la carpeta si no hay selección |
| `F3` | Mostrar u ocultar la previsualización |
| `Espacio` | Seleccionar o quitar el elemento enfocado |
| `Ctrl+L` | Mostrar u ocultar el panel de ubicaciones |
| `F5` | Copiar la selección al panel opuesto |
| `F6` | Mover la selección al panel opuesto |
| `F7` | Crear una carpeta en la ubicación actual |
| `Ctrl+R` | Abrir el renombrado múltiple |
| `Ctrl+Enter` | Editar fechas y atributos de la selección |
| `Alt+Enter` | Abrir Propiedades de Windows del elemento seleccionado |
| `Ctrl+F` | Buscar por nombre, ruta o contenido disponible |
| `Ctrl+K` | Abrir la paleta de comandos y ubicaciones |
| `Ctrl+J` | Mostrar u ocultar el centro de operaciones |
| `Ctrl+T` / `Ctrl+W` | Abrir una pestaña / cerrar la pestaña activa |
| `Ctrl+1` a `Ctrl+4` | Cambiar entre las vistas Detalles, Lista, Iconos grandes y Mosaicos |
| `Ctrl+=` / `Ctrl+-` | Ampliar o reducir las celdas de las vistas Iconos grandes y Mosaicos |
| `Ctrl+A` | Seleccionar todos los elementos visibles |
| `Shift+flechas` | Ampliar o reducir la selección |
| `Shift+Inicio` / `Shift+Fin` | Seleccionar hasta el principio o el final de la lista |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copiar, cortar y pegar archivos |
| `Backspace` | Subir a la carpeta superior |
| `Enter` | Abrir una carpeta o un archivo |
| `Supr` | Enviar la selección a la Papelera de reciclaje, o borrar permanentemente con `Shift+Supr` |
| `Esc` | Cerrar diálogos y salir del filtro |
| `Alt+Shift+F` | Mostrar u ocultar CyberFiles (global, configurable) |

Pulsa `?` o elige **Atajos de teclado** en el menú Más de la barra de título o en el menú Ayuda de la bandeja para abrir la guía buscable de atajos. Agrupa todos los atajos y filtra las filas por acción, tecla o grupo mientras escribes, sin distinguir mayúsculas ni acentos; Esc limpia la consulta antes de cerrar.

Con la lista de archivos enfocada, escribir letras rellena el filtro de forma predeterminada, o salta a un nombre coincidente si desactivas esa opción en Configuración › Navegación; en el modo de salto, repetir la letra recorre las coincidencias. Con el orden manual del Acceso rápido, Alt+Arriba y Alt+Abajo mueven el acceso enfocado. Los menús contextuales y de pestañas se navegan por completo con el teclado: las flechas mueven entre elementos y bandas, Enter o Espacio activan el elemento enfocado y los submenús se abren como ventanas ancladas junto a su origen. En las vistas Iconos grandes y Mosaicos, mantener Ctrl mientras giras la rueda del ratón recorre las celdas de vista previa por los mismos cuatro tamaños que los atajos Ctrl+= y Ctrl+- , incluidos los gestos de pellizco en touchpads de precisión.

---

## ⭐ Dale una estrella a CyberFiles

¿Te sirve **CyberFiles**? Deja una ⭐ en GitHub para apoyar el desarrollo y ayudar a más personas a encontrarla.

<p align="center">
  <a href="https://github.com/CyberGems/CyberFiles">
    <img src="https://cybergems.org/media/star/cyberfiles-star-es.gif" alt="Dale una estrella a CyberFiles en GitHub" width="680" />
  </a>
</p>

---

## ❤️ Donar

**CyberFiles** es 100% gratis y de código abierto. Si te resulta útil, por favor considera [donar](https://cybergems.org/es/donate) o [dar una estrella al repo en GitHub](https://github.com/CyberGems/CyberFiles) para apoyar el desarrollo continuo. [Lee la historia completa](https://cybergems.org/es/about/) del proyecto. ¡Gracias! 🙏

<p align="center">
  <a href="https://github.com/sponsors/CyberGems"><img src="https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Patrocinar CyberGems en GitHub" /></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=M4PY3UPJA5Y6Q"><img src="https://img.shields.io/badge/Donar-PayPal-0070BA?style=for-the-badge&logo=paypal" alt="Donar por PayPal" /></a>
</p>

<p align="center">
  <a href="https://ko-fi.com/cybergems"><img src="https://img.shields.io/badge/Ap%C3%B3yame_en_Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Apóyame en Ko-fi" /></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cybergems"><img src="https://img.shields.io/badge/Invitarme_a_un_caf%C3%A9-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Invitarme a un café" /></a>
</p>

<div align="center">

<details>
<summary><b>Donaciones en criptomonedas (BTC, ETH, USDT, LTC, DOGE): pulsa para ver las direcciones</b></summary>

| Activo | Dirección | QR |
|---|---|---|
| **<img src="assets/donate/btc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;BTC** | <pre><code>bc1q5mxzz05nmvsheqzx7970euswta3fksxzcfzag4</code></pre> | <img src="assets/donate/qr-btc.png" width="90" height="90" alt="QR BTC" /> |
| **<img src="assets/donate/eth.svg" width="18" height="18" alt="" />&nbsp;&nbsp;ETH** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="QR ETH" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (ERC20 / BEP20)** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="QR USDT" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (TRC20)** | <pre><code>TSVbSk1HSyZ1NprCnAYiw56ECwXgH887mD</code></pre> | <img src="assets/donate/qr-usdt-tron.png" width="90" height="90" alt="QR USDT TRC20" /> |
| **<img src="assets/donate/ltc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;LTC** | <pre><code>LWGnEHgcFCE2BRkzLnsdPDD8Y8ZeDK577X</code></pre> | <img src="assets/donate/qr-ltc.png" width="90" height="90" alt="QR LTC" /> |
| **<img src="assets/donate/doge.svg" width="18" height="18" alt="" />&nbsp;&nbsp;DOGE** | <pre><code>DRJ8XKP6PiSZ2amMWDeBawkfD2Sy2WTBsy</code></pre> | <img src="assets/donate/qr-doge.png" width="90" height="90" alt="QR DOGE" /> |

> ⚠️ Envía solo el activo seleccionado en la red indicada. Usar la red equivocada provoca la pérdida permanente de los fondos.

</details>

</div>

---

## 📄 Licencia

CyberFiles se distribuye bajo los términos de la Licencia Pública General GNU v3.0. Consulta [LICENSE](LICENSE) para el texto completo de la licencia.

Este proyecto usa asistentes de programación con IA. Consulta la [declaración de uso de IA](AI-DISCLOSURE.es.md).

Copyright (C) 2026 CyberGems

---

## ❓ Preguntas frecuentes

Para guías de uso, configuración, atajos de teclado, detalles de seguridad y solución de problemas, visita la [wiki de CyberFiles](https://github.com/CyberGems/CyberFiles/wiki/Home-es):

| Página | Qué cubre |
|---|---|
| [Cómo se usa CyberFiles](https://github.com/CyberGems/CyberFiles/wiki/How-Do-You-Use-es) | Este equipo, paneles, pestañas, vistas e inspección de elementos |
| [Configuración](https://github.com/CyberGems/CyberFiles/wiki/Settings-es) | Temas, idioma, navegación, inicio y atajo global |
| [Operaciones de archivos y seguridad](https://github.com/CyberGems/CyberFiles/wiki/File-Operations-and-Safety-es) | Cola, deshacer, Papelera y restricciones de red |
| [Instalación y configuración](https://github.com/CyberGems/CyberFiles/wiki/Installation-and-Setup-es) | Versiones, edición portable, comandos de desarrollo y compilaciones |
| [Atajos de teclado](https://github.com/CyberGems/CyberFiles/wiki/Keyboard-Shortcuts-es) | Mapa completo de teclas, incluidos Ctrl+J, Ctrl+Z, Ctrl+H/E/B/G, Alt+1/2/3 y Alt+W |
| [Solución de problemas](https://github.com/CyberGems/CyberFiles/wiki/Troubleshooting-es) | Dudas habituales sobre operaciones, archivos comprimidos y atajos |

---

<div align="center" style="background:#0D0F17; border:1px solid rgba(0,255,255,0.12); border-radius:12px; padding:28px 20px; margin-top:32px;">

### ¡Gracias por usar CyberFiles! 🎉

Creado por [**CyberGems**](https://cybergems.org/es/)

</div>
<p align="center">
  <a href="https://www.reddit.com/submit?url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles&title=CyberFiles%3A%20un%20gestor%20de%20archivos%20de%20doble%20panel%20para%20Windows"><img src="https://img.shields.io/badge/Compartir_en_Reddit-FF4500?style=for-the-badge&logo=reddit&logoColor=white" alt="Compartir en Reddit" /></a>
  &nbsp;<a href="https://twitter.com/intent/tweet?text=CyberFiles%3A%20un%20gestor%20de%20archivos%20de%20doble%20panel%20para%20Windows&url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Compartir_en_X-1DA1F2?style=for-the-badge&logo=x&logoColor=white" alt="Compartir en X" /></a>
  &nbsp;<a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Compartir_en_Facebook-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Compartir en Facebook" /></a>
  &nbsp;<a href="mailto:?subject=CyberFiles%3A%20un%20gestor%20de%20archivos%20de%20doble%20panel%20para%20Windows&body=CyberFiles%3A%20un%20gestor%20de%20archivos%20de%20doble%20panel%20para%20Windows%20https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Compartir_por_Email-EA4335?style=for-the-badge&logo=gmail&logoColor=white" alt="Compartir por correo" /></a>
  &nbsp;<a href="https://t.me/share/url?url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles&text=CyberFiles%3A%20un%20gestor%20de%20archivos%20de%20doble%20panel%20para%20Windows"><img src="https://img.shields.io/badge/Compartir_en_Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Compartir en Telegram" /></a>
  &nbsp;<a href="https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgithub.com%2FCyberGems%2FCyberFiles"><img src="https://img.shields.io/badge/Compartir_en_LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="Compartir en LinkedIn" /></a>
</p>

---

## 🔗 Ver también

Más aplicaciones gratuitas, de código abierto y con la privacidad primero de [**CyberGems**](https://github.com/CyberGems):

| App | Descripción |
|:---:|---|
| 🕐&nbsp;[**CyberClock**](https://github.com/CyberGems/CyberClock#readme) | Reloj de escritorio con analógico y digital, calendario, temporizador, cronómetro y módulo de relajación. |
| 📢&nbsp;[**CyberFeeds**](https://github.com/CyberGems/CyberFeeds#readme) | Lector RSS y Atom de alto rendimiento y local-first, creado para la velocidad, la privacidad y la lectura limpia. |
| 🚀&nbsp;[**CyberLauncher**](https://github.com/CyberGems/CyberLauncher#readme) | Lanzador de aplicaciones de Windows con esquinas calientes, programador, monitor de sistema y terminal integrada. |
| 💻&nbsp;[**CyberManager**](https://github.com/CyberGems/CyberManager#readme) | Gestor de tareas ligero y de alto rendimiento, virtualizado y nativo de NT, una potente alternativa al Administrador de Tareas. |
| 📝&nbsp;[**CyberNotes**](https://github.com/CyberGems/CyberNotes#readme) | App de notas centrada en la privacidad con texto enriquecido, carpetas, pestañas y almacenamiento local protegido con bcrypt. |
| ⚡&nbsp;[**CyberPaste**](https://github.com/CyberGems/CyberPaste#readme) | Gestor de portapapeles centrado en la privacidad para texto, código, imágenes, HTML y archivos. |
| 📸&nbsp;[**CyberSnap**](https://github.com/CyberGems/CyberSnap#readme) | Suite de captura y anotación de pantalla con herramientas vectoriales, OCR de alta velocidad, grabación de pantalla y selector de color. |
| ⭐&nbsp;[**CyberTray**](https://github.com/CyberGems/CyberTray#readme) | Lanzador de bandeja de alto rendimiento con hotspots, monitoreo de sistema, gestor de procesos y una estantería con búsqueda de apps, archivos y enlaces. |
| 💫&nbsp;[**CyberViewer**](https://github.com/CyberGems/CyberViewer#readme) | Visor y editor de imágenes completo diseñado para usuarios casuales y avanzados. |
| 🛡️&nbsp;[**CyberWall**](https://github.com/CyberGems/CyberWall#readme) | Cortafuegos de Windows fácil de usar con reglas por aplicación en tiempo real gracias al motor kernel WFP. |

➡️ **[Todas las aplicaciones en cybergems.org](https://cybergems.org/es/)**
