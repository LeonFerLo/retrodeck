# RetroDeck

Reproductor multimedia analógico de escritorio (Electron), con un módulo intercambiable de casete, CD, VHS y DVD, un monitor CRT con filtros en WebGL, un osciloscopio de fósforo verde y vúmetros de aguja. Se engancha con una pestaña de YouTube mediante la extensión **RetroDeck Link** (Manifest V3).

## Puesta en marcha

```bash
npm install
npm start
```

Requisitos: Node 20 o superior. Electron 33 o superior.

### Extensión (Chrome / Brave / Edge 116 o superior)
1. Abrí `chrome://extensions` (o `brave://` / `edge://`) y activá el **Modo desarrollador**.
2. Usá **Cargar descomprimida** y elegí la carpeta `extension/`.
3. Abrí un video de YouTube y hacé **clic en el ícono de RetroDeck Link**. El badge cambia a `ON`.
4. Con RetroDeck abierto se enciende el LED **LINK**. Al darle play en YouTube, la app expulsa lo que esté sonando, mete un VHS o DVD con el nombre del canal y muestra el video en el CRT.

Para soltar la pestaña, volvé a hacer clic en el ícono. Mientras está capturada, el audio sale por RetroDeck y no por el navegador.

## Uso
| Acción | Cómo |
|---|---|
| Agregar música o videos | Arrastrarlos a la ventana, o usar **+ ARCHIVOS** / **+ CARPETA** |
| Play / Pausa | Teclas PLAY / PAUSE, o la barra espaciadora |
| Siguiente / anterior | Clic en FF / REW, o las flechas ← → |
| Avance o rebobinado con motor | **Mantener apretado** FF o REW |
| Expulsar | EJECT, o la tecla `E`. Si está sonando YouTube, pausa la pestaña y vuelve a la cola local |
| Formato | MIX (audio → casete o CD, video → VHS o DVD, fijo por artista), o un formato forzado. Se puede cambiar en caliente |
| Modo del CRT | Control remoto sobre el TV: ⏻ (encender/apagar) · AUTO (según el medio) · VHS · TV · DVD |
| Filtro de tubo | Botón **CRT** del control remoto (o tecla `C`): más curvatura, convergencia RGB, líneas de barrido, máscara de fósforo, halo y parpadeo, sólo en la pantalla del TV |
| TV a pantalla completa | Botón **⛶** del control remoto, tecla `F` o doble clic en la pantalla: el TV con marco, control y videocasetera ocupa toda la pantalla. Esc o doble clic para salir |
| Videocasetera | Visor debajo del TV: día y hora si no hay VHS; PLAY / STILL / FF / REW / STOP / EJECT con los indicadores de cinta animados cuando hay un VHS |
| Osciloscopio | Perilla TIEMPO (ventana de muestras), perilla MODO (Y-T o goniómetro X-Y) |
| Tubo 4:3 / 16:9 | Botón `4:3` del panel del TV |
| Imagen entera o zoom | Botón `ENTERO` / `ZOOM` (rellena la pantalla recortando los bordes) |
| Recorte de YouTube | `YT: VIDEO` muestra sólo el reproductor; `YT: PESTAÑA` muestra la pestaña completa |
| Tipo de vúmetro | `AGUJA: HORIZ` / `AGUJA: CURVA`, arriba a la derecha de los vúmetros |
| Distribución del monitor | Placa dorada del estante: `PANTALLA: AUTO` → `16:9` → `4:3`. En AUTO elige según la forma de la ventana y escala todo para que entre justo |
| Pantalla completa | `⛶ COMPLETA` o F11 |
| Otro monitor | `⇄ MONITOR` manda la ventana al siguiente monitor en pantalla completa. Al reabrir, vuelve al último monitor y tamaño |
| Publicidad de YouTube | Durante un anuncio aparece `SALTAR ▶▶|` en el visor (o tecla `A`); `AUTO` lo saltea solo apenas YouTube lo permite |
| Pestaña AUDIO | Solapa dorada a la derecha (Esc la cierra): emulación OFF/EMULADO, audio VHS Hi-Fi/lineal, desgaste de cinta, ecualizador gráfico de 5 bandas (doble clic = 0, FLAT = todo a 0) y tipo de control de volumen |
| Desgaste | Perilla continua de "casi nueva" a "gastada"; forzándola al final se engancha en AZAR (desgaste propio por artista). Para salir hay que tirar de nuevo con fuerza |
| Volumen | Perilla o palanca (configurable) junto a los vúmetros; rueda del mouse o teclas `+` / `-` |
| Lista de YouTube | Si el video es parte de una lista (o de la cola de YouTube Music), aparece en el papel; clic en un ítem para saltar |

La cola se guarda sola y se recupera al abrir de nuevo la app.

## Arquitectura

```
┌───────────── Navegador ─────────────┐        ┌──────────────── RetroDeck (Electron) ────────────────┐
│ content.js  → título/canal/estado   │        │ main.js   ventana · protocolo app:// · IPC archivos  │
│ background  → pestaña capturada     │        │ server.js hub 127.0.0.1:47800                        │
│ offscreen   → tabCapture + WebRTC ──┼─ WS ──▶│   /ws     relay app ⇄ ext (señalización + metadatos) │
│              (ofrece audio+video)   │◀─RTC──▶│   /media  archivos locales con Range + token         │
└─────────────────────────────────────┘        │ renderer: Player · Deck · CRT(WebGL) · Scope · VU    │
                                               └──────────────────────────────────────────────────────┘
```

- **Audio**: el archivo local (`<video>` con `createMediaElementSource`) y el stream de YouTube (`createMediaStreamSource`) entran en un mismo bus estéreo, y de ahí salen los `AnalyserNode` para L, R y la mezcla. Los sonidos mecánicos se sintetizan en `sfx.js` y van directo a la salida.
- **Cambio de medio** (`player.js` → `loadMedium`): si el siguiente tema es del mismo artista (nombre normalizado, sin "- Topic" ni "VEVO") y cae en el mismo formato, hace bobinado o búsqueda. Si no, expulsa, inserta el medio nuevo y arranca.
- **Seguridad**: el WS de la app exige un token por sesión, y el de la extensión sólo acepta orígenes `chrome-extension://`. Los archivos se sirven únicamente por id registrado, con el token en la URL.

## Estructura
```
main.js · server.js · preload.cjs
renderer/  index.html · styles.css · js/{main,player,deck,crt,scope,vu,audio,sfx,yt,queue-view}.js
extension/ manifest.json · background.js · offscreen.{html,js} · content.js · icons/
tools/test-hub.js   prueba del hub sin Electron (npm run test:hub)
```

## Problemas comunes
- **LINK apagado**: RetroDeck tiene que estar abierto, porque es el que levanta el puerto 47800. Si otro programa usa ese puerto, cambialo en `server.js` y en `extension/offscreen.js`.
- **Hay metadatos pero no video**: el WebRTC no conectó. En DevTools de la app (Ctrl+Shift+I) revisá `__retrodeck`. Una VPN o un firewall muy estricto pueden bloquear UDP en loopback.
- **La captura se corta al recargar la extensión**: hacé clic de nuevo en el ícono. Chrome exige un gesto del usuario para cada `tabCapture`.
- **MKV sin imagen**: Chromium no decodifica todos los códecs dentro de MKV. H.264, VP9 y AV1 andan; HEVC depende del sistema.

## Hoja de ruta
- **V1.2**: sistema de plugins/mods para skins y funciones analógicas; más realismo en la simulación (azimut de cabezas, Dolby B, tipos de cinta I/II/IV, rayones de CD).

## Para más adelante
- Flip de cara A/B del casete al final de la cinta, y "cargador" de 5 CDs.
- Ecualizador o "loudness" con perillas en el gabinete del osciloscopio.
- Ajustes de intensidad de los filtros del CRT (tracking, ruido, curvatura).
- Empaquetado con `npm run dist` (NSIS para Windows, AppImage para Linux).

## Generar la app instalable

```bash
npm install
npm run dist:win     # en Windows → dist/RetroDeck-<versión>-win-x64.exe (instalador) y RetroDeck-<versión>-portable.exe
npm run dist:linux   # en Linux   → dist/RetroDeck-<versión>-linux-x86_64.AppImage
```

- El instalador crea accesos directos en el Escritorio y el menú Inicio, y deja la extensión dentro de la instalación (`resources\extension`). El botón **⚙ EXTENSIÓN** del estante abre esa carpeta para cargarla en `chrome://extensions`.
- Sólo se puede abrir una instancia: si se vuelve a abrir, se trae la ventana existente al frente.
- Sin firma de código, Windows SmartScreen muestra "Windows protegió su PC" la primera vez: **Más información → Ejecutar de todas formas**.
- El ícono está en `build/icon.png` / `build/icon.ico` (cambialo y volvé a compilar).

## Publicar versiones (actualización automática)

1. Creá un repo **público** en GitHub (por ejemplo `retrodeck`) y subí este proyecto:
   ```bash
   git remote add origin https://github.com/TU-USUARIO/retrodeck.git
   git push -u origin main --tags
   ```
2. Al subir el tag `v1.0.0`, GitHub Actions (`.github/workflows/release.yml`) compila el instalador de Windows y el AppImage de Linux, y los publica en **Releases** junto con `RetroDeck-Link-extension.zip`.
3. Instalá esa versión. Desde ahí, para sacar una nueva: subí la versión en `package.json`, hacé commit, `git tag v1.0.1` y `git push --tags`. La app la encuentra (al abrir y cada 4 h), la descarga sola, avisa en el visor y se instala al cerrar o con **⟳ REINICIAR**.

La versión portable no se auto-actualiza (limitación de electron-updater); usá el instalador.

## macOS

El workflow también compila para Mac (Intel y Apple Silicon): en cada release aparecen `RetroDeck-<versión>-mac-arm64.dmg` (M1/M2/M3…) y `…-mac-x64.dmg` (Intel).

- La app no está firmada con un Developer ID de Apple (cuesta USD 99/año). La primera vez macOS la bloquea:
  abrila, cerrá el aviso y andá a **Configuración del Sistema → Privacidad y seguridad → "Abrir de todos modos"**.
  Alternativa por Terminal: `xattr -cr /Applications/RetroDeck.app`
- macOS no permite auto-instalar actualizaciones de apps sin firmar: en Mac la app avisa que hay una versión nueva y el botón **⬇ DESCARGAR** abre el release para bajar el `.dmg`.
- El workflow ahora tiene un botón **Run workflow** en la pestaña Actions para recompilar a mano.
