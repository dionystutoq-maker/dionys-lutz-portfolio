/**
 * Декор сайта: меню «Оформление», сезон и запуск снегопада, снежных шапок и щенка.
 *
 * Настройки (снег, сезон, щенок, звук щенка) сохраняются в localStorage и переживают перезагрузку.
 * Сезон «Авто» определяется по календарю и часовому поясу браузера — без геолокации:
 * северное полушарие — декабрь–февраль, южное — июнь–август, в тропиках снега нет.
 *
 * Тексты панель берёт из data-атрибутов компонента Decor.astro (скрипт не знает языка страницы).
 * При «уменьшить движение» в системе падающий снег и щенок не включаются, а шапки лежат неподвижно.
 */
import { SnowCaps } from './caps.ts';
import { Puppy } from './puppy/controller.ts';
import { Snowfall } from './snow.ts';

type Season = 'auto' | 'winter';

interface Settings {
  /** Снегопад и снежные шапки. */
  snow: boolean;
  season: Season;
  /** Щенок. Ключ остался прежним (dog), чтобы сохранённый выбор посетителей не потерялся. */
  dog: boolean;
  /** Звук щенка: лай только по явному нажатию на щенка. У тех, у кого записи нет, — включён. */
  sound: boolean;
}

interface AutoSeason {
  /** Зима ли сейчас у посетителя. */
  winter: boolean;
  /** Удалось ли понять регион: в неизвестном поясе снег в «Авто» не показывается. */
  known: boolean;
}

const KEY = 'dl-decor';
const DEFAULTS: Settings = { snow: true, season: 'auto', dog: true, sound: true };

/* Часовые пояса без выраженной зимы и южное полушарие — префиксы IANA. */
const TROPICAL = [
  'Asia/Singapore', 'Asia/Kuala_', 'Asia/Kuching', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'Asia/Pontianak',
  'Asia/Bangkok', 'Asia/Phnom_', 'Asia/Ho_Chi_Minh', 'Asia/Vientiane', 'Asia/Yangon', 'Asia/Manila', 'Asia/Brunei',
  'Asia/Colombo', 'Asia/Male', 'Asia/Dili', 'Asia/Dhaka', 'Asia/Kathmandu', 'Indian/Maldives', 'Indian/Cocos',
  'Indian/Christmas', 'Indian/Chagos', 'Indian/Mahe', 'Pacific/Guam', 'Pacific/Saipan', 'Pacific/Port_Moresby',
  'Pacific/Honolulu', 'Pacific/Johnston', 'Pacific/Majuro', 'Pacific/Kwajalein', 'Pacific/Tarawa', 'Pacific/Funafuti',
  'Pacific/Wake', 'Pacific/Truk', 'Pacific/Pohnpei', 'Pacific/Kosrae', 'Pacific/Nauru', 'Pacific/Bairiki',
  'Pacific/Enderbury', 'Pacific/Kanton', 'Pacific/Wallis', 'Pacific/Midway', 'Pacific/Palau', 'Pacific/Yap',
  'Pacific/Tahiti', 'Pacific/Gambier', 'Pacific/Marquesas', 'Pacific/Pago_Pago', 'Africa/Nairobi', 'Africa/Kampala',
  'Africa/Dar_', 'Africa/Kinshasa', 'Africa/Lagos', 'Africa/Accra', 'Africa/Abidjan', 'Africa/Douala',
  'Africa/Libreville', 'Africa/Malabo', 'Africa/Bangui', 'Africa/Brazzaville', 'Africa/Luanda', 'Africa/Addis_',
  'Africa/Djibouti', 'Africa/Asmera', 'Africa/Mogadishu', 'Africa/Dakar', 'Africa/Bamako', 'Africa/Conakry',
  'Africa/Freetown', 'Africa/Monrovia', 'Africa/Yamoussoukro', 'Africa/Ouagadougou', 'Africa/Niamey',
  'Africa/Ndjamena', 'Africa/Lome', 'Africa/Porto-Novo', 'Africa/Banjul', 'Africa/Bissau', 'Atlantic/Cape_Verde',
  'America/Cayenne', 'America/Paramaribo', 'America/Caracas', 'America/Bogota', 'America/Guayaquil', 'America/Quito',
  'America/Lima', 'America/Panama', 'America/Costa_', 'America/Guatemala', 'America/Managua', 'America/San_',
  'America/Tegucigalpa', 'America/Belize', 'America/Jamaica', 'America/Havana', 'America/Manaus', 'America/Bahia',
  'America/Belem', 'America/Santarem', 'America/Araguaina', 'America/Noronha', 'America/Fortaleza', 'America/Recife',
  'America/Maceio', 'America/Puerto_Rico', 'America/Port_of_Spain', 'America/St_', 'America/Guadeloupe',
  'America/Martinique', 'America/Cayman', 'America/Grand_Turk', 'America/Barbados', 'America/Kralendijk',
  'America/Lower_Princes', 'America/Marigot', 'America/Montserrat', 'America/Tortola', 'America/Virgin',
  'Asia/Baghdad', 'Asia/Riyadh', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Dubai', 'Asia/Muscat', 'Asia/Aden',
  'Asia/Karachi', 'Asia/Calcutta',
];
const SOUTH = [
  'Australia/', 'Antarctica/', 'Indian/', 'Atlantic/Stanley', 'Pacific/Auckland', 'Pacific/Chatham', 'Pacific/Noumea',
  'Pacific/Norfolk', 'Pacific/Lord_Howe', 'America/Argentina/', 'America/Buenos_Aires', 'America/Santiago',
  'America/Punta_Arenas', 'America/Montevideo', 'America/Asuncion', 'America/Sao_Paulo', 'America/Cuiaba',
  'America/Campo_Grande', 'Pacific/Fiji', 'Pacific/Tongatapu', 'Pacific/Apia', 'Pacific/Easter', 'America/Mendoza',
  'America/Cordoba',
];

function detectSeason(): AutoSeason {
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    zone = '';
  }
  if (!zone || zone === 'UTC') return { winter: false, known: false };
  const month = new Date().getMonth();
  if (TROPICAL.some((prefix) => zone.startsWith(prefix))) return { winter: false, known: true };
  if (SOUTH.some((prefix) => zone.startsWith(prefix))) return { winter: month >= 5 && month <= 7, known: true };
  return { winter: month === 11 || month <= 1, known: true };
}

function load(): Settings {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (saved && typeof saved === 'object') {
      const value = saved as Record<string, unknown>;
      return {
        snow: typeof value.snow === 'boolean' ? value.snow : DEFAULTS.snow,
        season: value.season === 'winter' ? 'winter' : 'auto',
        dog: typeof value.dog === 'boolean' ? value.dog : DEFAULTS.dog,
        sound: typeof value.sound === 'boolean' ? value.sound : DEFAULTS.sound,
      };
    }
  } catch {
    /* приватный режим или повреждённая запись — работают настройки по умолчанию */
  }
  return { ...DEFAULTS };
}

function save(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* приватный режим — настройки живут до перезагрузки */
  }
}

function init(): void {
  const root = document.querySelector<HTMLElement>('[data-decor]');
  if (!root) return;
  const html = document.documentElement;
  // Признак работающего декора: под ним стили оставляют место под панель внизу справа
  html.classList.add('has-decor');
  const data = root.dataset;
  let settings = load();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const snow = new Snowfall(document);
  snow.avoidOver(document.querySelector<HTMLElement>('.hero__frame'));
  const caps = new SnowCaps(snow);
  caps.init();
  const puppy = new Puppy(document);

  const panel = root.querySelector<HTMLElement>('[data-panel]');
  const openButton = root.querySelector<HTMLButtonElement>('[data-panel-open]');
  const closeButton = root.querySelector<HTMLButtonElement>('[data-panel-close]');
  const note = root.querySelector<HTMLElement>('[data-note]');
  const dogButton = root.querySelector<HTMLButtonElement>('[data-dog-toggle]');
  const soundButton = root.querySelector<HTMLButtonElement>('[data-puppy-sound]');
  const switches = Array.from(root.querySelectorAll<HTMLInputElement>('[data-setting]'));
  const seasonButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-season-option]'));

  const closePanel = (): void => {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    openButton?.setAttribute('aria-expanded', 'false');
  };

  openButton?.addEventListener('click', () => {
    if (!panel) return;
    panel.hidden = !panel.hidden;
    openButton.setAttribute('aria-expanded', String(!panel.hidden));
  });
  closeButton?.addEventListener('click', () => {
    closePanel();
    openButton?.focus();
  });
  document.addEventListener('click', (event) => {
    if (event.target instanceof Node && !root.contains(event.target)) closePanel();
  });
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closePanel();
      openButton?.focus();
    }
  });

  const update = (patch: Partial<Settings>): void => {
    settings = { ...settings, ...patch };
    save(settings);
    apply();
  };
  const booleanSetting = (name: string | undefined): boolean | null =>
    name === 'snow' ? settings.snow : name === 'dog' ? settings.dog : name === 'sound' ? settings.sound : null;
  for (const input of switches) {
    input.addEventListener('change', () => {
      const name = input.dataset.setting;
      if (name === 'snow' || name === 'dog' || name === 'sound') update({ [name]: input.checked });
    });
  }
  for (const button of seasonButtons) {
    button.addEventListener('click', () => update({ season: button.dataset.seasonOption === 'winter' ? 'winter' : 'auto' }));
  }
  dogButton?.addEventListener('click', () => update({ dog: !settings.dog }));
  // Иконка динамика у щенка — тот же переключатель, что и в панели
  soundButton?.addEventListener('click', () => update({ sound: !settings.sound }));

  // Параллакс снега за курсором и пересчёт холстов при смене окна
  window.addEventListener('pointermove', (event) => snow.setPointer(event.clientX / window.innerWidth), { passive: true });
  let resizeTimer = 0;
  window.addEventListener(
    'resize',
    () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => snow.resize(), 160);
    },
    { passive: true },
  );
  reducedMotion.addEventListener('change', () => apply());

  function apply(): void {
    const auto = detectSeason();
    const winter = settings.snow && (settings.season === 'winter' || auto.winter);
    const motion = !reducedMotion.matches;
    const dogOn = settings.dog && motion;

    html.dataset.season = winter ? 'winter' : 'none';
    html.classList.toggle('fx-on', winter && motion);
    html.classList.toggle('fx-static', winter && !motion);
    html.classList.toggle('dog-on', dogOn);

    if (winter && motion) snow.start();
    else snow.stop();
    caps.setEnabled(winter, motion);
    // Сцена щенка (вместе с кнопкой мячика) показывается классом dog-on, анимацию ведёт сам щенок
    puppy.setEnabled(dogOn);
    puppy.setSound(settings.sound);

    // Состояние панели
    for (const input of switches) {
      const value = booleanSetting(input.dataset.setting);
      if (value !== null) input.checked = value;
    }
    for (const button of seasonButtons) {
      button.setAttribute('aria-pressed', String((button.dataset.seasonOption === 'winter') === (settings.season === 'winter')));
    }
    if (dogButton) {
      dogButton.setAttribute('aria-pressed', String(dogOn));
      dogButton.setAttribute('aria-label', dogOn ? (data.dogHide ?? '') : (data.dogShow ?? ''));
      const text = dogButton.querySelector<HTMLElement>('[data-dog-toggle-text]');
      if (text) text.textContent = dogOn ? (data.dogHide ?? '') : (data.dogShow ?? '');
    }
    // Иконка динамика: вид и имя зависят от настройки звука (тексты — из data-атрибутов кнопки)
    if (soundButton) {
      const label = settings.sound ? (soundButton.dataset.labelOff ?? '') : (soundButton.dataset.labelOn ?? '');
      soundButton.setAttribute('aria-pressed', String(settings.sound));
      soundButton.setAttribute('aria-label', label);
      soundButton.title = label;
    }
    if (note) {
      note.textContent = reducedMotion.matches
        ? (data.noteReduced ?? '')
        : !settings.snow
          ? ''
          : settings.season === 'winter'
            ? (data.noteManual ?? '')
            : !auto.known
              ? (data.noteUnknown ?? '')
              : auto.winter
                ? (data.noteAutoWinter ?? '')
                : (data.noteAutoOff ?? '');
    }
  }

  apply();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
