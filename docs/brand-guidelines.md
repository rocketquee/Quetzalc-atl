# Brand Guidelines — Quetzalcóatl

> **Fuente de verdad visual y de identidad** (alineada con `.agents/skills/brand`, `.agents/skills/design-system` y `.agents/skills/ui-styling`).  
> **Última actualización:** Diciembre 2026 (`v0.2.3`)

---

## 1. Identidad y Voz

- **Nombre oficial:** **Quetzalcóatl**
- **Definición:** AI Control Plane colaborativo de escritorio (*human-in-the-loop*).
- **Personalidad:** Precisa, sobria, confiable y transparente. Nunca sobrecargada ni ruidosa.
- **Tono de voz (UI y documentación):**
  - Español técnico, directo y accionable.
  - Mensajes de seguridad explícitos y sin ambigüedad (ej. *"Login ≠ API Keys"*, *"Alerta roja — Aprobación owner/admin obligatoria"*).
  - Conteos y trazas de ejecución claros en formato compacto (`Worked for 14s › 3/4 steps`, `4 files changed +248 -36`).

---

## 2. Paleta Oficial (Arquitectura de 3 Capas)

Implementada en [`apps/desktop/src/styles.css`](../apps/desktop/src/styles.css) siguiendo `primitive → semantic → component`:

| Capa / Rol | Token CSS | Valor | Uso |
| --- | --- | --- | --- |
| **Lienzo principal** | `--surface-canvas` | `#FFFFFF` | Fondo de vistas principales, tarjetas de revisión y contenido de lectura |
| **Superficie suave** | `--surface-subtle` | `#F8FAFC` | Barra lateral, fondos de progreso, encabezados de tabla y footers discretos |
| **Borde fino** | `--border-default` | `#E2E8F0` | Divisores de 1px, contorno de tarjetas, inputs y botones secundarios |
| **Acento primario** | `--accent-primary` | `#2563EB` | Acciones primarias, navegación activa, foco y estado en curso |
| **Acento hover** | `--accent-primary-hover` | `#1D4ED8` | Estado hover de botones primarios |
| **Acento suave** | `--accent-soft` | `#EFF6FF` | Fondo de pestaña activa y mensajes del usuario |
| **Texto principal** | `--text-primary` | `#0F172A` | Títulos, rutas de archivo, encabezados |
| **Texto secundario** | `--text-secondary` | `#475569` | Metadatos, ayudas, timestamps y subtítulos |
| **Semáforo verde** | `--status-pass` | `#16A34A` | Checks aprobados, pasos completados, líneas `+ins` |
| **Semáforo ámbar** | `--status-warn` | `#D97706` | Riesgo medio, pausa, `stale_context`, límite de diff |
| **Semáforo rojo** | `--status-fail` | `#DC2626` | Rutas protegidas, secretos filtrados, líneas `-del` |

---

## 3. Tipografía y Espaciado

- **UI / Lectura:** `Inter`, `ui-sans-serif`, `system-ui`, sans-serif.
- **Código / Diffs / Métricas:** fuente monospace del sistema con `tabular-nums` para tiempos y conteos (`+124 -18`, `3/4 steps`).
- **Radios:** `8px` (`rounded-lg`) para controles y filas internas; `12px` (`rounded-xl`) para tarjetas principales (`TaskProgressCard`, `ChangeSetReviewCard`).
- **Elevación:** diseño plano y limpio basado en contraste de superficie (`#FFFFFF` vs `#F8FAFC`) y bordes finos de 1px (`#E2E8F0`), sin sombras pesadas.

---

## 4. Patrón Visual de Ejecución en Vivo

Obligatorio en **Auditoría & Cambios** y **Chat Multi-IA**:

1. **`ActivityHeader`:** línea compacta `Worked for <tiempo> › <hechos>/<total> steps` con chevron desplegable (`aria-expanded`).
2. **`TaskProgressCard`:** tarjeta de borde fino (`#E2E8F0`) con fondo suave (`#F8FAFC` / `#FFFFFF`), icono circular verde para pasos completados, indicador azul/ámbar para paso activo o en pausa y círculo neutro para pendientes.
3. **`ChangeSetReviewCard`:** encabezado desplegable `<N> files changed +<ins> -<del>` con botón **`Review`** a la derecha; al expandir lista cada archivo con icono por tipo, etiqueta `Protegido` (si aplica) y conteo `+ / -`, más un footer discreto (`<N> task running`).

---

## 5. Accesibilidad

- Contraste mínimo WCAG AA entre `--text-primary` (`#0F172A`) / `--text-secondary` (`#475569`) y las superficies `#FFFFFF` / `#F8FAFC`.
- Estados interactivos claramente visibles (`focus-visible:outline`, `aria-expanded` en acordeones, etiquetas `aria-label` en selectores).
- Nunca depender solo del color en semáforos: acompañar siempre con icono y texto descriptivo.
