# Presentaciones story-first

## Intención
El sistema actual no es minimal y se ve tosco (letra grande, centrado
inconsistente). Se busca algo fino, minimalista y útil, tomando de iA
Presenter la idea de escribir la charla y derivar los slides.

## Objetivos
- El documento markdown es el guion; los slides salen de él.
- Un slide se ve igual en miniatura, presentación y PDF.
- Menos opciones y menos código.

No objetivos: editor visual, cajas posicionables, teleprompter propio,
exportar el guion.

Fracaso: funciona pero sigue habiendo ajustes que tocar para que un
slide se vea bien.

## Contexto
Extensión de Loica (se instala en `app/extensions/presentations/`, sin
package.json propio). Hoy hay tres renderizadores: `PresentView.tsx`
(reveal.js), `SlidePreview` en `PresentationEditorImpl.tsx` y
`pdf.server.ts` (weasyprint), cada uno con su separación de slides o sus
estilos.

## Alternativas
1. Solo CSS: rápido, mantiene la complejidad.
2. Story-first con un renderizador; reveal solo navega y muestra notas.
3. Sin reveal: más limpio, obliga a rehacer navegación y vista de orador.

Elegida: 2 (aprobada el 2026-12-22, junto con "párrafo = guion").

## Diseño

### Renderizador
Un módulo nuevo y puro, usado por los tres consumidores: separa slides,
reparte entre pantalla y notas, asigna layout, convierte a HTML y
sanitiza (DOMPurify, pantalla y notas).

### Sintaxis
- `---` separa slides. `----` se trata igual (sin sub-slides).
- En pantalla: títulos, listas, imágenes, citas, tablas, código.
- Párrafos de primer nivel: notas. Excepción: un párrafo que solo
  contiene imágenes va en pantalla.
- `Note:` sigue funcionando: todo lo posterior es nota, sea cual sea
  el tipo de bloque.
- Las notas de un slide se juntan en orden de aparición. Párrafos dentro
  de listas o citas van en pantalla. (Criterio propio.)
- Los comentarios `<!-- .slide: ... -->` se ignoran.
- Un `---` dentro de un bloque de código no separa.

### Layouts (automáticos)
Se evalúan en este orden, solo sobre lo visible en pantalla:

| Contenido | Layout |
|---|---|
| Solo títulos | portada: bloque centrado en vertical, alineado a la izquierda |
| Solo una imagen | imagen a sangre completa |
| Solo varias imágenes | imágenes en fila |
| Imágenes y otro contenido (incluidos títulos) | dos columnas: texto a la izquierda, imágenes apiladas a la derecha |
| Resto | bloque centrado en vertical, alineado a la izquierda (cambiado tras probarlo: con el título fijo arriba quedaba descuadrado) |

Un slide sin nada visible queda en blanco. (Orden y casos de varias
imágenes: criterio propio.)

### Aspecto
- Lienzo 960x540, márgenes 80 px laterales y 64 px verticales.
- Geist Sans / Mono, como el tema y el editor, con IBM Plex de
  respaldo. Verificar que weasyprint cargue ambas. h1 44, h2 32, h3 22 atenuado, texto 22,
  código 16 (px). Peso de títulos 600.
- Temas claro y oscuro con los colores Loica. `theme:` con `black`,
  `night`, `league`, `moon`, `dracula`, `blood` o `dark` da oscuro;
  cualquier otro, claro.
- Sin transiciones (`transition:` se ignora).
- Número de slide discreto; `slideNumber: false` lo oculta.
- Texto largo: la letra se reduce hasta caber, como en iA Presenter
  (pasos de 90 a 50 %). El PDF la estima. Si ni así cabe, la miniatura lo
  avisa; al presentar se puede hacer scroll; en el PDF se corta.

### PDF
weasyprint con el mismo HTML y el mismo CSS, página de 960x540. El CSS
evita lo que weasyprint no soporte (por ejemplo `color-mix`). Las notas
no se incluyen.

### Se elimina
Los 13 temas, las transiciones, sub-slides, atributos por slide
(incluidos fondos), autoajuste, estimación de escala del PDF y la
inyección de fuente al presentar.

### Se actualiza
`template.ts` (subtítulo como `###`, ejemplo de guion) y `README.md`.

### Presentaciones existentes
Sin migración: cambian de aspecto al abrirlas (párrafos pasan a notas,
desaparecen fondos y temas propios). El texto del documento no se toca.

El desborde es la única excepción a "se ve igual en los tres".

## Restricciones y verificación
- La miniatura hoy inserta HTML sin sanitizar. Primero un test que lo
  demuestre, después el arreglo.
- El renderizador lleva tests de sintaxis, layouts y sanitización.
- Typecheck y prueba visual requieren un checkout de Loica.

## Queda a criterio del implementador
Nombres de módulos, estructura del CSS, runner de tests.

## Sin revisar
No se leyeron `index.ts`, `index.server.ts`, `present.tsx`,
`EditorBanner.tsx`, `raw-markdown-tokens.ts` ni
`slide-theme-loica-preview.html`. Hay que mirarlos antes del plan.
