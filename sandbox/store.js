'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const createSeed = require('./seed');
const { SEED_FILENAMES, HttpError } = require('./security');

class Store {
  constructor({ dataDir, seedDir }) {
    this.dataDir = path.resolve(dataDir);
    this.uploadDir = path.join(this.dataDir, 'uploads');
    this.statePath = path.join(this.dataDir, 'state.json');
    this.seedDir = path.resolve(seedDir);
    this.state = null;
    this.queue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(this.uploadDir, { recursive: true, mode: 0o750 });
    try {
      const raw = await fs.readFile(this.statePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.validateState(parsed);
      this.state = parsed;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.state = createSeed();
      await this.persist(this.state);
    }

    // Seed documents are copied once; later runtime files remain in ignored data/.
    for (const filename of SEED_FILENAMES) {
      try {
        await fs.copyFile(path.join(this.seedDir, filename), path.join(this.uploadDir, filename), fs.constants.COPYFILE_EXCL);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    return this;
  }

  validateState(state) {
    const tables = [
      'users', 'cadastral_districts', 'operation_types', 'property_objects',
      'cadastral_requests', 'request_documents', 'status_history', 'cadastral_extracts',
    ];
    if (!state || state.version !== 1 || tables.some((table) => !Array.isArray(state[table]))) {
      throw new Error('Поврежден файл состояния песочницы. Восстановите его или выполните npm run sandbox:reset.');
    }
  }

  async snapshot() {
    return structuredClone(this.state);
  }

  async persist(state) {
    const temporary = `${this.statePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      await fs.writeFile(temporary, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporary, this.statePath);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
  }

  /** Serialize mutations and atomically replace the JSON snapshot. */
  update(mutator) {
    const run = this.queue.then(async () => {
      const draft = structuredClone(this.state);
      const result = await mutator(draft);
      this.validateState(draft);
      await this.persist(draft);
      this.state = draft;
      return result;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  async writeUpload(storedFilename, buffer) {
    if (!/^[a-f0-9]{32}\.(txt|pdf|doc|docx|png|jpg|jpeg|webp)$/.test(storedFilename)) {
      throw new HttpError(400, 'Некорректное служебное имя файла');
    }
    const destination = path.join(this.uploadDir, storedFilename);
    await fs.writeFile(destination, buffer, { flag: 'wx', mode: 0o640 });
  }

  async readUpload(storedFilename) {
    const generated = /^[a-f0-9]{32}\.(txt|pdf|doc|docx|png|jpg|jpeg|webp)$/.test(storedFilename);
    if ((!generated && !SEED_FILENAMES.includes(storedFilename)) || storedFilename !== path.basename(storedFilename)) {
      throw new HttpError(400, 'Некорректное служебное имя файла');
    }
    const candidate = path.resolve(this.uploadDir, storedFilename);
    if (!candidate.startsWith(`${path.resolve(this.uploadDir)}${path.sep}`)) {
      throw new HttpError(400, 'Некорректный путь к файлу');
    }
    try {
      const realDirectory = await fs.realpath(this.uploadDir);
      const realFile = await fs.realpath(candidate);
      if (!realFile.startsWith(`${realDirectory}${path.sep}`)) throw new HttpError(400, 'Некорректный путь к файлу');
      return await fs.readFile(realFile);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error.code === 'ENOENT') throw new HttpError(404, 'Файл не найден');
      throw error;
    }
  }
}

module.exports = { Store };
