# Companion typography

- Barlow Medium: unchanged `apps/control-room/src/assets/fonts/Barlow-Medium.ttf` (SIL OFL).
- SUIT Medium: unchanged static font from https://github.com/sun-typeface/SUIT/releases/download/v2.0.5/SUIT-ttf.zip (SIL OFL). Use the official static font for .NET Framework rather than modifying a variable font under its reserved name.
- Pretendard Medium is the default Korean typeface for the navigation shell and game overlays, matching the web console. SUIT Medium remains available for the design comparison. Latin-only labels and numeric metrics use Barlow. All three faces have weight 500 and ship with their licenses.

Rendering uses Windows GDI TextRenderer with ClearType. The bundled fonts are registered in process-private memory for both GDI and GDI+; no system installation is performed. The Windows capture check selects each font into a native HDC and asserts GetTextFace is Barlow and the selected Korean Medium face and GetTextMetrics weight is 500. Evidence: `docs/cinematics/companion-15-design-20261117/review/font-selection.json`.
