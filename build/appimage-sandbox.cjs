// An AppImage can't install Chrome's sandbox, and some systems (Ubuntu 24+) also block the kind that needs no install.
// There the app would quit without a word, so a small starter leaves the sandbox out only where it can't run.
const fs = require('fs');
const path = require('path');

exports.default = async ({ appOutDir, packager }) => {
  const name = packager.executableName;
  const program = path.join(appOutDir, name);
  fs.renameSync(program, `${program}-app`);
  fs.writeFileSync(program, `#!/bin/sh
HERE="$(dirname "$(readlink -f "$0")")"
unshare -Ur true 2>/dev/null || set -- --no-sandbox "$@"
exec "$HERE/${name}-app" "$@"
`, { mode: 0o755 });
};
