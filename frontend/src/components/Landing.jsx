// Landing page modelled on https://dukaanstudio.starty.app/
// Sections: nav, hero (GridScan background), "Inside a Selling Kit" demo panel,
// 3 steps, 4 features, credit packs, FAQ, footer. `onStart` opens the app.
//
// Sizing: tuned for a 100% browser zoom on a 1440px laptop (wide container,
// 16px+ body copy, 14px minimum for small print).

import { useState } from 'react';
import { Check, ChevronDown, Download, Palette, Upload } from 'lucide-react';
import BeforeAfterSlider from './BeforeAfterSlider.jsx';
import GridScan from './react-bits/GridScan.jsx';

const STEPS = [
  {
    n: '01',
    Icon: Upload,
    title: 'Snap & upload',
    body: 'Take a normal phone photo. One clear shot is enough; add up to three to show more detail.',
  },
  {
    n: '02',
    Icon: Palette,
    title: 'Pick your brand vibe',
    body: 'Set your look, enter your exact PKR price, and choose where you sell.',
  },
  {
    n: '03',
    Icon: Download,
    title: 'Download & sell',
    body: 'Get studio photos, a promo reel, and sales copy for Daraz, Instagram and WhatsApp.',
  },
];

const FEATURES = [
  { title: 'Daraz, Reels & WhatsApp ready', body: 'Choose a vertical, square or widescreen layout for your Selling Kit.' },
  { title: 'Roman Urdu + COD sales copy', body: 'Write the way your customers shop. Turn Cash on Delivery on or off.' },
  { title: 'Top up when new stock arrives', body: 'Buy kits in packs, not monthly subscriptions. Your credits never expire.' },
  { title: 'Zero prompts needed', body: 'Describe what you sell in your own words. The Studio handles the creative steps.' },
];

const PACKS = [
  {
    name: 'Starter Pack',
    blurb: 'For home-based sellers and new drops.',
    price: '$5',
    pkr: 'approx. PKR 1,400',
    kits: '10 Full Selling Kits',
    popular: false,
  },
  {
    name: 'Dukaan Pro',
    blurb: 'For active Daraz, Instagram and Shopify brands.',
    price: '$15',
    pkr: 'approx. PKR 4,200',
    kits: '40 Full Selling Kits',
    popular: true,
  },
];

const FAQS = [
  {
    q: 'What makes a good product photo?',
    a: 'Good daylight, a plain background and the whole product in frame. One clear phone shot is enough; up to three angles help show detail.',
  },
  {
    q: 'Do my credits expire?',
    a: 'No. Credits never expire, so you can top up when new stock arrives and use them whenever you like.',
  },
  {
    q: 'What types of products can I sell?',
    a: 'Fashion, fragrance, jewellery, home goods, accessories and most other physical products sold on Daraz, Instagram, WhatsApp and Shopify.',
  },
  {
    q: 'What about refunds?',
    a: 'Terms and refunds apply. If a kit fails to generate, the credit is not used. See the Refunds page for details.',
  },
];

const FOOTER_LINKS = ['Privacy Policy', 'Terms of Service', 'Refunds', 'Cookies'];

// Shared page container: wide enough that content fills a laptop screen.
const WRAP = 'mx-auto w-full max-w-[1200px] px-5 sm:px-8';

function Logo({ large = false }) {
  return (
    <span className={`flex items-center gap-2.5 font-display font-semibold text-cta ${large ? 'text-lg' : 'text-base'}`}>
      <span
        aria-hidden="true"
        className="flex h-8 w-8 items-center justify-center rounded-lg bg-cta text-sm font-bold text-white"
      >
        D
      </span>
      DukaanStudio
    </span>
  );
}

function scrollTo(id) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function Nav({ onStart }) {
  const link =
    'rounded text-sm font-medium text-neutral-600 hover:text-cta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta';
  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/85 backdrop-blur-md">
      <div className={`${WRAP} flex h-16 items-center justify-between`}>
        <Logo />
        <nav aria-label="Primary" className="flex items-center gap-5 sm:gap-7">
          <button type="button" onClick={() => scrollTo('how-it-works')} className={`${link} hidden sm:inline`}>
            How It Works
          </button>
          <button type="button" onClick={() => scrollTo('pricing')} className={`${link} hidden sm:inline`}>
            Pricing
          </button>
          <button type="button" onClick={onStart} className={link}>
            Sign in
          </button>
          <button
            type="button"
            onClick={onStart}
            className="rounded-lg bg-cta px-4 py-2 font-display text-sm font-medium text-white hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-2"
          >
            Try Free
          </button>
        </nav>
      </div>
    </header>
  );
}

// Light-mode GridScan in the app's monochrome palette (hairline grid, Jet Black
// scan line). Studio Emerald is deliberately not used here: it is reserved for
// live pulses and badges. The wrapper ignores pointer events so the hero stays
// clickable; GridScan still listens on window for its parallax and click pings.
function HeroBackground() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <GridScan
        lightMode
        linesColor="#D9D9DC"
        scanColor="#111113"
        cells={9}
        lineThickness={1}
        depth={3.5}
        depthFade={0.7}
        parallax={0.8}
        points
        reflection={0.15}
        shading={0.5}
        scanDirection="pingpong"
        scanDuration={3.2}
        scanDelay={1.2}
        trail={0.6}
        glow={0.5}
        clickEffect="ping"
      />
      {/* Fade the grid into the page canvas, and soften the middle for legibility. */}
      <div className="absolute inset-0 bg-gradient-to-b from-canvas/10 via-transparent to-canvas" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_42%,rgba(250,250,250,0.88),rgba(250,250,250,0)_100%)]" />
    </div>
  );
}

function Hero({ onStart }) {
  return (
    <section className="relative isolate">
      <HeroBackground />
      <div className={`${WRAP} pb-20 pt-20 text-center sm:pb-24 sm:pt-28 lg:pt-32`}>
        <h1 className="mx-auto max-w-4xl text-4xl font-extrabold leading-[1.08] tracking-tight text-cta sm:text-5xl lg:text-6xl">
          Turn messy phone photos into studio shoots &amp; promo reels in one click.
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-neutral-600 sm:text-lg">
          Built for Pakistani Instagram, WhatsApp &amp; Daraz sellers. Get studio photos, a promo reel, and COD-ready
          sales copy—zero prompting required.
        </p>
        <button
          type="button"
          onClick={onStart}
          className="mt-9 inline-flex items-center gap-2.5 rounded-xl bg-cta px-8 py-4 font-display text-base font-semibold text-white shadow-lg shadow-black/10 transition hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-2"
        >
          Create Your First Kit Free
          <span aria-hidden="true">→</span>
        </button>
        <p className="mt-4 text-sm text-neutral-500">2 free credits. No card needed.</p>
      </div>
    </section>
  );
}

function KitPreview() {
  return (
    <section className={WRAP} aria-label="Inside a Selling Kit">
      <div className="overflow-hidden rounded-3xl bg-theater p-4 text-white shadow-2xl shadow-black/20 sm:p-5">
        <div className="mb-4 flex items-center justify-between px-1">
          <span className="font-display text-sm font-medium text-white">Inside a Selling Kit</span>
          <span className="text-sm text-white/70">Royal Oud · example</span>
        </div>
        <div className="grid gap-4 md:grid-cols-[1.45fr_1fr]">
          <BeforeAfterSlider
            before="/samples/attar-before.webp"
            after="/samples/attar-after.webp"
            labelBefore="Before"
            labelAfter="After"
            className="aspect-[4/3] w-full md:aspect-auto md:min-h-[440px]"
          />
          <div className="flex flex-col gap-4">
            <div className="relative aspect-video overflow-hidden rounded-xl bg-black md:flex-1">
              <video
                src="/samples/royal-oud-example.mp4"
                poster="/samples/attar-after.webp"
                aria-label="Royal Oud promo reel example"
                className="h-full w-full object-cover"
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
              />
              <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs font-medium backdrop-blur">
                Promo reel
              </span>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
              <p className="text-xs font-medium text-white/60">WhatsApp copy</p>
              <p className="mt-1.5 text-sm leading-relaxed text-white/90">
                Royal Oud Attar — rozana ya gifting ke liye. <span className="mono-price">Rs. 3,499</span>
              </p>
              <span className="badge-cod mt-3 inline-block">Cash on Delivery</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function SectionTitle({ children }) {
  return <h2 className="text-2xl font-bold tracking-tight text-cta sm:text-3xl">{children}</h2>;
}

function Steps() {
  return (
    <section id="how-it-works" className={`${WRAP} scroll-mt-20 pt-28`}>
      <SectionTitle>From phone to storefront</SectionTitle>
      <div className="mt-8 grid gap-5 md:grid-cols-3">
        {STEPS.map(({ n, Icon, title, body }) => (
          <article key={n} className="card-atelier p-6">
            <div className="flex items-center justify-between text-neutral-500">
              <Icon size={22} aria-hidden="true" />
              <span className="mono-timer text-sm">{n}</span>
            </div>
            <h3 className="mt-8 text-lg font-semibold text-cta">{title}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Features() {
  return (
    <section className={`${WRAP} pt-24`}>
      <SectionTitle>Built for Pakistani sellers</SectionTitle>
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map(({ title, body }) => (
          <article key={title} className="card-atelier p-6">
            <span aria-hidden="true" className="block h-5 w-5 rounded border-[1.5px] border-neutral-400" />
            <h3 className="mt-8 text-base font-semibold leading-snug text-cta">{title}</h3>
            <p className="mt-2 text-[15px] leading-relaxed text-neutral-600">{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Pricing({ onStart }) {
  return (
    <section id="pricing" className={`${WRAP} mt-28 scroll-mt-20 border-t border-hairline pt-20`}>
      <div className="mx-auto max-w-3xl">
        <SectionTitle>Credit packs</SectionTitle>
        <p className="mt-2 text-base text-neutral-600">
          One credit makes one Selling Kit. Pay for what you need, when you need it.
        </p>
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          {PACKS.map((p) => (
            <article
              key={p.name}
              className={`relative rounded-2xl bg-surface p-7 ${
                p.popular ? 'border-2 border-cta shadow-md' : 'border border-hairline'
              }`}
            >
              {p.popular && (
                <span className="absolute right-5 top-5 rounded-md bg-cta px-2.5 py-1 text-xs font-medium text-white">
                  Most Popular
                </span>
              )}
              <h3 className="text-lg font-semibold text-cta">{p.name}</h3>
              <p className="mt-1.5 max-w-[16rem] text-sm leading-relaxed text-neutral-600">{p.blurb}</p>
              <p className="mt-6 flex items-baseline gap-2.5">
                <span className="mono-price text-5xl font-semibold tracking-tight text-cta">{p.price}</span>
                <span className="text-sm text-neutral-500">{p.pkr}</span>
              </p>
              <ul className="mt-6 space-y-2.5 text-[15px] text-cta">
                {[p.kits, 'Credits never expire'].map((t) => (
                  <li key={t} className="flex items-center gap-2.5">
                    <Check size={17} className="text-neutral-700" aria-hidden="true" />
                    {t}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={onStart}
                className={`mt-7 w-full rounded-xl px-5 py-3.5 font-display text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta focus-visible:ring-offset-2 ${
                  p.popular ? 'bg-cta text-white hover:bg-black' : 'bg-canvas text-cta ring-1 ring-hairline hover:bg-hairline'
                }`}
              >
                Sign in to buy
              </button>
              <p className="mt-3 text-xs text-neutral-500">Terms and refunds apply.</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const [open, setOpen] = useState(null);
  return (
    <section className={`${WRAP} mt-24 border-t border-hairline pt-20`}>
      <div className="mx-auto max-w-3xl">
        <SectionTitle>Frequently asked questions</SectionTitle>
        <ul className="mt-8 divide-y divide-hairline border-y border-hairline">
          {FAQS.map((f, i) => {
            const isOpen = open === i;
            return (
              <li key={f.q}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`faq-${i}`}
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex w-full items-center justify-between gap-4 py-5 text-left text-base font-medium text-cta focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta"
                >
                  {f.q}
                  <ChevronDown
                    size={18}
                    aria-hidden="true"
                    className={`shrink-0 text-neutral-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                  />
                </button>
                {isOpen && (
                  <p id={`faq-${i}`} className="pb-5 text-[15px] leading-relaxed text-neutral-600">
                    {f.a}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="mt-28 border-t border-hairline">
      <div className={`${WRAP} flex flex-col items-center justify-between gap-4 py-8 sm:flex-row`}>
        <Logo />
        <ul className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-neutral-600">
          {FOOTER_LINKS.map((l) => (
            <li key={l}>
              <a href="#" onClick={(e) => e.preventDefault()} className="hover:text-cta">
                {l}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  );
}

export default function Landing({ onStart }) {
  return (
    <div className="min-h-screen bg-canvas">
      <Nav onStart={onStart} />
      <main>
        <Hero onStart={onStart} />
        <KitPreview />
        <Steps />
        <Features />
        <Pricing onStart={onStart} />
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
