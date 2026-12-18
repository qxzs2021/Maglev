/**
 * Installs the runtime translation layer. Imported first from index.ts, before expo-router/entry,
 * so every screen module compiled with the automatic JSX runtime gets the wrapped jsx functions.
 */
import { rememberSourceProps, translate } from './runtime';

type AnyProps = Record<string, unknown> & { children?: unknown };
type JsxFn = (type: unknown, props: unknown, key?: unknown) => unknown;

/** Props whose string values are shown to the user. Everything else (testID, icon, route, mode…) is left alone. */
const TEXT_PROPS = new Set<string>([
  'title', 'subtitle', 'label', 'caption', 'description', 'message', 'placeholder', 'hint', 'helper',
  'note', 'detail', 'footer', 'header', 'heading', 'tooltip', 'eyebrow', 'confirmLabel', 'cancelLabel',
  'confirmText', 'cancelText', 'okLabel', 'actionLabel', 'emptyText', 'searchPlaceholder',
  'accessibilityLabel', 'accessibilityHint', 'spoken', 'unit', 'prefix', 'suffix', 'sample', 'titleText',
  'emptyLabel', 'loadingLabel', 'errorLabel', 'successLabel', 'badge', 'cta', 'valueLabel',
]);

function isComposite(type: unknown): boolean {
  if (typeof type === 'function') return true;
  return typeof type === 'object' && type !== null && '$$typeof' in type;
}

function translateChildren(children: unknown): unknown {
  if (typeof children === 'string') return translate(children);
  if (Array.isArray(children)) {
    let changed = false;
    const next = children.map((c) => {
      const v = translateChildren(c);
      if (v !== c) changed = true;
      return v;
    });
    return changed ? next : children;
  }
  return children;
}

function wrapProps(type: unknown, props: unknown): unknown {
  if (!props || typeof props !== 'object') return props;
  const source = props as AnyProps;
  let next: AnyProps | null = null;
  const copy = (): AnyProps => (next ??= { ...source });
  for (const key of Object.keys(source)) {
    if (!TEXT_PROPS.has(key)) continue;
    const value = source[key];
    if (typeof value !== 'string') continue;
    const translated = translate(value);
    if (translated !== value) copy()[key] = translated;
  }
  if ('children' in source) {
    const children = translateChildren(source.children);
    if (children !== source.children) copy().children = children;
  }
  if (!next) return props;
  if (isComposite(type)) rememberSourceProps(next, source);
  return next;
}

interface RuntimeModule {
  jsx?: JsxFn;
  jsxs?: JsxFn;
  jsxDEV?: (type: unknown, props: unknown, key?: unknown, isStaticChildren?: boolean, source?: unknown, self?: unknown) => unknown;
  __maglevI18nPatched?: boolean;
}

function patchRuntime(runtime: RuntimeModule | undefined, dev: boolean): void {
  if (!runtime || runtime.__maglevI18nPatched) return;
  const originalJsx = runtime.jsx;
  const originalJsxs = runtime.jsxs;
  const originalDev = runtime.jsxDEV;
  if (dev && typeof originalDev === 'function') {
    runtime.jsxDEV = (type, props, key, isStaticChildren, source, self) =>
      originalDev(type, wrapProps(type, props), key, isStaticChildren, source, self);
  } else {
    if (typeof originalJsx !== 'function' || typeof originalJsxs !== 'function') return;
    runtime.jsx = (type, props, key) => originalJsx(type, wrapProps(type, props), key);
    runtime.jsxs = (type, props, key) => originalJsxs(type, wrapProps(type, props), key);
  }
  runtime.__maglevI18nPatched = true;
}

/** Alert and Toast calls are not JSX, so their copy is translated at the call boundary instead. */
function patchReactNative(): void {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rn = require('react-native') as {
      Alert?: { alert: (title?: string, message?: string, buttons?: { text?: string }[], options?: unknown) => void; __maglevI18n?: boolean };
      ToastAndroid?: { show: (message: string, duration?: number) => void; showWithGravity?: (message: string, duration?: number, gravity?: number) => void; showWithGravityAndOffset?: (message: string, duration?: number, gravity?: number, x?: number, y?: number) => void; __maglevI18n?: boolean };
    };
    const Alert = rn.Alert;
    if (Alert && typeof Alert.alert === 'function' && !Alert.__maglevI18n) {
      const original = Alert.alert.bind(Alert);
      Alert.alert = (title, message, buttons, options) =>
        original(
          typeof title === 'string' ? translate(title) : title,
          typeof message === 'string' ? translate(message) : message,
          buttons?.map((b) => (typeof b.text === 'string' ? { ...b, text: translate(b.text) } : b)),
          options,
        );
      Alert.__maglevI18n = true;
    }
    const Toast = rn.ToastAndroid;
    if (Toast && typeof Toast.show === 'function' && !Toast.__maglevI18n) {
      const show = Toast.show.bind(Toast);
      Toast.show = (message, duration) => show(translate(message), duration);
      if (typeof Toast.showWithGravity === 'function') {
        const showG = Toast.showWithGravity.bind(Toast);
        Toast.showWithGravity = (message, duration, gravity) => showG(translate(message), duration, gravity);
      }
      if (typeof Toast.showWithGravityAndOffset === 'function') {
        const showG = Toast.showWithGravityAndOffset.bind(Toast);
        Toast.showWithGravityAndOffset = (message, duration, gravity, x, y) => showG(translate(message), duration, gravity, x, y);
      }
      Toast.__maglevI18n = true;
    }
  } catch {
    // Native alerts keep their English copy if react-native cannot be loaded here.
  }
}

let installed = false;
export function installI18n(): void {
  if (installed) return;
  installed = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    patchRuntime(require('react/jsx-runtime') as RuntimeModule, false);
  } catch {
    // A missing production runtime only means the JSX text stays English.
  }
  if (__DEV__) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      patchRuntime(require('react/jsx-dev-runtime') as RuntimeModule, true);
    } catch {
      // Dev-only runtime; production already has jsx/jsxs wrapped.
    }
  }
  patchReactNative();
}

installI18n();
