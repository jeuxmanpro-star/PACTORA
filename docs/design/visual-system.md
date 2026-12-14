# PACTORA visual system

## Direction

PACTORA uses a mineral editorial interface: precise typography, restrained color, readable operational surfaces and contextual glass. The interface should feel like a serious administrative workspace, not a generic neon AI dashboard.

## Core tokens

| Token | Value | Role |
|---|---|---|
| Ink | `#20211F` | Primary text and dark editorial contrast |
| Paper | `#F6F4EF` | Light application canvas |
| Surface | `#FFFEFA` | Cards, tables and forms |
| Stone | `#E7E3DA` | Borders and separators |
| Sage | `#758579` | Primary interactive accent |
| Clay | `#A66E58` | Secondary accent and warm status emphasis |
| Aubergine | `#5539C8` | Small, deliberate accent only (for example, a chart endpoint) |
| Night | `#1B1D1B` | Dark application canvas |
| Dark surface | `#242724` | Dark cards and panels |
| Dark sage | `#A4B2A5` | Interactive accent in dark mode |

## Application rules

- Light and dark themes must both remain complete and readable.
- Keep tables, financial values, forms and dense operational data opaque; glass is for contextual overlays, popovers, menus and floating controls.
- Use sage for primary focus, active navigation, buttons and progress indicators. Use clay for secondary accents.
- Never use broad violet, electric blue or bright cyan surfaces, gradients or glow effects.
- Aubergine may appear as a small accent, not as the dominant page color.
- Keep empty states truthful; never populate the UI with fabricated subscription, financial or usage data.
- Respect reduced-motion preferences and preserve keyboard focus visibility.
- Charts must distinguish series with restrained colors and remain understandable without color alone.

## Regression guard

`src/lib/brand-system.test.ts` checks the core workspace tokens and rejects the previous violet/blue palette in the global stylesheet and organization settings form.
