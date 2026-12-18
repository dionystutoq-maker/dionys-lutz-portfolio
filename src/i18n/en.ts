import type { Translation } from './types.ts';

/** English — адаптация смысла, от первого лица. */
export const en = {
  nativeName: 'English',
  shortName: 'EN',
  ogLocale: 'en_US',

  meta: {
    // Title — the queries clients type plus the name; description — the same services spelled out, with «from» prices
    title: 'Telegram bots, landing pages & AI assistants — Dionys Lutz',
    // {price:service id} is replaced with the price from src/config/site.ts (src/lib/links.ts, fillPrices)
    description:
      'Custom Telegram bots, turnkey landing pages and websites, AI assistants for business, marketing and IT automation. Bots from {price:tg-bot}, landing pages from {price:landing}, AI assistants from {price:ai-assistant}.',
    ogTitle: 'Websites and bots that turn visitors into leads',
    ogDescription:
      'I help you explain the value of your service, answer customer questions and hand you a ready-made lead.',
    ogImageAlt: 'Dionys Lutz — websites and bots that turn visitors into leads',
    jobTitle: 'Web developer, marketer and IT specialist',
  },

  a11y: {
    skipToContent: 'Skip to content',
    mainNav: 'Main navigation',
    languageNav: 'Language',
    newTab: 'opens in a new tab',
    address: 'Project address',
    startingAt: 'Starting at',
  },

  nav: {
    projects: 'Projects',
    services: 'Services',
    contact: 'Contact',
    home: 'Back to the top of the page',
  },

  hero: {
    eyebrow: 'Websites, Telegram bots and AI assistants',
    title: 'Websites and bots that turn visitors into leads',
    subtitle:
      'I combine marketing, psychology and development. I’ll help you explain the value of your service, answer your customers’ questions and hand you a ready-made lead.',
    primaryCta: 'Discuss your project',
    secondaryCta: 'View projects',
    pillars: ['Marketing', 'Psychology', 'Development'],
    pricesLabel: 'What it costs',
    allPrices: 'All services & pricing',
  },

  projects: {
    title: 'Projects',
    intro: 'Websites, a web app and Telegram bots — open any project and take a look.',
    kinds: {
      site: { label: 'Website', cta: 'Open website' },
      app: { label: 'Web app', cta: 'Open app' },
      bot: { label: 'Telegram bot', cta: 'Open in Telegram' },
    },
    zoom: 'Enlarge',
    screenshotAlt: 'Screenshot of {name}',
    viewerHint: 'Click the screenshot to zoom in',
    viewerHintZoomed: 'Click again to see the whole screenshot',
    close: 'Close',
  },

  services: {
    title: 'Services & pricing',
    from: 'from',
    perHour: '/ hour',
    hourlyTag: 'Hourly rate',
    bundleTag: 'Bundle',
    includesLabel: 'What’s included',
    cta: 'Discuss in Telegram',
    extras:
      'Also available on request: content automation, CRM integration, online payments and additional languages.',
    note:
      'Before we start, we agree on the scope and the final price. A domain, hosting and paid AI services are paid for separately if your project needs them.',
    items: {
      'tg-bot': {
        name: 'Lead-capture Telegram bot',
        short: 'Telegram bot',
        includes: [
          'One language, one script',
          'Up to five questions',
          'Answers delivered to the owner in Telegram',
          'Setup and testing',
        ],
        draft: 'Hi Dionys! I’m interested in a Telegram bot for leads from {price}. My task is …',
      },
      landing: {
        name: 'Turnkey landing page',
        short: 'Landing page',
        includes: [
          'One offer, one language',
          'Up to six sections',
          'Structure and copy based on your brief',
          'Responsive design',
          'One lead form with delivery',
          'Going live',
        ],
        draft: 'Hi Dionys! I’m interested in a landing page from {price}. My task is …',
      },
      'ai-assistant': {
        name: 'AI assistant',
        short: 'AI assistant',
        includes: [
          'One channel of your choice: website or Telegram',
          'One agreed FAQ knowledge base',
          'Handover of questions to a human',
          'Tested on 20 typical questions',
        ],
        draft: 'Hi Dionys! I’m interested in an AI assistant from {price}. My task is …',
      },
      'landing-ai': {
        name: 'Landing page + AI assistant',
        short: 'Landing + AI',
        includes: [
          'Includes the turnkey landing page and AI assistant packages',
          'Assistant embedded in the landing page',
          'The path from first question to lead tested end to end',
        ],
        draft: 'Hi Dionys! I’m interested in a landing page with an AI assistant from {price}. My task is …',
      },
      'marketing-hour': {
        name: 'Marketing specialist',
        short: 'Marketing',
        includes: ['Audit', 'Strategy', 'Sales funnels', 'Content and brand packaging'],
        draft: 'Hi Dionys! I’m interested in marketing services from {price} per hour. My task is …',
      },
      'it-hour': {
        name: 'IT specialist',
        short: 'IT specialist',
        includes: ['AI tool setup', 'Automation', 'Integrations', 'Consulting and tech support'],
        draft: 'Hi Dionys! I’m interested in IT specialist services from {price} per hour. My task is …',
      },
    },
  },

  contacts: {
    title: 'Let’s discuss your project',
    text: 'Tell me about your task in Telegram — I’ll suggest a solution, and we’ll agree on the price before we start.',
    cta: 'Message me on Telegram',
    directLinkLabel: 'Direct link to my contact',
    otherTitle: 'Other ways to reach me',
    socialLabels: {
      instagram: 'Instagram',
      phone: 'Phone',
      youtube: 'YouTube',
      tiktok: 'TikTok',
      'telegram-channel': 'Telegram channel',
    },
  },

  footer: {
    toTop: 'Back to top',
  },

  appearance: {
    title: 'Appearance',
    openLabel: 'Appearance: snowfall and puppy',
    closeLabel: 'Close appearance settings',
    snow: 'Snowfall',
    season: 'Season',
    seasonAuto: 'Auto',
    seasonWinter: 'Winter',
    dog: 'Puppy',
    sound: 'Puppy sounds',
    noteAutoWinter: 'It’s winter where you are, so it’s snowing.',
    noteAutoOff: 'It isn’t winter where you are, so there’s no snow.',
    noteUnknown: 'Your region is unknown, so there’s no snow in Auto.',
    noteManual: 'Snow is shown whatever the season.',
    noteReduced: 'Reduce Motion is on in your system: no falling snow and no puppy.',
  },

  dog: {
    petLabel: 'Puppy. Click — he gets happy and barks',
    throwBall: 'Throw ball',
    hide: 'Hide the puppy',
    show: 'Show the puppy',
    ballHint: 'The ball bounces in front of the puppy — and he catches it',
    soundOn: 'Turn on puppy sounds',
    soundOff: 'Turn off puppy sounds',
  },

  notFound: {
    title: 'Page not found',
    text: 'This page doesn’t exist. Start from the homepage — projects, services and prices are there.',
    home: 'Go to homepage',
  },
} satisfies Translation;
