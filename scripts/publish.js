const release = require('./release');

if (release.inCi) {
  release.fail('npm run release is the local entry. CI runs npm run publish-extension.');
}

release.prepare();
release.tagRelease();
