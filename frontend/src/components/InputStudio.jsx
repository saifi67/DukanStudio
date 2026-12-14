// InputStudio.jsx — merchant intake form (Requirements 4.1, 4.2, 15.2, 15.3).
//
// Props contract (fixed; other components depend on it):
//   InputStudio({ busy, onJobCreated })
//   - busy: boolean — disables every control while a kit is generating.
//   - onJobCreated(jobId, { beforePhotos, aspectRatio }) — called after a 202
//     from POST /api/kits/generate. `beforePhotos` are object URLs of the
//     selected photos, used for Before/After views elsewhere.
//
// Object URL ownership: this component creates an object URL per selected
// photo and revokes it when the photo is removed or on unmount. URLs passed to
// onJobCreated are handed off to the parent and are NEVER revoked here (they
// are tracked in `handedOffRef`); the parent owns their lifetime from then on.
//
// The form renders as <form id="kit-form"> so the App's mobile sticky CTA can
// submit it with <button type="submit" form="kit-form">. The in-form submit
// button is shown only at >=1024px.

import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Loader2, Upload, X } from 'lucide-react';

const MAX_PHOTOS = 4;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const LOGO_TYPES = ['image/png', 'image/svg+xml'];
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const VIBES = [
  { value: 'luxury', label: 'Luxury', hint: 'Rich, warm, premium' },
  { value: 'minimal', label: 'Minimal', hint: 'Clean, airy, calm' },
  { value: 'festive', label: 'Festive', hint: 'Eid, shaadi, bright' },
  { value: 'streetwear', label: 'Streetwear', hint: 'Bold, urban, loud' },
];
const RATIOS = [
  { value: '9:16', label: '9:16', hint: 'Reels / Stories' },
  { value: '1:1', label: '1:1', hint: 'Feed' },
  { value: '16:9', label: '16:9', hint: 'YouTube' },
];
const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'ur', label: 'Urdu' },
];

const DEFAULTS = {
  brandName: '',
  primaryColor: '#111113',
  accentColor: '#C8A15A',
  vibe: 'minimal',
  description: '',
  pricePkr: '',
  freeCod: true,
  aspectRatio: '9:16',
  language: 'en',
};

let photoSeq = 0;

/** Expands #abc to #aabbcc so <input type="color"> accepts it. */
function toPickerHex(hex) {
  if (!HEX_RE.test(hex)) return '#000000';
  if (hex.length === 4) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`.toLowerCase();
  }
  return hex.toLowerCase();
}

function formatPkr(digits) {
  const n = Number(digits);
  return Number.isSafeInteger(n) && digits !== '' ? n.toLocaleString('en-US') : '';
}

/** Mirrors the server's parseFields + photo-count rules in routes/kits.js. */
function validate(fields, photos) {
  const errors = {};
  if (photos.length < 1 || photos.length > MAX_PHOTOS) {
    errors.photos = 'Add between 1 and 4 product photos.';
  }
  if (!fields.brandName.trim()) errors.brandName = 'Brand name is required.';
  if (!HEX_RE.test(fields.primaryColor.trim())) errors.primaryColor = 'Use a hex colour like #111113.';
  if (!HEX_RE.test(fields.accentColor.trim())) errors.accentColor = 'Use a hex colour like #C8A15A.';
  const price = Number(fields.pricePkr);
  if (!/^\d+$/.test(fields.pricePkr) || !Number.isSafeInteger(price) || price <= 0) {
    errors.pricePkr = 'Price must be a whole number of rupees above 0.';
  }
  if (!VIBES.some((v) => v.value === fields.vibe)) errors.vibe = 'Pick a vibe.';
  if (!RATIOS.some((r) => r.value === fields.aspectRatio)) errors.aspectRatio = 'Pick an aspect ratio.';
  if (!LANGUAGES.some((l) => l.value === fields.language)) errors.language = 'Pick a language.';
  return errors;
}

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1.5 text-xs text-red-600">
      {message}
    </p>
  );
}

function SectionLabel({ htmlFor, children, optional }) {
  const cls = 'block font-display text-sm text-cta';
  const body = (
    <>
      {children}
      {optional && <span className="ml-1.5 font-body text-xs text-neutral-400">Optional</span>}
    </>
  );
  return htmlFor ? (
    <label htmlFor={htmlFor} className={cls}>
      {body}
    </label>
  ) : (
    <span className={cls}>{body}</span>
  );
}

const inputCls =
  'mt-2 w-full rounded-xl border border-hairline bg-surface px-3.5 py-2.5 text-sm text-cta ' +
  'placeholder:text-neutral-400 focus:border-cta focus:outline-none focus:ring-1 focus:ring-cta ' +
  'disabled:cursor-not-allowed disabled:opacity-60';

function ColorField({ id, label, value, onChange, error, disabled }) {
  return (
    <div>
      <SectionLabel htmlFor={`${id}-hex`}>{label}</SectionLabel>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={toPickerHex(value.trim())}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          disabled={disabled}
          className="h-10 w-12 shrink-0 cursor-pointer rounded-xl border border-hairline bg-surface p-1 disabled:cursor-not-allowed"
        />
        <input
          id={`${id}-hex`}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${inputCls} mt-0 font-mono uppercase`}
        />
      </div>
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function Segmented({ name, legend, options, value, onChange, disabled, error }) {
  return (
    <fieldset disabled={disabled}>
      <legend className="font-display text-sm text-cta">{legend}</legend>
      <div className="mt-2 grid auto-cols-fr grid-flow-col gap-2">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <label
              key={o.value}
              className={`cursor-pointer rounded-xl border px-3 py-2.5 text-center transition-colors focus-within:ring-2 focus-within:ring-cta focus-within:ring-offset-1 ${
                selected ? 'border-cta bg-cta text-white' : 'border-hairline bg-surface text-cta hover:border-neutral-400'
              } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                type="radio"
                name={name}
                value={o.value}
                checked={selected}
                onChange={() => onChange(o.value)}
                className="sr-only"
              />
              <span className="block font-display text-sm">{o.label}</span>
              {o.hint && (
                <span className={`block text-[11px] ${selected ? 'text-neutral-300' : 'text-neutral-500'}`}>
                  {o.hint}
                </span>
              )}
            </label>
          );
        })}
      </div>
      <FieldError id={`${name}-error`} message={error} />
    </fieldset>
  );
}

export default function InputStudio({ busy = false, onJobCreated }) {
  const [photos, setPhotos] = useState([]); // [{ id, file, url }]
  const [logo, setLogo] = useState(null); // { file, url } | null
  const [fields, setFields] = useState(DEFAULTS);
  const [errors, setErrors] = useState({});
  const [attempted, setAttempted] = useState(false);
  const [fileNotice, setFileNotice] = useState('');
  const [serverError, setServerError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);

  // URLs handed to the parent via onJobCreated; never revoked by this component.
  const handedOffRef = useRef(new Set());
  const latestRef = useRef({ photos, logo });
  latestRef.current = { photos, logo };

  const revoke = (url) => {
    if (url && !handedOffRef.current.has(url)) URL.revokeObjectURL(url);
  };

  useEffect(
    () => () => {
      const { photos: p, logo: l } = latestRef.current;
      p.forEach((ph) => revoke(ph.url));
      if (l) revoke(l.url);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const disabled = busy || submitting;

  // Re-validate live once the user has tried to submit.
  useEffect(() => {
    if (attempted) setErrors(validate(fields, photos));
  }, [attempted, fields, photos]);

  const setField = (key, value) => setFields((f) => ({ ...f, [key]: value }));

  function addPhotos(fileList) {
    const incoming = Array.from(fileList ?? []);
    if (!incoming.length) return;
    const notices = [];
    const accepted = incoming.filter((f) => PHOTO_TYPES.includes(f.type));
    if (accepted.length < incoming.length) notices.push('Only JPG, PNG or WEBP photos are allowed.');
    const room = MAX_PHOTOS - photos.length;
    const kept = accepted.slice(0, Math.max(room, 0));
    if (accepted.length > kept.length) notices.push(`You can add up to ${MAX_PHOTOS} photos.`);
    setFileNotice(notices.join(' '));
    if (!kept.length) return;
    const next = kept.map((file) => ({ id: `p${(photoSeq += 1)}`, file, url: URL.createObjectURL(file) }));
    setPhotos((prev) => [...prev, ...next]);
    setServerError('');
  }

  function removePhoto(id) {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) revoke(target.url);
      return prev.filter((p) => p.id !== id);
    });
    setFileNotice('');
  }

  function pickLogo(file) {
    if (!file) return;
    if (!LOGO_TYPES.includes(file.type)) {
      setFileNotice('Logo must be a PNG or SVG file.');
      return;
    }
    if (logo) revoke(logo.url);
    setLogo({ file, url: URL.createObjectURL(file) });
    setFileNotice('');
  }

  function clearLogo() {
    if (logo) revoke(logo.url);
    setLogo(null);
  }

  function onFileInput(e, handler) {
    handler(e.target.files);
    e.target.value = ''; // allow re-selecting the same file
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (disabled) return;
    setAttempted(true);
    const found = validate(fields, photos);
    setErrors(found);
    setServerError('');
    if (Object.keys(found).length) return;

    // Field names match multer's upload.fields([{ name: 'photos' }, { name: 'logo' }])
    // and parseFields() in backend/src/routes/kits.js.
    const body = new FormData();
    photos.forEach((p) => body.append('photos', p.file, p.file.name));
    if (logo) body.append('logo', logo.file, logo.file.name);
    body.append('brandName', fields.brandName.trim());
    body.append('primaryColor', fields.primaryColor.trim());
    body.append('accentColor', fields.accentColor.trim());
    body.append('vibe', fields.vibe);
    body.append('description', fields.description);
    body.append('pricePkr', fields.pricePkr);
    body.append('freeCod', fields.freeCod ? 'true' : 'false');
    body.append('aspectRatio', fields.aspectRatio);
    body.append('language', fields.language);

    setSubmitting(true);
    try {
      const res = await fetch('/api/kits/generate', { method: 'POST', body });
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (res.status === 202 && data?.jobId) {
        const beforePhotos = photos.map((p) => p.url);
        beforePhotos.forEach((u) => handedOffRef.current.add(u));
        onJobCreated?.(data.jobId, { beforePhotos, aspectRatio: fields.aspectRatio });
      } else {
        setServerError(data?.error || `Request failed (${res.status}). Please try again.`);
      }
    } catch {
      setServerError('Could not reach DukaanStudio. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  }

  const priceDisplay = formatPkr(fields.pricePkr);

  return (
    <form id="kit-form" onSubmit={handleSubmit} noValidate aria-busy={disabled} className="space-y-4">
      {/* Photos */}
      <section className="card-atelier p-4 sm:p-5" aria-labelledby="photos-heading">
        <div className="flex items-baseline justify-between">
          <h2 id="photos-heading" className="font-display text-base text-cta">
            Product photos
          </h2>
          <span className="font-mono text-xs text-neutral-500">
            {photos.length}/{MAX_PHOTOS}
          </span>
        </div>
        <p className="mt-1 text-xs text-neutral-500">1 to 4 photos. JPG, PNG or WEBP. Phone shots are fine.</p>

        {photos.length < MAX_PHOTOS && (
          <div className="mt-3 space-y-2">
            <label
              htmlFor="photo-picker"
              onDragOver={(e) => {
                e.preventDefault();
                if (!disabled) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (!disabled) addPhotos(e.dataTransfer.files);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-7 text-center transition-colors focus-within:ring-2 focus-within:ring-cta ${
                dragging ? 'border-cta bg-canvas' : 'border-neutral-300 bg-canvas/50 hover:border-neutral-400'
              } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <Upload className="h-5 w-5 text-neutral-500" aria-hidden="true" />
              <span className="font-display text-sm text-cta">Drop photos or browse</span>
              <span className="text-xs text-neutral-500">Up to {MAX_PHOTOS - photos.length} more</span>
              <input
                id="photo-picker"
                type="file"
                accept="image/*"
                multiple
                disabled={disabled}
                onChange={(e) => onFileInput(e, addPhotos)}
                aria-describedby={errors.photos ? 'photos-error' : undefined}
                className="sr-only"
              />
            </label>

            {/* Native camera capture — mobile flow (Requirement 15.2). */}
            <label
              htmlFor="photo-camera"
              className={`flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-hairline bg-surface px-4 py-3 font-display text-sm text-cta focus-within:ring-2 focus-within:ring-cta lg:hidden ${
                disabled ? 'cursor-not-allowed opacity-60' : ''
              }`}
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              Take photos with camera
              <input
                id="photo-camera"
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                disabled={disabled}
                onChange={(e) => onFileInput(e, addPhotos)}
                className="sr-only"
              />
            </label>
          </div>
        )}

        {photos.length > 0 && (
          <ul className="mt-3 grid grid-cols-4 gap-2" aria-label="Selected photos">
            {photos.map((p, i) => (
              <li key={p.id} className="relative aspect-square overflow-hidden rounded-xl border border-hairline bg-canvas">
                <img src={p.url} alt={`Product photo ${i + 1}`} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => removePhoto(p.id)}
                  disabled={disabled}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-cta/80 text-white hover:bg-cta focus:outline-none focus:ring-2 focus:ring-white disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {fileNotice && (
          <p role="status" className="mt-2 text-xs text-amber-700">
            {fileNotice}
          </p>
        )}
        <FieldError id="photos-error" message={errors.photos} />
      </section>

      {/* Brand */}
      <section className="card-atelier space-y-4 p-4 sm:p-5" aria-labelledby="brand-heading">
        <h2 id="brand-heading" className="font-display text-base text-cta">
          Brand
        </h2>

        <div>
          <SectionLabel htmlFor="brandName">Brand name</SectionLabel>
          <input
            id="brandName"
            type="text"
            value={fields.brandName}
            onChange={(e) => setField('brandName', e.target.value)}
            disabled={disabled}
            placeholder="e.g. Noor Lawn"
            autoComplete="organization"
            aria-invalid={Boolean(errors.brandName)}
            aria-describedby={errors.brandName ? 'brandName-error' : undefined}
            className={inputCls}
          />
          <FieldError id="brandName-error" message={errors.brandName} />
        </div>

        <div>
          <SectionLabel htmlFor="logo-picker" optional>
            Logo
          </SectionLabel>
          <div className="mt-2 flex items-center gap-3">
            {logo ? (
              <>
                <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-hairline bg-canvas">
                  <img src={logo.url} alt="Selected logo" className="max-h-full max-w-full object-contain" />
                </div>
                <span className="min-w-0 flex-1 truncate text-sm text-neutral-600">{logo.file.name}</span>
                <button
                  type="button"
                  onClick={clearLogo}
                  disabled={disabled}
                  aria-label="Remove logo"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-hairline text-cta hover:border-neutral-400 focus:outline-none focus:ring-2 focus:ring-cta disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            ) : (
              <label
                htmlFor="logo-picker"
                className={`flex cursor-pointer items-center gap-2 rounded-xl border border-hairline bg-surface px-3.5 py-2.5 text-sm text-cta hover:border-neutral-400 focus-within:ring-2 focus-within:ring-cta ${
                  disabled ? 'cursor-not-allowed opacity-60' : ''
                }`}
              >
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                Upload PNG or SVG
              </label>
            )}
            <input
              id="logo-picker"
              type="file"
              accept="image/png,image/svg+xml"
              disabled={disabled}
              onChange={(e) => onFileInput(e, (files) => pickLogo(files?.[0]))}
              className="sr-only"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ColorField
            id="primaryColor"
            label="Primary colour"
            value={fields.primaryColor}
            onChange={(v) => setField('primaryColor', v)}
            error={errors.primaryColor}
            disabled={disabled}
          />
          <ColorField
            id="accentColor"
            label="Accent colour"
            value={fields.accentColor}
            onChange={(v) => setField('accentColor', v)}
            error={errors.accentColor}
            disabled={disabled}
          />
        </div>

        <fieldset disabled={disabled}>
          <legend className="font-display text-sm text-cta">Vibe</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {VIBES.map((v) => {
              const selected = fields.vibe === v.value;
              return (
                <label
                  key={v.value}
                  className={`cursor-pointer rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-cta focus-within:ring-offset-1 ${
                    selected ? 'border-cta bg-canvas ring-1 ring-cta' : 'border-hairline bg-surface hover:border-neutral-400'
                  } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
                >
                  <input
                    type="radio"
                    name="vibe"
                    value={v.value}
                    checked={selected}
                    onChange={() => setField('vibe', v.value)}
                    className="sr-only"
                  />
                  <span className="block font-display text-sm text-cta">{v.label}</span>
                  <span className="block text-xs text-neutral-500">{v.hint}</span>
                </label>
              );
            })}
          </div>
          <FieldError id="vibe-error" message={errors.vibe} />
        </fieldset>
      </section>

      {/* Product */}
      <section className="card-atelier space-y-4 p-4 sm:p-5" aria-labelledby="product-heading">
        <h2 id="product-heading" className="font-display text-base text-cta">
          Product
        </h2>

        <div>
          <SectionLabel htmlFor="description">Description</SectionLabel>
          <textarea
            id="description"
            rows={4}
            value={fields.description}
            onChange={(e) => setField('description', e.target.value)}
            disabled={disabled}
            placeholder="Fabric, sizes, what makes it special. Roman Urdu is fine."
            className={`${inputCls} resize-y`}
          />
        </div>

        <div>
          <SectionLabel htmlFor="pricePkr">Price</SectionLabel>
          <div className="relative mt-2">
            <span className="mono-price pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-neutral-500">
              Rs.
            </span>
            <input
              id="pricePkr"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              value={fields.pricePkr}
              onChange={(e) => setField('pricePkr', e.target.value.replace(/\D/g, '').slice(0, 9))}
              disabled={disabled}
              placeholder="2499"
              aria-invalid={Boolean(errors.pricePkr)}
              aria-describedby={`pricePkr-preview${errors.pricePkr ? ' pricePkr-error' : ''}`}
              className={`${inputCls} mt-0 pl-12 mono-price`}
            />
          </div>
          <p id="pricePkr-preview" className="mt-1.5 text-xs text-neutral-500">
            {priceDisplay ? (
              <>
                Shown as <span className="mono-price text-cta">Rs. {priceDisplay}</span>
              </>
            ) : (
              'Whole rupees, no decimals.'
            )}
          </p>
          <FieldError id="pricePkr-error" message={errors.pricePkr} />
        </div>

        <div className="flex items-center justify-between gap-4">
          <div>
            <span id="freeCod-label" className="block font-display text-sm text-cta">
              Free Cash on Delivery
            </span>
            <span id="freeCod-hint" className="block text-xs text-neutral-500">
              Mentioned in copy and the reel.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={fields.freeCod}
            aria-labelledby="freeCod-label"
            aria-describedby="freeCod-hint"
            onClick={() => setField('freeCod', !fields.freeCod)}
            disabled={disabled}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-cta focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
              fields.freeCod ? 'bg-cta' : 'bg-neutral-300'
            }`}
          >
            <span
              aria-hidden="true"
              className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                fields.freeCod ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Output */}
      <section className="card-atelier space-y-4 p-4 sm:p-5" aria-labelledby="output-heading">
        <h2 id="output-heading" className="font-display text-base text-cta">
          Output
        </h2>
        <Segmented
          name="aspectRatio"
          legend="Reel aspect ratio"
          options={RATIOS}
          value={fields.aspectRatio}
          onChange={(v) => setField('aspectRatio', v)}
          disabled={disabled}
          error={errors.aspectRatio}
        />
        <Segmented
          name="language"
          legend="Language"
          options={LANGUAGES}
          value={fields.language}
          onChange={(v) => setField('language', v)}
          disabled={disabled}
          error={errors.language}
        />
      </section>

      {serverError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {serverError}
        </div>
      )}
      {attempted && Object.keys(errors).length > 0 && !serverError && (
        <p role="alert" className="text-sm text-red-600">
          Please fix the highlighted fields.
        </p>
      )}

      {/* Desktop submit; below 1024px the App's sticky CTA submits form="kit-form". */}
      <button
        type="submit"
        disabled={disabled}
        className="btn-cta hidden w-full items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60 lg:flex"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        {submitting ? 'Uploading…' : busy ? 'Generating kit…' : 'Generate sales kit'}
      </button>
    </form>
  );
}
