/**
 * Use case for downloading the whole catalog as a single file, in the same
 * format accepted by ReplaceCatalog: an export can be edited and re-imported.
 *
 * Requires ADMIN role (enforced at HTTP layer).
 * Rows are sorted by category, Type, then dimensions, so the file reads
 * like the grouped admin view.
 */
import { ComponentRepository } from '../domain/ports/ComponentRepository';
import { CatalogFileCodec }    from '../domain/ports/CatalogFileCodec';
import { Clock }               from '../domain/ports/Clock';
import { Component }           from '../domain/entities/Component';
import { ComponentCategory }   from '../domain/entities/ComponentCategory';
import { ComponentType }       from '../domain/entities/ComponentType';
import { ExportCatalogInput, ExportCatalogOutput } from './types';

const CONTENT_TYPES = {
  csv:  'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
} as const;

const CATEGORY_ORDER = Object.values(ComponentCategory);
const TYPE_ORDER     = Object.values(ComponentType);

function compareComponents(a: Component, b: Component): number {
  return (
    CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) ||
    TYPE_ORDER.indexOf(a.Type) - TYPE_ORDER.indexOf(b.Type) ||
    a.dimensions.widthMm  - b.dimensions.widthMm ||
    a.dimensions.depthMm  - b.dimensions.depthMm ||
    a.dimensions.heightMm - b.dimensions.heightMm
  );
}

export class ExportCatalog {
  constructor(
    private readonly componentRepo: ComponentRepository,
    private readonly fileCodec:     CatalogFileCodec,
    private readonly clock:         Clock,
  ) {}

  async execute(input: ExportCatalogInput): Promise<ExportCatalogOutput> {
    const components = (await this.componentRepo.findAllUnpaged()).sort(compareComponents);
    const date = this.clock.now().toISOString().slice(0, 10);

    return {
      file:        await this.fileCodec.serialize(components, input.format),
      filename:    `catalogo-${date}.${input.format}`,
      contentType: CONTENT_TYPES[input.format],
    };
  }
}
