"""Prepare the S3 showcase prefix from the original public directory (requires Pillow and FFmpeg with libx264)."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import subprocess
from pathlib import Path
from shutil import copyfile

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('public', type=Path, help='Public directory with the original media/home files')
    parser.add_argument('output', type=Path, help='Empty staging directory for S3')
    args = parser.parse_args()
    if args.output.exists() and any(args.output.iterdir()):
        parser.error('Output directory must be empty.')
    home = json.loads((ROOT / 'src/app/home/content.json').read_text())
    examples = json.loads((ROOT / 'src/features/studio/image-generations.json').read_text())
    downloads = {item['src'] for item in examples}
    cards = downloads | {item['src'] for item in home['wall']}
    for digest in home['digests']:
        cards.update(digest['covers'])
        cards.update(digest['gallery'])

    def source(path):
        file = (args.public / path.lstrip('/')).resolve()
        if not file.is_relative_to((args.public / 'media/home').resolve()):
            raise ValueError(f'Unexpected storefront path: {path}')
        return file

    def target(path):
        file = args.output / path.lstrip('/')
        file.parent.mkdir(parents=True, exist_ok=True)
        return file

    def preview(path):
        original = source(path)
        output = target('showcase/previews/' + path.removeprefix('/media/home/') + '.webp')
        digest = hashlib.sha256(original.read_bytes()).hexdigest()[:20]
        existing = args.public / 'media/previews' / f'{digest}-640.webp'
        if existing.is_file():
            copyfile(existing, output)
            return
        with Image.open(original) as image:
            resized = ImageOps.exif_transpose(image)
            resized.thumbnail((640, 640), Image.Resampling.LANCZOS)
            resized.save(output, 'WEBP', quality=84, icc_profile=image.info.get('icc_profile', b''))

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(preview, sorted(cards)))
    originals = downloads | {
        '/media/home/' + mode + suffix
        for mode in ('images', 'studio', 'video') for suffix in ('.mp4', '-poster.jpg')
    }
    for path in sorted(originals):
        folder = 'originals' if path in downloads else 'modes'
        output = target('showcase/' + folder + '/' + path.removeprefix('/media/home/'))
        if folder == 'modes' and output.suffix == '.mp4':
            subprocess.run([
                'ffmpeg', '-nostdin', '-v', 'error', '-i', str(source(path)), '-map', '0:v:0',
                '-an', '-vf', "scale='min(800,iw)':-2", '-c:v', 'libx264', '-preset', 'medium',
                '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(output),
            ], check=True)
        else:
            copyfile(source(path), output)
    print(f'{len(cards)} previews, {len(downloads)} downloadable originals and 6 mode assets')


if __name__ == '__main__':
    main()
