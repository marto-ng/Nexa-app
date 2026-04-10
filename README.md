# Nexa 📈

**Nexa** es una plataforma avanzada de visualización del mercado de valores en tiempo real, potenciada por inteligencia artificial para ofrecer análisis y predicciones precisas.

## 🚀 Características principales

- **Datos en tiempo real:** Visualización de precios, cambios y volúmenes de acciones utilizando la API de **Twelve Data**.
- **Análisis con IA:** Integración con **Google Gemini** para generar resúmenes profesionales, análisis de sentimiento y predicciones de precios a corto y largo plazo.
- **Gráficos interactivos:** Visualización de datos históricos con diferentes marcos temporales (1D, 1W, 1M, 1Y, 5Y) mediante **Recharts**.
- **Gestión de Favoritos:** Sistema de autenticación con **Firebase** que permite a los usuarios mantener una lista de seguimiento (watchlist) personalizada.
- **Optimización de API:** Servidor con sistema de caché inteligente para reducir el consumo de créditos y mejorar la velocidad de respuesta.
- **Interfaz Moderna:** Diseño elegante, oscuro y responsivo construido con **Tailwind CSS** y animaciones fluidas con **Motion**.

## 🛠️ Tecnologías utilizadas

### Frontend
- **React 19** (Vite)
- **Tailwind CSS** (Estilizado)
- **Lucide React** (Iconografía)
- **Motion** (Animaciones)
- **Recharts** (Gráficos de datos)
- **Firebase SDK** (Autenticación y Firestore)

### Backend
- **Node.js** con **Express**
- **Twelve Data API** (Datos bursátiles)
- **Google Gemini API** (Análisis de IA)
- **Node-fetch** (Peticiones al servidor)

## 📋 Requisitos previos

Para ejecutar este proyecto localmente, necesitarás configurar las siguientes variables de entorno en un archivo `.env`:

```env
TWELVEDATA_API_KEY=tu_api_key_de_twelve_data
GEMINI_API_KEY=tu_api_key_de_google_gemini
```

## 🔧 Instalación y ejecución

1. **Instalar dependencias:**
   ```bash
   npm install
   ```

2. **Iniciar en modo desarrollo:**
   ```bash
   npm run dev
   ```
   El servidor se ejecutará en `http://localhost:3000`.

3. **Construir para producción:**
   ```bash
   npm run build
   ```

## 📁 Estructura del proyecto

- `server.ts`: Punto de entrada del servidor Express y proxy de APIs.
- `src/App.tsx`: Componente principal de la aplicación React.
- `src/index.css`: Estilos globales y configuración de Tailwind.
- `firebase-applet-config.json`: Configuración de Firebase para el entorno.

---
Desarrollado con ❤️ para inversores y entusiastas del mercado financiero.
