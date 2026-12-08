# GOXCUP — Plataforma PWA de Torneos Oficiales Free Fire

Plataforma competitiva Esports **Mobile-First & PWA** construida con **HTML5, CSS3, Vanilla JavaScript (ES6+), Tesseract.js v5, Gemini Vision AI y Firebase v10 Compat** (Cloud Firestore, Firebase Authentication y Firebase Cloud Messaging).

## Características Principales

- **Torneos e Inscripción Inteligente:** Soporte dinámico para modalidades **Solo**, **Dúo** y **Escuadra** (con suplente opcional), validación estricta de UIDs únicos y autocompletado de Capitán.
- **Verificación Automática de Pagos (Motor OCR + Doble Candado):** Escaneo local en navegador (`ocr-comprobantes.js`) con doble pase ROI de monto, limpieza anti-trampas, validación de titular/celular contra `settings/goxcup_config.paymentMethods` y bloqueo instantáneo de comprobantes reutilizados mediante `used_operations/{nroOperacion}` con transacciones atómicas en Firestore.
- **Bóveda Privada de Sala (ID y Contraseña):** Acceso exclusivo en tiempo real para jugadores con inscripción `confirmado` desde **Mis Torneos**, con copiado en 1 clic.
- **Tabla en Vivo y Liga GOXCUP:** Clasificación general y por torneo actualizada al instante (`onSnapshot`), resaltando Top 1/2/3, Booyahs, MVP de Kills y desglose por Mapa/Ronda.
- **Panel de Administración Seguro (`#admin`):**
  - Autenticación oficial mediante **Firebase Authentication** (Email/Password).
  - Separación de secretos: API Key de Visión IA almacenada únicamente en `settings/admin_secrets`.
  - Lector automático de capturas de resultados de partida con **Gemini 2.5 Flash** (o Endpoint propio) + fallback local con **Tesseract.js**.
  - Generador de Flyer Oficial de Resultados en **Canvas PNG (1080x1350)** listo para redes sociales.
  - Notificaciones Push Web FCM conectadas al backend en Render.

## Estructura del Proyecto

- `index.html`: Estructura principal SPA/PWA (Vistas Públicas, Modales, Login Firebase Auth y Centro de Comando Admin).
- `style.css`: Sistema visual Esports GOXCUP con Tema Oscuro (`#060908` + Verde Neón `#22c55e`) y Tema Claro (`#f4f7f5` + `#15803d`).
- `ocr-comprobantes.js`: Motor OCR anti-fraude adaptado a Cloud Firestore v10 Compat.
- `app.js`: Lógica en tiempo real, transacciones atómicas, lector IA de partidas, generador Canvas PNG y Push FCM.
- `manifest.json` & `sw.js`: Configuración PWA instalable (`goxcup-cache-v1`).
- `goxcup_logoo.jpeg`: Emblema oficial de la plataforma.
