// The navigation app embeds this build only for its console screens: mission,
// operations, map and the trade price board. Films and partner approach videos
// belong to the web facility scenes, which the app does not open, so its copy
// leaves them out. The public website build is unchanged.
import {readdir, rm, stat} from 'node:fs/promises';
import path from 'node:path';

const video = /\.(mp4|webm)$/i;

async function removeVideos(directory) {
  let count = 0, bytes = 0;
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = await removeVideos(file);
      count += nested.count; bytes += nested.bytes;
    } else if (video.test(entry.name)) {
      bytes += (await stat(file)).size; count++;
      await rm(file);
    }
  }
  return {count, bytes};
}

export function desktopPackage({enabled = process.env.STAM_DESKTOP_PACKAGE === '1'} = {}) {
  let outDir = 'dist';
  return {
    name: 'stam-desktop-package',
    apply: 'build',
    enforce: 'post',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    generateBundle(_options, bundle) {
      if (!enabled) return;
      for (const [name, item] of Object.entries(bundle)) if (item.type === 'asset' && video.test(name)) delete bundle[name];
    },
    async closeBundle() {
      if (!enabled) return;
      // Public-folder copies (partner dialogue clips) are written outside the bundle.
      const {count, bytes} = await removeVideos(outDir);
      this.info?.(`desktop package: removed ${count} public video files (${(bytes / 1e6).toFixed(1)} MB)`);
    },
  };
}
