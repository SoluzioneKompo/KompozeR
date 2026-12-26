/**
 * Use case for bulk-replacing the whole catalog from an uploaded file.
 *
 * Requires ADMIN role (enforced at HTTP layer).
 *
 * After the import the catalog contains exactly the rows of the file:
 * - SKUs are derived from category/Type/dimensions (generateSku), never read
 *   from the file;
 * - a row whose SKU already exists updates that component in place (same id,
 *   version + 1) only when something actually changed;
 * - a new SKU creates a component; a SKU missing from the file is removed.
 *
 * All-or-nothing validation: every row is checked first and ALL problems are
 * reported together (ValidationError, 422) before anything is written.
 * With dryRun the summary is computed but nothing is written or published.
 *
 * [DS] Event publishing (after a successful write):
 * - PRICE_CHANGED / AVAILABILITY_CHANGED for updated components;
 * - AVAILABILITY_CHANGED true -> false for removed components that were
 *   available, so carts and notifications treat them as gone.
 */
import { ComponentRepository }   from '../domain/ports/ComponentRepository';
import { CatalogEventPublisher } from '../domain/ports/CatalogEventPublisher';
import { CatalogFileCodec }      from '../domain/ports/CatalogFileCodec';
import { Clock }                 from '../domain/ports/Clock';
import { IdGenerator }           from '../domain/ports/IdGenerator';
import { Component }             from '../domain/entities/Component';
import { CatalogEvent }          from '../domain/entities/CatalogEvent';
import { ValidationError }       from '../domain/entities/errors';
import { generateSku }           from '../domain/services/generateSku';
import { CatalogRowInput, RowError, isBlankRow, parseCatalogRow } from '../domain/services/catalogRow';
import { ReplaceCatalogInput, CatalogImportSummaryDto } from './types';

function hasChanges(existing: Component, row: CatalogRowInput): boolean {
  return (
    existing.name                 !== row.name ||
    existing.description          !== row.description ||
    existing.price                !== row.price ||
    existing.isAvailable          !== row.isAvailable ||
    existing.imageUrl             !== row.imageUrl ||
    existing.dimensions.widthMm   !== row.dimensions.widthMm ||
    existing.dimensions.heightMm  !== row.dimensions.heightMm ||
    existing.dimensions.depthMm   !== row.dimensions.depthMm
  );
}

export class ReplaceCatalog {
  constructor(
    private readonly componentRepo:    ComponentRepository,
    private readonly eventPublisher:   CatalogEventPublisher,
    private readonly fileCodec:        CatalogFileCodec,
    private readonly clock:            Clock,
    private readonly idGenerator:      IdGenerator,
    private readonly eventIdGenerator: IdGenerator,
  ) {}

  async execute(input: ReplaceCatalogInput): Promise<CatalogImportSummaryDto> {
    const rows = await this.parseAndValidate(input);

    const now      = this.clock.now();
    const existing = await this.componentRepo.findAllUnpaged();
    const bySku    = new Map(existing.map((c) => [c.sku, c]));

    const upserts:  Component[] = [];
    const created:  string[]    = [];
    const updated:  { before: Component; after: Component }[] = [];
    let unchanged = 0;

    for (const [sku, row] of rows) {
      const current = bySku.get(sku);
      if (!current) {
        const component: Component = {
          id:          this.idGenerator.generate(),
          sku,
          name:        row.name,
          description: row.description,
          category:    row.category,
          Type:        row.Type,
          price:       row.price,
          isAvailable: row.isAvailable,
          imageUrl:    row.imageUrl,
          dimensions:  row.dimensions,
          version:     1,
          createdAt:   now,
          updatedAt:   now,
        };
        upserts.push(component);
        created.push(sku);
      } else if (hasChanges(current, row)) {
        const after: Component = {
          ...current,
          name:        row.name,
          description: row.description,
          price:       row.price,
          isAvailable: row.isAvailable,
          imageUrl:    row.imageUrl,
          dimensions:  row.dimensions,
          version:     current.version + 1,
          updatedAt:   now,
        };
        upserts.push(after);
        updated.push({ before: current, after });
      } else {
        unchanged += 1;
      }
    }

    const removed = existing.filter((c) => !rows.has(c.sku));

    const summary: CatalogImportSummaryDto = {
      dryRun:    input.dryRun,
      created,
      updated:   updated.map((u) => u.after.sku),
      removed:   removed.map((c) => c.sku),
      unchanged,
      total:     rows.size,
    };

    if (input.dryRun) return summary;

    await this.componentRepo.replaceAll({ upserts, removeIds: removed.map((c) => c.id) });

    for (const event of this.buildEvents(updated, removed, input.requestingUserId, now)) {
      await this.eventPublisher.publish(event);
    }

    return summary;
  }

  /** Parses the file and validates every row; returns rows keyed by generated SKU. */
  private async parseAndValidate(input: ReplaceCatalogInput): Promise<Map<string, CatalogRowInput>> {
    const rawRows = (await this.fileCodec.parse(input.file, input.format)).filter((r) => !isBlankRow(r));
    if (rawRows.length === 0) {
      throw new ValidationError('Invalid catalog file', [{ field: 'file', reason: 'contains no components' }]);
    }

    const errors: RowError[] = [];
    const rows = new Map<string, CatalogRowInput>();

    for (const raw of rawRows) {
      const result = parseCatalogRow(raw);
      if (!result.ok) {
        errors.push(...result.errors);
        continue;
      }
      const row = result.value;
      const sku = generateSku(row.category, row.Type, row.dimensions);
      const duplicate = rows.get(sku);
      if (duplicate) {
        errors.push({
          field:  `row ${row.rowNumber}`,
          reason: `duplicate of row ${duplicate.rowNumber} (same category, Type and dimensions: ${sku})`,
        });
        continue;
      }
      rows.set(sku, row);
    }

    if (errors.length > 0) throw new ValidationError('Invalid catalog file', errors);
    return rows;
  }

  private buildEvents(
    updated:   { before: Component; after: Component }[],
    removed:   Component[],
    changedBy: string,
    now:       Date,
  ): CatalogEvent[] {
    const events: CatalogEvent[] = [];
    const base = (c: Component) => ({
      eventId:     this.eventIdGenerator.generate(),
      occurredAt:  now,
      componentId: c.id,
      sku:         c.sku,
      changedBy,
    });

    for (const { before, after } of updated) {
      if (after.price !== before.price) {
        events.push({ ...base(after), type: 'PRICE_CHANGED', oldPrice: before.price, newPrice: after.price });
      }
      if (after.isAvailable !== before.isAvailable) {
        events.push({
          ...base(after),
          type:           'AVAILABILITY_CHANGED',
          oldIsAvailable: before.isAvailable,
          newIsAvailable: after.isAvailable,
        });
      }
    }

    for (const component of removed.filter((c) => c.isAvailable)) {
      events.push({ ...base(component), type: 'AVAILABILITY_CHANGED', oldIsAvailable: true, newIsAvailable: false });
    }

    return events;
  }
}
