import previews from './imagePreviews.json';

const images: Readonly<Record<string, string>> = previews;

const homePrefix = '/media/home/';
const showcase = (
  import.meta.env.VITE_SHOWCASE_URL ||
  (import.meta.env.DEV ? 'http://127.0.0.1:19000/genfactory-local-templates/showcase' : '/showcase')
).replace(/\/$/, '');

export function storefrontOriginal(src: string): string {
  return src.startsWith(homePrefix) ? showcase + '/originals/' + src.slice(homePrefix.length) : src;
}

export function storefrontMode(name: string): string {
  return showcase + '/modes/' + name;
}

export function storefrontImage(src: string, edge: 640 | 1920): string;
export function storefrontImage(src: string | undefined, edge: 640 | 1920): string | undefined;
export function storefrontImage(src: string | undefined, edge: 640 | 1920): string | undefined {
  if (src?.startsWith(homePrefix)) {
    return edge === 640
      ? showcase + '/previews/' + src.slice(homePrefix.length) + '.webp'
      : storefrontOriginal(src);
  }
  const digest = src?.startsWith('/media/') && images[src];
  return digest ? `/media/previews/${digest}-${edge}.webp` : src;
}
