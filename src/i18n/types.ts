/**
 * Структура словаря одного языка. Словари ru/en/es обязаны повторять её полностью:
 * отсутствие любого поля или лишний id услуги/проекта ломает проверку типов.
 */
import type { ProjectKind, ServiceId } from '../config/site.ts';

export interface ServiceTranslation {
  /** Название в карточке услуги. */
  name: string;
  /** Короткое название для строки цен в первом экране. */
  short: string;
  /** Краткий состав услуги. */
  includes: readonly string[];
  /**
   * Черновик сообщения Дионису. {price} заменяется на цену «от» из конфига
   * («от $390» / «from $390» / «desde $390»), поэтому менять цену в тексте не нужно.
   */
  draft: string;
}

export interface ProjectKindTranslation {
  /** Формат проекта. */
  label: string;
  /** Действие на кнопке. */
  cta: string;
}

export interface Translation {
  /** Название языка на нём самом — для скринридеров. */
  nativeName: string;
  /** Подпись в переключателе: EN | ES | RU. */
  shortName: string;
  /** Локаль для Open Graph. */
  ogLocale: string;

  meta: {
    title: string;
    description: string;
    ogTitle: string;
    ogDescription: string;
    /** Подпись к картинке-превью ссылки. */
    ogImageAlt: string;
    /** Род занятий для структурированных данных Schema.org (Person.jobTitle). */
    jobTitle: string;
  };

  a11y: {
    skipToContent: string;
    mainNav: string;
    languageNav: string;
    /** Подсказка к ссылкам, которые открываются в новой вкладке. */
    newTab: string;
    /** Подпись к адресу проекта. */
    address: string;
    /** Подпись к цене. */
    startingAt: string;
  };

  nav: {
    projects: string;
    services: string;
    contact: string;
    home: string;
  };

  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    primaryCta: string;
    secondaryCta: string;
    /** Три опоры из подзаголовка — строкой под подзаголовком. */
    pillars: readonly string[];
    /** Обращение к строке цен. */
    pricesLabel: string;
    allPrices: string;
  };

  projects: {
    title: string;
    intro: string;
    kinds: Record<ProjectKind, ProjectKindTranslation>;
    /** Подсказка на превью скриншота: по нажатию открывается увеличенный просмотр. */
    zoom: string;
    /** Описание скриншота. {name} заменяется на название проекта из конфига. */
    screenshotAlt: string;
    /** Подсказка в окне просмотра. */
    viewerHint: string;
    /** Та же подсказка, когда скриншот показан в масштабе 1:1. */
    viewerHintZoomed: string;
    /** Кнопка закрытия окна просмотра. */
    close: string;
  };

  services: {
    title: string;
    /** Приставка к цене: «от», «from», «desde». */
    from: string;
    /** Единица после суммы почасовой цены: «/ час», «/ hour», «/ hora». */
    perHour: string;
    /** Метка на карточке услуги с почасовой оплатой. */
    hourlyTag: string;
    /** Метка на выделенной карточке пакета из нескольких услуг. */
    bundleTag: string;
    includesLabel: string;
    cta: string;
    extras: string;
    note: string;
    items: Record<ServiceId, ServiceTranslation>;
  };

  contacts: {
    title: string;
    text: string;
    cta: string;
    /** Подпись к обычной прямой ссылке на контакт. */
    directLinkLabel: string;
    otherTitle: string;
    /** Подписи каналов из конфига, которые нужно переводить. */
    socialLabels: Record<string, string>;
  };

  footer: {
    toTop: string;
  };

  /**
   * Меню «Оформление»: снегопад и щенок. Клиентский скрипт не знает языка страницы,
   * поэтому читает эти тексты из data-атрибутов компонента Decor.
   */
  appearance: {
    /** Заголовок панели. */
    title: string;
    /** Имя кнопки, которая открывает панель. */
    openLabel: string;
    /** Имя кнопки, которая закрывает панель. */
    closeLabel: string;
    /** Переключатель снегопада и снежных шапок. */
    snow: string;
    season: string;
    seasonAuto: string;
    seasonWinter: string;
    /** Переключатель персонажа. */
    dog: string;
    /** Переключатель звука щенка. */
    sound: string;
    /** Пояснения под переключателями: какой сезон определён и что из этого следует. */
    noteAutoWinter: string;
    noteAutoOff: string;
    noteUnknown: string;
    noteManual: string;
    /** В системе включено «уменьшить движение». */
    noteReduced: string;
  };

  /** Щенок и его мячик. Тексты читаются из компонента Puppy3DWidget. */
  dog: {
    /** Кнопка-персонаж: по нажатию щенок радуется и тявкает. */
    petLabel: string;
    /** Кнопка с мячиком рядом со щенком. */
    throwBall: string;
    hide: string;
    show: string;
    /** Подсказка к кнопке мячика: что произойдёт после броска. */
    ballHint: string;
    /** Кнопка динамика: имя, когда звук включён (действие — выключить) и когда выключен. */
    soundOn: string;
    soundOff: string;
  };

  notFound: {
    title: string;
    text: string;
    home: string;
  };
}
