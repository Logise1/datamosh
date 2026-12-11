# 🧊 Datamosh

**Prueba la app aquí 👉 [logise1.github.io/datamosh](https://logise1.github.io/datamosh/)**

*Live web app for real-time datamoshing on your phone: freeze the keyframe and let motion drag the image around.*

Datamosh es una web para hacer **datamoshing en directo** desde el móvil (o el ordenador). Grabas o eliges un vídeo, pulsas **MOSH** y la imagen se congela: lo que no se mueve se queda igual, y lo que se mueve arrastra los píxeles con él, con ese aspecto de **JPEG roto** típico del datamosh.

Todo funciona en tu navegador: el vídeo **no se sube a ningún servidor**. No usa librerías externas ni CDNs.

![Vista previa de Datamosh](assets/preview.png)

## Cómo se usa

1. Abre [la web](https://logise1.github.io/datamosh/) en el móvil.
2. Pulsa **📷 Cámara** para usar la cámara en directo, o **📁 Elegir vídeo** para grabar uno en ese momento o escogerlo de la galería.
3. Pulsa el botón grande **🧊 MOSH** (o toca la imagen). El indicador de arriba cambia a **SIN KEYFRAME**.
4. Quédate quieto y mueve el móvil (o algo delante de la cámara): la imagen se queda pegada y se arrastra con el movimiento.
5. Pulsa **MOSH** otra vez para volver al vídeo normal, o **↺ Reset keyframe** para limpiar la imagen congelada.
6. Con **⏺ REC** grabas el resultado y luego puedes **guardarlo o compartirlo**.

## Funciones

- 🧊 **MOSH**: quita el keyframe y aplica los vectores de movimiento al fotograma congelado (como un P-frame sin I-frame).
- 📷 **Cámara en directo** (delantera o trasera con **🔄 Girar**) o **vídeo de la galería**.
- 🎚️ **Intensidad**: cuánto se arrastra la imagen (1x a 2,6x).
- 🧱 **Tamaño de bloque**: 8, 16 o 32 píxeles.
- 🟨 **Look JPEG**: bloques aplanados y cuantizados.
- 🌈 **Color glitch**: separa los canales de color en las zonas con movimiento.
- ⏺ **Grabación** del resultado (MP4 o WebM según el navegador) con opción de compartir.
- 📱 Diseño moderno y adaptable, pensado para el móvil, con soporte para el *safe area* del iPhone y posibilidad de añadirla a la pantalla de inicio.

## ¿Por qué funciona la cámara en directo?

Los navegadores solo permiten usar la cámara en páginas **seguras (HTTPS)** o en `localhost`. Un archivo `.html` abierto directamente en el móvil normalmente no puede. Como **GitHub Pages sirve la web por HTTPS**, la cámara en directo funciona desde el enlace de arriba.

## Cómo funciona (resumen técnico)

- El vídeo se reduce a unos 360 px de ancho y se pasa a escala de grises.
- Entre fotogramas se estiman los **vectores de movimiento** por bloques con una búsqueda en 4 pasos (SAD).
- Con MOSH activo, esos vectores se aplican sobre un **búfer de salida** en lugar de sobre el fotograma nuevo, así que la imagen vieja se va desplazando con el movimiento real.
- Un pequeño *residual* hace que la imagen real vuelva a aparecer poco a poco.
- La grabación se hace con `canvas.captureStream()` + `MediaRecorder`.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html` | La app completa (HTML, CSS y JS en un solo archivo) |
| `manifest.webmanifest` | Manifiesto para instalarla como app |
| `assets/` | Iconos y vista previa |
| `.nojekyll` | Evita que GitHub Pages procese el sitio con Jekyll |

## Licencia

[MIT](LICENSE) © 2026 Ariel Capdevila (Logise1)

## 🖥 Versión PC (`/pc/`)

Carga **dos vídeos**: el vídeo 1 se reproduce normal y, cuando termina, el movimiento del vídeo 2 arrastra los píxeles del último frame del vídeo 1 (como si se borrara el I-frame del vídeo 2). **↺ Refrescar** (o la tecla `R`) muestra el frame real del vídeo 2. **⬇ Exportar** graba el resultado en WebM con el audio.

Motor: datamosh de códec real con WebCodecs (H.264). El último frame del vídeo 1 entra como keyframe en el decodificador, se tira el keyframe del vídeo 2 y solo se le dan sus P-frames. Si el navegador no tiene WebCodecs H.264, usa una simulación WebGL (`?motor=webgl` para forzarla).
