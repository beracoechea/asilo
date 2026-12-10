# AsiloCare — Plataforma PWA Multi-Tenant para Casas de Asilo

Aplicación web progresiva (**PWA mobile-first**) construida con **React 18 + TypeScript + Vite (`vite-plugin-pwa`) + Tailwind CSS** y **Firebase (Authentication, Cloud Firestore con caché offline y Cloud Functions v2 + FCM)** para gestionar múltiples residencias geriátricas con aislamiento estricto por sede (`tenantId`) y por rol (`admin`, `staff`, `family`).

Repositorio: [https://github.com/beracoechea/asilo](https://github.com/beracoechea/asilo)  
Proyecto Firebase: `asilo-c6b26`

---

## 1. Arquitectura de Carpetas

```text
asilo/
├── .github/workflows/
│   └── deploy-main.yml          # CI/CD automático hacia Firebase Hosting en cada push a main
├── functions/                   # Cloud Functions v2 (TypeScript) para Push Notifications FCM
│   ├── src/index.ts             # Trigger onDocumentCreated -> validación tenant/rol -> multicast FCM
│   ├── package.json
│   └── tsconfig.json
├── public/
│   ├── icons/                   # Iconos PWA (192x192, 512x512, maskable)
│   ├── apple-touch-icon.png     # Icono iOS "Agregar a pantalla de inicio"
│   ├── favicon.svg
│   └── firebase-messaging-sw.js # Service Worker para notificaciones Push FCM en segundo plano
├── src/
│   ├── components/
│   │   ├── AppShell.tsx         # Navegación adaptativa por rol, selector de sede y estado offline
│   │   └── PwaBanner.tsx        # Banner discreto de instalación Android/iOS y nueva versión
│   ├── context/
│   │   └── AppContext.tsx       # Sesión Auth, tenant activo, adulto mayor activo y push foreground
│   ├── lib/
│   │   └── firebase.ts          # Inicialización Firebase + Firestore persistentLocalCache
│   ├── pages/
│   │   ├── LoginPage.tsx             # Bloque 1: Login + selector de sede + alta inicial
│   │   ├── ResidentSelectorPage.tsx  # Bloque 1: Selector de adulto mayor para familiares
│   │   ├── FamilyDashboardPage.tsx   # Bloque 1: Seguimiento familiar en tiempo real
│   │   ├── ResidentsDirectoryPage.tsx# Bloque 2: Directorio clínico de residentes
│   │   ├── ResidentClinicalPage.tsx  # Bloque 2: Expediente, signos, kardex, notas y urgencias
│   │   ├── ShiftHandoffPage.tsx      # Bloque 2: Entrega y recepción de turno
│   │   ├── StatsComparisonPage.tsx   # Bloque 2: Estadísticas (Día, 3D, Semana, Mes, 6M)
│   │   ├── NotificationsPage.tsx     # Bloque 3: Centro de avisos internos/familiares + FCM
│   │   ├── MedicationInventoryPage.tsx # Bloque 3: Control de botiquín y resurtido
│   │   ├── SchedulePage.tsx          # Bloque 3: Agenda médica, terapias y visitas
│   │   ├── PaymentsPage.tsx          # Bloque 3: Registro de pagos y comprobantes digitales
│   │   └── AdminDashboardPage.tsx    # Bloque 3: Panel de dirección, usuarios y multi-sede
│   ├── services/
│   │   ├── firestore.ts         # Capa de acceso multi-tenant en tiempo real y aprovisionamiento
│   │   └── notifications.ts     # Permisos Web Push, registro de token FCM y foreground listener
│   ├── types/
│   │   └── index.ts             # Modelos de dominio TypeScript
│   └── utils/
│       └── format.ts            # Formateadores clínicos, monedas y etiquetas accesibles
├── firestore.rules              # Reglas de seguridad multi-tenant y aislamiento familiar
├── firestore.indexes.json       # Índices compuestos de Cloud Firestore
├── firebase.json                # Configuración SPA/PWA Hosting, Firestore y Functions
└── vite.config.ts               # Configuración Vite + vite-plugin-pwa (manifest en español)
```

---

## 2. Esquema de Datos en Cloud Firestore y Seguridad (`firestore.rules`)

- **`tenants/{tenantId}`**: Datos de la casa de asilo, capacidad, estado de suscripción y rangos clínicos de referencia.
- **`users/{uid}`**: `{ email, fullName, role: 'admin' | 'staff' | 'family', tenantIds: string[], linkedResidentIds: string[], active: boolean }`.
  - **`users/{uid}/fcmTokens/{tokenId}`**: Tokens FCM privados; solo el propio `uid` puede leer/escribir sus tokens.
- **`tenants/{tenantId}/residents/{residentId}`**: Ficha clínica, alergias, contactos de emergencia y `familyUserIds: string[]`.
- **Colecciones operativas por sede (`tenants/{tenantId}/...`)**:
  - `vitals/{vitalId}` — Signos vitales con detección automática de valores fuera de rango.
  - `medications/{medicationId}` — Tratamiento activo, stock disponible y umbral de resurtido.
  - `medicationLogs/{logId}` — Kardex de dosis administradas / omitidas.
  - `dailyNotes/{noteId}` — Notas clínicas por turno (`visibleToFamily`).
  - `shiftHandoffs/{handoffId}` — Actas internas de entrega de turno (exclusivo `staff` y `admin`).
  - `appointments/{appointmentId}` — Consultas, terapias y visitas familiares.
  - `notifications/{notificationId}` — Avisos en tiempo real que disparan la Cloud Function `dispatchTenantPushNotification`.
  - `payments/{paymentId}` — Cargos, pagos y folios de comprobante (escritura exclusiva `admin`; lectura propia para familiar vinculado).

---

## 3. Desarrollo Local

1. Instalar dependencias del frontend y Cloud Functions:
   ```bash
   npm install
   cd functions && npm install && cd ..
   ```
2. Copiar `.env.example` a `.env` y completar `VITE_FIREBASE_VAPID_KEY` (desde *Firebase Console > Project Settings > Cloud Messaging > Web Push certificates*).
3. Iniciar servidor de desarrollo:
   ```bash
   npm run dev
   ```
4. Desplegar reglas de Firestore y Cloud Functions v2 (requiere plan Blaze para `functions`):
   ```bash
   npx firebase-tools deploy --only firestore:rules,firestore:indexes,functions
   ```

---

## 4. Secretos Requeridos en GitHub Actions (`.github/workflows/deploy-main.yml`)

En tu repositorio de GitHub (`Settings > Secrets and variables > Actions > New repository secret`), configura los siguientes secretos para habilitar el despliegue continuo en cada `push` a `main`:

| Nombre del Secreto en GitHub | Descripción |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | API Key web del proyecto Firebase (`asilo-c6b26`) |
| `VITE_FIREBASE_AUTH_DOMAIN` | `asilo-c6b26.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `asilo-c6b26` |
| `VITE_FIREBASE_STORAGE_BUCKET` | `asilo-c6b26.firebasestorage.app` |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Sender ID numérico (`616017073274`) |
| `VITE_FIREBASE_APP_ID` | App ID web (`1:616017073274:web:b05cbff29d98e8ad4497c3`) |
| `VITE_FIREBASE_MEASUREMENT_ID` | ID de Google Analytics (`G-G99286YHWD`) |
| `VITE_FIREBASE_VAPID_KEY` | Clave pública VAPID de Web Push generada en Cloud Messaging |
| `FIREBASE_SERVICE_ACCOUNT_ASILO_C6B26` | JSON completo de la cuenta de servicio de Firebase Hosting (se puede generar con `npx firebase-tools init hosting:github`) |
