/**
 * ЕДИНЫЙ КОНФИГ САЙТА
 * -------------------
 * Здесь меняются всё, что относится к данным, а не к текстам интерфейса:
 * домен, языки, основной контакт, соцсети, демо-проекты и цены.
 *
 * Тексты интерфейса и черновики сообщений лежат в src/i18n/{ru,en,es}.ts.
 */

export interface SocialLink {
  /** Совпадает с иконкой в компоненте контактов: instagram | phone | youtube | tiktok | telegram-channel */
  id: string;
  url: string;
  /** Подпись, которую не нужно переводить (например, номер телефона). */
  label?: string;
}

export interface Project {
  id: string;
  /** Название так, как оно указано владельцем. Не переводится. */
  name: string;
  /** Формат проекта: сайт, приложение или Telegram-бот. */
  kind: 'site' | 'app' | 'bot';
  /** Прямой адрес. Кнопка карточки ведёт ровно сюда. */
  url: string;
  /**
   * Скриншот проекта: имя PNG-файла из public/portfolio/. Отдаётся как есть — без
   * пересжатия и обрезки; по нажатию открывается увеличенным. Нет файла — сборка останавливается.
   */
  screenshot: string;
}

/** Единица цены услуги: за проект целиком или за час работы. */
export type ServiceUnit = 'project' | 'hour';

export interface Service {
  id: string;
  /** Цена «от» в USD. */
  priceFrom: number;
  /** За что называется цена: проект или час работы. */
  unit: ServiceUnit;
  /** Визуально выделить карточку (без дополнительных обещаний в тексте). */
  featured?: boolean;
}

export interface SiteConfig {
  /** Адрес сайта после публикации без завершающего слеша, например 'https://example.com'. */
  url: string;
  name: string;
  /** Языки сайта. Порядок не влияет на переключатель: там всегда EN | ES | RU. */
  locales: readonly string[];
  /** Язык по умолчанию: на него попадают посетители с любым другим языком браузера. */
  defaultLocale: string;
  contact: {
    /** Основной контакт: Telegram @username без @. */
    telegram: string;
  };
  socials: readonly SocialLink[];
  leadsBot: {
    /**
     * НЕОБЯЗАТЕЛЬНОЕ ПОЛЕ. @username подтверждённого бота заявок.
     * Пока пусто — все кнопки заказа ведут к Дионису (contact.telegram).
     * Портфельные боты из списка projects получателем заявок быть не могут:
     * сборка упадёт с ошибкой (см. src/config/validate.ts).
     */
    username: string;
  };
  projects: readonly Project[];
  services: readonly Service[];
  /** Коды подтверждения прав на сайт для Google Search Console и Яндекс Вебмастера (мета-теги в <head>). */
  verification: {
    google: string;
    yandex: string;
  };
}

/**
 * Значение переменной окружения с именем name — без окружающих пробелов; пустое — ''.
 * Проверяются и import.meta.env (сборка Astro и файл .env), и process.env
 * (скрипты из scripts/ читают конфиг через Node). Переменные должны начинаться с PUBLIC_.
 */
function envValue(name: string): string {
  const fromVite = import.meta.env?.[name] as string | undefined;
  const fromProcess = typeof process === 'undefined' ? '' : process.env[name];
  return (fromVite || fromProcess || '').trim();
}

/**
 * Адрес сайта после публикации — без завершающего слеша. Единственное место, откуда домен
 * попадает в canonical, hreflang, Open Graph, sitemap, robots.txt и структурированные данные.
 *
 * На хостинге адрес можно переопределить переменной окружения PUBLIC_SITE_URL — без правки кода.
 * Пустое значение считается не заданным и заменяется адресом ниже.
 */
const SITE_URL = (envValue('PUBLIC_SITE_URL') || 'https://dionys-lutz.vercel.app').replace(/\/+$/, '');

/**
 * Коды подтверждения прав на сайт. Google и Яндекс ищут их в мета-тегах главной страницы,
 * поэтому теги выводятся и в корне сайта, и на каждой языковой версии.
 *
 * Задаются переменными окружения (на хостинге — в настройках проекта) — только значение content, без тега:
 *   PUBLIC_GOOGLE_SITE_VERIFICATION — Google Search Console, способ «HTML-тег»;
 *   PUBLIC_YANDEX_VERIFICATION      — Яндекс Вебмастер, способ «Мета-тег».
 * Пока переменная не задана, тега в разметке нет. Пример файла .env — в .env.example.
 */
const VERIFICATION = {
  google: envValue('PUBLIC_GOOGLE_SITE_VERIFICATION'),
  yandex: envValue('PUBLIC_YANDEX_VERIFICATION'),
};

export const siteConfig = {
  url: SITE_URL,
  name: 'Dionys Lutz',
  locales: ['ru', 'en', 'es'],
  defaultLocale: 'en',
  verification: VERIFICATION,

  contact: {
    telegram: 'dionyslutz',
  },

  socials: [
    { id: 'instagram', url: 'https://www.instagram.com/dionyslutz/' },
    { id: 'phone', url: 'tel:+79636000027', label: '+7 963 600-00-27' },
    // YouTube, TikTok и отдельный Telegram-канал добавляйте сюда только с подтверждёнными адресами.
  ],

  leadsBot: {
    username: '',
  },

  projects: [
    {
      id: 'kultura-barbershop',
      name: 'Kultura Barbershop',
      kind: 'site',
      url: 'https://kultura-barbershop.onrender.com/',
      screenshot: 'kultura-barbershop.png',
    },
    {
      id: 'kult-ai',
      name: 'KULT AI',
      kind: 'app',
      url: 'https://kult-ai.streamlit.app/',
      screenshot: 'kult-ai.png',
    },
    {
      id: 'kultura-bot',
      name: 'Kultura Bot',
      kind: 'bot',
      url: 'https://t.me/kultura1bot',
      screenshot: 'kultura-bot.png',
    },
    {
      id: 'dionystutoq-bot',
      name: '@dionystutoq_bot',
      kind: 'bot',
      url: 'https://t.me/dionystutoq_bot',
      screenshot: 'dionystutoq-bot.png',
    },
  ],

  services: [
    // Готовые пакеты — цена за проект
    { id: 'tg-bot', priceFrom: 90, unit: 'project' },
    { id: 'landing', priceFrom: 190, unit: 'project' },
    { id: 'ai-assistant', priceFrom: 130, unit: 'project' },
    { id: 'landing-ai', priceFrom: 290, unit: 'project', featured: true },
    // Почасовые услуги — цена за час работы
    { id: 'marketing-hour', priceFrom: 17, unit: 'hour' },
    { id: 'it-hour', priceFrom: 30, unit: 'hour' },
  ],
} as const satisfies SiteConfig;

export type Locale = (typeof siteConfig.locales)[number];
export type ProjectId = (typeof siteConfig.projects)[number]['id'];
export type ProjectKind = Project['kind'];
export type ServiceId = (typeof siteConfig.services)[number]['id'];
export type SocialId = (typeof siteConfig.socials)[number]['id'];

/** Визуально выделена ли карточка услуги (у услуг без флага самого свойства нет). */
export function isFeatured(service: { readonly id: string; readonly featured?: boolean }): boolean {
  return service.featured === true;
}

/** Называется ли цена услуги за час работы. */
export function isHourly(service: { readonly unit: ServiceUnit }): boolean {
  return service.unit === 'hour';
}
