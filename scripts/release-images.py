#!/usr/bin/env python3
"""Read the three demo manifests with the caller's GitHub CLI access."""
import argparse
import re
import subprocess
import sys
import time
from pathlib import Path


IMAGES = {
    'GNOSIS_BACKEND_IMAGE': ('gnosis-backend', 'gnosis-api', 'master'),
    'GENFACTORY_BACKEND_IMAGE': ('genfactory-backend', 'migrations', 'main'),
    'GENFACTORY_FRONTEND_IMAGE': ('genfactory-frontend', 'genfactory-frontend', 'main'),
}


def gh(*args):
    return subprocess.check_output(['gh', *args], text=True, timeout=90).strip()


def workflow(key):
    repository, image, branch = IMAGES[key]
    repo = 'ManhattanDoctor/' + repository
    args = ['workflow', 'run', 'publish.yml', '-R', repo, '--ref', branch]
    url = gh(*args)
    print(url, file=sys.stderr)
    run = re.search(r'/actions/runs/(\d+)', url)
    if not run:
        raise RuntimeError('Use a GitHub CLI version that returns the workflow run URL')
    view = ['run', 'view', run[1], '-R', repo]
    for _ in range(90):
        status = gh(*view, '--json', 'status,conclusion', '--jq', '.conclusion // .status')
        if status == 'success':
            break
        if status not in ('', 'queued', 'in_progress', 'waiting', 'pending', 'requested'):
            raise RuntimeError(f'{repo}: {status}')
        time.sleep(4)
    else:
        raise TimeoutError(repo)
    prefix = f'ghcr.io/manhattandoctor/{repository}/{image}@'
    matches = re.findall('DEMO_IMAGE=' + re.escape(prefix) + r'(sha256:[a-f0-9]{64})$', gh(*view, '--log'), re.M)
    if len(matches) != 1:
        raise RuntimeError('Missing or ambiguous verified image for ' + repo)
    return prefix + matches[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file', type=Path)
    args = parser.parse_args()
    if args.file.exists():
        parser.error('Choose a new file to preserve the previous release')
    current = {key: workflow(key) for key in IMAGES}
    with args.file.open('x') as stream:
        for key, image in current.items():
            print(key + '=' + image, file=stream)


if __name__ == '__main__':
    main()
