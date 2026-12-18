'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const dataDir = path.resolve(__dirname, 'data');
if (path.dirname(dataDir) !== __dirname || path.basename(dataDir) !== 'data') throw new Error('Unsafe reset path');

fs.rm(dataDir, { recursive: true, force: true })
  .then(() => console.log('Sandbox data reset. Start the server to recreate demo data.'))
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
