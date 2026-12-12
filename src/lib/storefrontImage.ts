import { showcaseBase } from './modeMedia';
import previews from './imagePreviews.json';

const images: Readonly<Record<string, string>> = previews;

const homePrefix = '/media/home/';
export const showcase = showcaseBase(import.meta.env.VITE_SHOWCASE_URL, import.meta.env.DEV);

export function storefrontOriginal(src: string): string {
  return src.startsWith(homePrefix) ? showcase + '/originals/' + src.slice(homePrefix.length) : src;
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
