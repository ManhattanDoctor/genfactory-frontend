"""Generate immutable showcase/modes assets from the published MP4s and source JPEGs."""
import argparse
import hashlib
import json
from pathlib import Path
from shutil import copyfile
from PIL import Image, ImageOps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('source', type=Path)
parser.add_argument('output', type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
manifest = {}

def fingerprint(path):
    digest = hashlib.sha256(path.read_bytes()).hexdigest()[:20]
    name = f'{path.stem}-{digest}{path.suffix}'
    path.replace(args.output / name)
    return name

for mode in ('studio', 'images', 'video'):
    video = args.output / f'{mode}.mp4'
    copyfile(args.source / video.name, video)
    posters = []
    with Image.open(args.source / f'{mode}-poster.jpg') as original:
        image = ImageOps.exif_transpose(original)
        for width in sorted({min(width, image.width) for width in (480, 800, image.width)}):
            resized = image.resize((width, round(image.height * width / image.width)), Image.Resampling.LANCZOS)
            poster = args.output / f'{mode}-{width}.webp'
            resized.save(poster, quality=78, method=6, icc_profile=original.info.get('icc_profile', b''))
            posters.append(dict(width=width, file=fingerprint(poster)))
    manifest[mode] = dict(video=fingerprint(video), posters=posters)

path = Path(__file__).resolve().parents[1] / 'src/lib/modeAssets.json'
path.write_text(json.dumps(manifest, indent=2) + '\n')
