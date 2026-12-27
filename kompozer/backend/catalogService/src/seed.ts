import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { v4 as uuidv4 } from 'uuid';
import { ComponentModel } from './adapters/persistence/schemas/componentSchema';
import { ComponentCategory } from './domain/entities/ComponentCategory';
import { ComponentType } from './domain/entities/ComponentType';

type SeedDimensions = {
  widthMm: number;
  heightMm: number;
  depthMm: number;
};

type SeedComponent = {
  sku: string;
  name: string;
  description?: string;
  category: ComponentCategory;
  Type: ComponentType;
  price: number;
  isAvailable: boolean;
  imageUrl?: string;
  dimensions: SeedDimensions;
};

type SeedFile = {
  components: SeedComponent[];
};

const MONGO_URI = process.env['CATALOG_MONGO_URI'] ?? process.env['MONGO_URI'] ?? 'mongodb://localhost:27017/kompozer-catalog';
const SEED_DIR = path.resolve(__dirname, '..');
const SEED_FILE_NAMES = [
  'CATALOG-SEED-TONDO.json',
  'CATALOG-SEED-QUADRO.json',
];
const CONNECT_RETRIES = Number(process.env['SEED_CONNECT_RETRIES'] ?? 20);
const CONNECT_RETRY_DELAY_MS = Number(process.env['SEED_CONNECT_RETRY_DELAY_MS'] ?? 2000);
// The seed runs on every container start: by default it only bootstraps an
// empty catalog, so changes made via the API or a file import survive restarts.
// SEED_FORCE=true restores the old behaviour (upsert every seed SKU).
const SEED_FORCE = process.env['SEED_FORCE'] === 'true';

function assertNumber(value: unknown, field: string, sku: string): number {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
    throw new Error(`[seed] ${sku}: campo ${field} deve essere un numero valido`);
  }
  return value;
}

function validateComponent(input: SeedComponent): SeedComponent {
  const sku = input.sku?.trim();
  if (!sku) throw new Error('[seed] componente senza sku valido');

  const name = input.name?.trim();
  if (!name) throw new Error(`[seed] ${sku}: campo name obbligatorio`);

  if (!Object.values(ComponentCategory).includes(input.category)) {
    throw new Error(`[seed] ${sku}: category non valida (${String(input.category)})`);
  }

  if (!Object.values(ComponentType).includes(input.Type)) {
    throw new Error(`[seed] ${sku}: Type non valido (${String(input.Type)})`);
  }

  const price = Math.floor(assertNumber(input.price, 'price', sku));
  if (price < 0) throw new Error(`[seed] ${sku}: price deve essere >= 0`);

  if (typeof input.isAvailable !== 'boolean') {
    throw new Error(`[seed] ${sku}: isAvailable deve essere boolean`);
  }

  if (!input.dimensions || typeof input.dimensions !== 'object') {
    throw new Error(`[seed] ${sku}: dimensions obbligatorio`);
  }

  const widthMm = Math.floor(assertNumber(input.dimensions.widthMm, 'dimensions.widthMm', sku));
  const heightMm = Math.floor(assertNumber(input.dimensions.heightMm, 'dimensions.heightMm', sku));
  const depthMm = Math.floor(assertNumber(input.dimensions.depthMm, 'dimensions.depthMm', sku));

  if (widthMm < 0 || heightMm < 0 || depthMm < 0) {
    throw new Error(`[seed] ${sku}: le dimensioni devono essere >= 0`);
  }

  return {
    sku,
    name,
    description: (input.description ?? '').trim(),
    category: input.category,
    Type: input.Type,
    price,
    isAvailable: input.isAvailable,
    imageUrl: (input.imageUrl ?? '').trim(),
    dimensions: {
      widthMm,
      heightMm,
      depthMm,
    },
  };
}

function readSeedFile(): SeedComponent[] {
  const allComponents: SeedComponent[] = [];
  for (const fileName of SEED_FILE_NAMES) {
    const filePath = path.join(SEED_DIR, fileName);
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as SeedFile;
    if (!parsed || !Array.isArray(parsed.components)) {
      throw new Error(`[seed] ${fileName} deve contenere un array components`);
    }
    allComponents.push(...parsed.components);
  }
  return allComponents;
}

async function seed(): Promise<void> {
  console.log(`[seed] Connessione a MongoDB: ${MONGO_URI}`);
  await connectWithRetry();

  if (!SEED_FORCE) {
    const existingCount = await ComponentModel.countDocuments();
    if (existingCount > 0) {
      await mongoose.disconnect();
      console.log(`[seed] catalogo già popolato (${existingCount} componenti), seed saltato. Usa SEED_FORCE=true per forzarlo.`);
      return;
    }
  }

  const items = readSeedFile().map((it) => validateComponent(it));
  const seen = new Set<string>();
  let created = 0;
  let updated = 0;

  for (const item of items) {
    if (seen.has(item.sku)) {
      throw new Error(`[seed] SKU duplicato nel file seed: ${item.sku}`);
    }
    seen.add(item.sku);
  }

  for (const item of items) {
    const now = new Date();
    const existing = await ComponentModel.findOne({ sku: item.sku }).lean();

    if (existing) {
      await ComponentModel.findByIdAndUpdate(
        existing._id,
        {
          $set: {
            name: item.name,
            description: item.description,
            category: item.category,
            Type: item.Type,
            price: item.price,
            isAvailable: item.isAvailable,
            imageUrl: item.imageUrl,
            dimensions: item.dimensions,
            updatedAt: now,
          },
          // Legacy field dropped from the model.
          $unset: { compatibleWith: '' },
        },
        { strict: false },
      );
      updated += 1;
      console.log(`[seed] aggiornato: ${item.sku}`);
      continue;
    }

    await ComponentModel.create({
      _id: uuidv4(),
      sku: item.sku,
      name: item.name,
      description: item.description,
      category: item.category,
      Type: item.Type,
      price: item.price,
      isAvailable: item.isAvailable,
      imageUrl: item.imageUrl,
      dimensions: item.dimensions,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
    created += 1;
    console.log(`[seed] creato: ${item.sku}`);
  }

  await mongoose.disconnect();
  console.log(`[seed] completato. creati=${created}, aggiornati=${updated}, totali=${items.length}`);
}

async function connectWithRetry(): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= CONNECT_RETRIES; attempt += 1) {
    try {
      await mongoose.connect(MONGO_URI);
      if (attempt > 1) {
        console.log(`[seed] MongoDB disponibile al tentativo ${attempt}/${CONNECT_RETRIES}`);
      }
      return;
    } catch (err) {
      lastError = err;
      const isLast = attempt === CONNECT_RETRIES;
      if (isLast) {
        break;
      }

      console.log(
        `[seed] MongoDB non pronto (tentativo ${attempt}/${CONNECT_RETRIES}), retry in ${CONNECT_RETRY_DELAY_MS}ms...`,
      );
      await new Promise<void>((resolve) => {
        setTimeout(() => resolve(), CONNECT_RETRY_DELAY_MS);
      });
    }
  }

  throw new Error(`[seed] impossibile connettersi a MongoDB dopo ${CONNECT_RETRIES} tentativi: ${String(lastError)}`);
}

seed().catch(async (err: unknown) => {
  console.error('[seed] errore:', err);
  try {
    await mongoose.disconnect();
  } catch {
    // noop
  }
  process.exit(1);
});
