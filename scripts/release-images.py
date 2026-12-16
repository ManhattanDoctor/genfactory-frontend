#!/usr/bin/env python3
"""Read or promote the three demo manifests with the caller's GitHub CLI access."""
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


def workflow(key, digest=None):
    repository, image, branch = IMAGES[key]
    repo = 'ManhattanDoctor/' + repository
    args = ['workflow', 'run', 'publish.yml', '-R', repo, '--ref', branch]
    if digest:
        args += ['-f', 'digest=' + digest]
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
    if digest:
        return
    prefix = f'ghcr.io/manhattandoctor/{repository}/{image}@'
    matches = re.findall('DEMO_IMAGE=' + re.escape(prefix) + r'(sha256:[a-f0-9]{64})$', gh(*view, '--log'), re.M)
    if len(matches) != 1:
        raise RuntimeError('Missing or ambiguous verified image for ' + repo)
    return prefix + matches[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['snapshot', 'publish'])
    parser.add_argument('file', type=Path)
    args = parser.parse_args()
    current = {key: workflow(key) for key in IMAGES}
    if args.action == 'snapshot':
        with args.file.open('x') as stream:
            for key, image in current.items():
                print(key + '=' + image, file=stream)
        return
    expected = [key + '=' + image for key, image in current.items()]
    if args.file.read_text().splitlines() != expected:
        raise SystemExit('The file does not match demo. Verify the new set before publishing.')
    for key, image in current.items():
        workflow(key, image.split('@')[1])
    print('All three latest tags verified. Send the pinned file to the administrator.')


if __name__ == '__main__':
    main()
