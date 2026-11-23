/**
 * MongoDB implementation of ComponentRepository.
 * Uses Mongoose for CRUD operations on `components` collection.
 * toEntity() isolates domain code from Mongo document structure.
 *
 * [DS] update() enforces optimistic concurrency via findOneAndUpdate filter
 * { _id, version: component.version - 1 }. Missing match means conflict.
 *
 * replaceAll() runs inside a transaction when the server is a replica set
 * (Atlas); on a standalone dev server it runs without one — ReplaceCatalog
 * validates everything up front and the operation is idempotent, so a
 * failed run is fixed by simply re-running the import.
 */
import mongoose                from 'mongoose';
import { Component }           from '../../domain/entities/Component';
import { ComponentCategory }   from '../../domain/entities/ComponentCategory';
import { VersionConflictError } from '../../domain/entities/errors';
import { CatalogReplacement, ComponentRepository, FindAllResult } from '../../domain/ports/ComponentRepository';
import { ComponentFilter }     from '../../domain/ports/ComponentFilter';
import { ComponentModel }      from './schemas/componentSchema';

function toDocument(component: Component) {
  return {
    _id:         component.id,
    sku:         component.sku,
    name:        component.name,
    description: component.description,
    category:    component.category,
    Type:        component.Type,
    price:       component.price,
    isAvailable: component.isAvailable,
    imageUrl:    component.imageUrl,
    dimensions:  component.dimensions,
    version:     component.version,
    createdAt:   component.createdAt,
    updatedAt:   component.updatedAt,
  };
}

export class MongoCatalogRepository implements ComponentRepository {
  private supportsTransactions?: Promise<boolean>;

  async save(component: Component): Promise<void> {
    await ComponentModel.create(toDocument(component));
  }

  async findById(id: string): Promise<Component | null> {
    const doc = await ComponentModel.findById(id).lean();
    return doc ? this.toEntity(doc) : null;
  }

  async findBySku(sku: string): Promise<Component | null> {
    const doc = await ComponentModel.findOne({ sku }).lean();
    return doc ? this.toEntity(doc) : null;
  }

  async findAll(filter: ComponentFilter): Promise<FindAllResult> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const query: Record<string, any> = {};

    if (filter.category  !== undefined) query['category']    = filter.category;
    if (filter.available !== undefined) query['isAvailable'] = filter.available;
    if (filter.minPrice  !== undefined) query['price'] = { ...query['price'], $gte: filter.minPrice };
    if (filter.maxPrice  !== undefined) query['price'] = { ...query['price'], $lte: filter.maxPrice };
    if (filter.search)                  query['$text'] = { $search: filter.search };

    const page  = filter.page  ?? 1;
    const limit = filter.limit ?? 20;
    const skip  = (page - 1) * limit;

    const [items, total] = await Promise.all([
      ComponentModel.find(query).skip(skip).limit(limit).lean(),
      ComponentModel.countDocuments(query),
    ]);

    return { items: items.map(doc => this.toEntity(doc)), total };
  }

  async update(component: Component): Promise<void> {
    // [DS] Update only if DB version is the previous one (OCC).
    const result = await ComponentModel.findOneAndUpdate(
      { _id: component.id, version: component.version - 1 },
      {
        $set: {
          name:        component.name,
          description: component.description,
          price:       component.price,
          isAvailable: component.isAvailable,
          imageUrl:    component.imageUrl,
          dimensions:  component.dimensions,
          version:     component.version,
          updatedAt:   component.updatedAt,
        },
        // Legacy field dropped from the model: clean it up on every write.
        $unset: { compatibleWith: '' },
      },
      // strict: false, otherwise Mongoose strips $unset of a path no longer in the schema.
      { strict: false },
    );

    if (!result) {
      // Document not found with expected version -> conflict.
      const current = await ComponentModel.findById(component.id).lean();
      const actualVersion = current?.version ?? -1;
      throw new VersionConflictError(component.id, component.version - 1, actualVersion);
    }
  }

  async delete(id: string): Promise<void> {
    await ComponentModel.findByIdAndDelete(id);
  }

  async findAllUnpaged(): Promise<Component[]> {
    const docs = await ComponentModel.find({}).lean();
    return docs.map(doc => this.toEntity(doc));
  }

  async replaceAll({ upserts, removeIds }: CatalogReplacement): Promise<void> {
    // Deletes first: a removed SKU must free its unique index slot before any upsert.
    const ops: Parameters<typeof ComponentModel.bulkWrite>[0] = [];
    if (removeIds.length > 0) ops.push({ deleteMany: { filter: { _id: { $in: removeIds } } } });
    for (const component of upserts) {
      ops.push({ replaceOne: { filter: { _id: component.id }, replacement: toDocument(component), upsert: true } });
    }
    if (ops.length === 0) return;

    // timestamps: false keeps the domain's createdAt/updatedAt instead of Mongoose's.
    if (await this.hasTransactions()) {
      await mongoose.connection.transaction(async (session) => {
        await ComponentModel.bulkWrite(ops, { session, ordered: true, timestamps: false });
      });
    } else {
      await ComponentModel.bulkWrite(ops, { ordered: true, timestamps: false });
    }
  }

  /** Transactions need a replica set (Atlas yes, standalone dev Mongo no). */
  private hasTransactions(): Promise<boolean> {
    this.supportsTransactions ??= mongoose.connection.db!
      .admin()
      .command({ hello: 1 })
      .then((hello) => typeof hello['setName'] === 'string')
      .catch(() => false);
    return this.supportsTransactions;
  }

  private toEntity(doc: Record<string, unknown>): Component {
    return {
      id:             doc['_id'] as string,
      sku:            doc['sku'] as string,
      name:           doc['name'] as string,
      description:    doc['description'] as string,
      category:       doc['category'] as ComponentCategory,
      Type:           doc['Type'] as Component['Type'],
      price:          doc['price'] as number,
      isAvailable:    doc['isAvailable'] as boolean,
      imageUrl:       doc['imageUrl'] as string,
      dimensions:     doc['dimensions'] as Component['dimensions'],
      version:        doc['version'] as number,
      createdAt:      doc['createdAt'] as Date,
      updatedAt:      doc['updatedAt'] as Date,
    };
  }
}
