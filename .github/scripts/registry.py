"""Publish GHCR tags without rebuilding or changing manifest bytes."""
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request


class Registry:
    def __init__(self, image, read_only=False):
        if not re.fullmatch(r'ghcr\.io/[a-z0-9._/-]+', image):
            raise ValueError('Invalid GHCR image')
        self.image = image
        path = image.split('/', 1)[1]
        self.url = 'https://ghcr.io/v2/' + path + '/manifests/'
        credentials = os.environ['GITHUB_ACTOR'] + ':' + os.environ['GHCR_TOKEN']
        request = urllib.request.Request(
            'https://ghcr.io/token?service=ghcr.io&scope=repository:' + path + (':pull' if read_only else ':pull,push'),
            headers={'Authorization': 'Basic ' + base64.b64encode(credentials.encode()).decode()})
        with urllib.request.urlopen(request, timeout=30) as response:
            token = json.load(response)['token']
        self.headers = {'Authorization': 'Bearer ' + token, 'Accept': ', '.join([
            'application/vnd.oci.image.index.v1+json', 'application/vnd.oci.image.manifest.v1+json',
            'application/vnd.docker.distribution.manifest.list.v2+json',
            'application/vnd.docker.distribution.manifest.v2+json'])}

    def read(self, ref):
        request = urllib.request.Request(self.url + ref, headers=self.headers)
        with urllib.request.urlopen(request, timeout=30) as response:
            data = response.read()
            digest = 'sha256:' + hashlib.sha256(data).hexdigest()
            if response.headers['Docker-Content-Digest'] != digest:
                raise RuntimeError('Manifest checksum mismatch')
            return digest, data, response.headers.get_content_type()

    def lookup(self, tag):
        try:
            return self.read(tag)[0]
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            return None

    def publish(self, digest, tag):
        actual, data, media = self.read(digest)
        if actual != digest:
            raise RuntimeError('Unexpected source digest')
        request = urllib.request.Request(self.url + tag, method='PUT', data=data,
                                         headers={**self.headers, 'Content-Type': media})
        with urllib.request.urlopen(request, timeout=30) as response:
            if response.status != 201:
                raise RuntimeError('Tag update failed')
        if self.read(tag)[0] != digest:
            raise RuntimeError('Tag verification failed')
        print(f'{self.image}:{tag} -> {digest}')


def main():
    action = sys.argv[1]
    registry = Registry(os.environ['IMAGE'], read_only=action in ('lookup', 'inspect', 'verify'))
    revision = os.environ['GITHUB_SHA']
    if not re.fullmatch('[a-f0-9]{40}', revision):
        raise ValueError('Invalid commit')
    if action == 'lookup':
        existing = registry.lookup(revision)
        expected = os.getenv('EXPECTED_DIGEST')
        if expected and existing != expected:
            raise RuntimeError('Requested digest does not match the selected commit')
        with open(os.environ['GITHUB_OUTPUT'], 'a') as output:
            print('digest=' + (existing or ''), file=output)
        if existing:
            print('Reusing', registry.image + '@' + existing)
        return
    if action in ('inspect', 'version'):
        verified = registry.read('demo')[0]
        if registry.read('latest')[0] != verified:
            raise RuntimeError('The deployment tags differ. Wait for the deployment to finish.')
        print('DEMO_IMAGE=' + registry.image + '@' + verified)
        if action == 'version':
            tag = os.environ['VERSION']
            if not re.fullmatch(r'v(?:0|[1-9][0-9]*)(?:[.](?:0|[1-9][0-9]*)){2}', tag) or len(tag) > 128:
                raise ValueError('Expected vMAJOR.MINOR.PATCH')
            subprocess.run(['git', 'fetch', '--depth=1', '--no-tags', 'origin', 'refs/tags/' + tag], check=True)
            commit = subprocess.check_output(['git', 'rev-parse', 'FETCH_HEAD^{commit}'], text=True).strip()
            if registry.lookup(commit) != verified:
                raise RuntimeError('The Git tag does not identify the verified dev image')
            existing = registry.lookup(tag)
            if existing is None:
                registry.publish(verified, tag)
            elif existing != verified:
                raise RuntimeError('Refusing to overwrite an existing version')
            print(f'VERSION_IMAGE={registry.image}:{tag}@{verified} commit={commit}')
        return
    digest = os.environ['DIGEST']
    if not re.fullmatch('sha256:[a-f0-9]{64}', digest):
        raise ValueError('Invalid digest')
    if registry.read(revision)[0] != digest:
        raise RuntimeError('Image digest does not match the selected commit')
    if action == 'verify':
        return
    if action not in ('demo', 'latest'):
        raise ValueError('Unknown action')
    if action == 'demo':
        registry.publish(digest, 'demo')
    registry.publish(digest, 'latest')


if __name__ == '__main__':
    main()
