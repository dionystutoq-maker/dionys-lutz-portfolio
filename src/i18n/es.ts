import type { Translation } from './types.ts';

/** Español — adaptación del sentido, en primera persona. */
export const es = {
  nativeName: 'Español',
  shortName: 'ES',
  ogLocale: 'es_ES',

  meta: {
    // Title — las búsquedas de los clientes y el nombre; description — los mismos servicios desarrollados, con precios «desde»
    title: 'Bots de Telegram, landing pages y asistentes de IA — Dionys Lutz',
    // {price:id de servicio} se sustituye por el precio de src/config/site.ts (src/lib/links.ts, fillPrices)
    description:
      'Desarrollo de bots de Telegram, landing pages y sitios web llave en mano, asistentes de IA para negocios, marketing y automatización. Bot desde {price:tg-bot}, landing desde {price:landing}, asistente de IA desde {price:ai-assistant}.',
    ogTitle: 'Sitios web y bots que convierten visitas en solicitudes',
    ogDescription:
      'Te ayudo a explicar el valor de tu servicio, responder las preguntas de tus clientes y entregarte una solicitud lista para atender.',
    ogImageAlt: 'Dionys Lutz — sitios web y bots que convierten visitas en solicitudes',
    jobTitle: 'Desarrollador web, especialista en marketing y especialista IT',
  },

  a11y: {
    skipToContent: 'Saltar al contenido',
    mainNav: 'Navegación principal',
    languageNav: 'Idioma',
    newTab: 'se abre en una pestaña nueva',
    address: 'Dirección del proyecto',
    startingAt: 'Precio desde',
  },

  nav: {
    projects: 'Proyectos',
    services: 'Servicios',
    contact: 'Contacto',
    home: 'Volver al inicio de la página',
  },

  hero: {
    eyebrow: 'Sitios web, bots de Telegram y asistentes de IA',
    title: 'Sitios web y bots que convierten visitas en solicitudes',
    subtitle:
      'Uno marketing, psicología y desarrollo. Te ayudo a explicar el valor de tu servicio, responder las preguntas de tus clientes y entregarte una solicitud lista para atender.',
    primaryCta: 'Hablemos de tu proyecto',
    secondaryCta: 'Ver proyectos',
    pillars: ['Marketing', 'Psicología', 'Desarrollo'],
    pricesLabel: 'Cuánto cuesta',
    allPrices: 'Todos los servicios y precios',
  },

  projects: {
    title: 'Proyectos',
    intro: 'Sitios web, una aplicación web y bots de Telegram: abre cualquier proyecto para verlo.',
    kinds: {
      site: { label: 'Sitio web', cta: 'Abrir sitio web' },
      app: { label: 'Aplicación web', cta: 'Abrir aplicación' },
      bot: { label: 'Bot de Telegram', cta: 'Abrir en Telegram' },
    },
    zoom: 'Ampliar',
    screenshotAlt: 'Captura de pantalla de {name}',
    viewerHint: 'Pulsa la captura para ampliarla',
    viewerHintZoomed: 'Pulsa otra vez para ver la captura completa',
    close: 'Cerrar',
  },

  services: {
    title: 'Servicios y precios',
    from: 'desde',
    perHour: '/ hora',
    hourlyTag: 'Tarifa por hora',
    bundleTag: 'Paquete',
    includesLabel: 'Qué incluye',
    cta: 'Hablemos por Telegram',
    extras:
      'Además, bajo petición: automatización de contenido, conexión de CRM, pagos en línea e idiomas adicionales.',
    note:
      'Antes de empezar acordamos el alcance y el precio final. El dominio, el hosting y el uso de servicios de IA de pago se abonan aparte si el proyecto los necesita.',
    items: {
      'tg-bot': {
        name: 'Bot de Telegram para solicitudes',
        short: 'Bot de Telegram',
        includes: [
          'Un idioma y un guion',
          'Hasta cinco preguntas',
          'Las respuestas llegan al dueño por Telegram',
          'Configuración y pruebas',
        ],
        draft: '¡Hola, Dionys! Me interesa un bot de Telegram para solicitudes desde {price}. Mi tarea es …',
      },
      landing: {
        name: 'Landing page llave en mano',
        short: 'Landing page',
        includes: [
          'Un servicio, un idioma',
          'Hasta seis bloques',
          'Estructura y textos según el brief',
          'Diseño adaptable (responsive)',
          'Un formulario con entrega de solicitudes',
          'Publicación',
        ],
        draft: '¡Hola, Dionys! Me interesa una landing page desde {price}. Mi tarea es …',
      },
      'ai-assistant': {
        name: 'Asistente de IA',
        short: 'Asistente de IA',
        includes: [
          'Un canal a elegir: sitio web o Telegram',
          'Una base de FAQ acordada',
          'Transferencia de la pregunta a una persona',
          'Prueba con 20 preguntas típicas',
        ],
        draft: '¡Hola, Dionys! Me interesa un asistente de IA desde {price}. Mi tarea es …',
      },
      'landing-ai': {
        name: 'Landing page + asistente de IA',
        short: 'Landing + IA',
        includes: [
          'Incluye los paquetes de landing page y asistente de IA',
          'Asistente integrado en la landing page',
          'El recorrido desde la primera pregunta hasta la solicitud, probado de principio a fin',
        ],
        draft: '¡Hola, Dionys! Me interesa una landing page con asistente de IA desde {price}. Mi tarea es …',
      },
      'marketing-hour': {
        name: 'Especialista en marketing',
        short: 'Marketing',
        includes: ['Auditoría', 'Estrategia', 'Embudos de ventas', 'Contenido y packaging de marca'],
        draft: '¡Hola, Dionys! Me interesan servicios de marketing desde {price} por hora. Mi tarea es …',
      },
      'it-hour': {
        name: 'Especialista IT',
        short: 'Especialista IT',
        includes: [
          'Configuración de herramientas de IA',
          'Automatización',
          'Integraciones',
          'Consultoría y soporte técnico',
        ],
        draft: '¡Hola, Dionys! Me interesan servicios de especialista IT desde {price} por hora. Mi tarea es …',
      },
    },
  },

  contacts: {
    title: '¿Hablamos de tu proyecto?',
    text: 'Cuéntame tu tarea por Telegram: te propongo una solución y acordamos el precio antes de empezar.',
    cta: 'Escríbeme por Telegram',
    directLinkLabel: 'Enlace directo a mi contacto',
    otherTitle: 'Otras formas de contacto',
    socialLabels: {
      instagram: 'Instagram',
      phone: 'Teléfono',
      youtube: 'YouTube',
      tiktok: 'TikTok',
      'telegram-channel': 'Canal de Telegram',
    },
  },

  footer: {
    toTop: 'Volver arriba',
  },

  appearance: {
    title: 'Apariencia',
    openLabel: 'Apariencia: nieve y cachorro',
    closeLabel: 'Cerrar apariencia',
    snow: 'Nieve',
    season: 'Temporada',
    seasonAuto: 'Auto',
    seasonWinter: 'Invierno',
    dog: 'Cachorro',
    sound: 'Sonido del cachorro',
    noteAutoWinter: 'En tu región es invierno: está nevando.',
    noteAutoOff: 'En tu región no es invierno, así que no hay nieve.',
    noteUnknown: 'No se pudo determinar tu región: en «Auto» no hay nieve.',
    noteManual: 'La nieve se muestra en cualquier temporada.',
    noteReduced: 'Tu sistema tiene activado «reducir movimiento»: no cae nieve y el cachorro no aparece.',
  },

  dog: {
    petLabel: 'Cachorro. Pulsa — se alegra y ladra',
    throwBall: 'Lanzar pelota',
    hide: 'Ocultar al cachorro',
    show: 'Mostrar al cachorro',
    ballHint: 'La pelota bota frente al cachorro y él la atrapa',
    soundOn: 'Activar el sonido del cachorro',
    soundOff: 'Desactivar el sonido del cachorro',
  },

  notFound: {
    title: 'Página no encontrada',
    text: 'Esta página no existe. Empieza por la portada: allí están los proyectos, los servicios y los precios.',
    home: 'Ir a la portada',
  },
} satisfies Translation;
