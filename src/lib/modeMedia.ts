import assets from './modeAssets.json';

export function showcaseBase(url: string | undefined, development: boolean): string {
  return (
    url || (development ? 'http://127.0.0.1:19000/genfactory-local-templates/showcase' : '/showcase')
  ).replace(/\/$/, '');
}

export type ModeName = keyof typeof assets;
export const singleColumnModes = '(max-width: 1100px)';
export const posterSizes = `(max-width: 780px) calc(100vw - 28px), ${singleColumnModes} calc(100vw - 128px), calc((100vw - 160px) / 3)`;

export function modeMedia(showcase: string, name: ModeName) {
  const base = showcase + '/modes/';
  const { video, posters } = assets[name];
  return {
    video: base + video,
    poster: base + posters[0].file,
    srcSet: posters.map(({ file, width }) => `${base}${file} ${width}w`).join(', '),
  };
}
