/**
 * Use case for adding a new component to the catalog.
 *
 * Requires ADMIN role (enforced at HTTP layer by auth middleware, not here).
 * SKU is derived from category/Type/dimensions (see generateSku), never
 * accepted from the client — this keeps it consistent and tamper-proof.
 * Throws ValidationError (422) when required input is invalid and
 * DuplicateComponentError (409) when the same specs already exist.
 */
import { ComponentRepository }                from '../domain/ports/ComponentRepository';
import { Clock }                              from '../domain/ports/Clock';
import { IdGenerator }                        from '../domain/ports/IdGenerator';
import { ValidationError, DuplicateComponentError } from '../domain/entities/errors';
import { generateSku }                        from '../domain/services/generateSku';
import { CreateComponentInput, ComponentDto } from './types';
import { toDto }                              from './toDto';
import { Component }                          from '../domain/entities/Component';

export class CreateComponent {
  constructor(
    private readonly componentRepo: ComponentRepository,
    private readonly clock:         Clock,
    private readonly idGenerator:   IdGenerator,
  ) {}

  async execute(input: CreateComponentInput): Promise<ComponentDto> {
    // Input validation.
    const errors: { field: string; reason: string }[] = [];
    if (!input.name?.trim()) errors.push({ field: 'name', reason: 'required' });
    if (typeof input.price !== 'number' || input.price < 0)
      errors.push({ field: 'price', reason: 'must be a non-negative integer (cents)' });
    if (errors.length > 0)
      throw new ValidationError('Invalid component data', errors);

    // SKU is derived from category/Type/dimensions, so it identifies the
    // component: one component per spec. This keeps the catalog file (which
    // carries no SKU) unambiguous for export -> import round trips.
    const sku = generateSku(input.category, input.Type, input.dimensions);
    if (await this.componentRepo.findBySku(sku)) throw new DuplicateComponentError(sku);

    const now: Date = this.clock.now();
    const component: Component = {
      id:          this.idGenerator.generate(),
      sku,
      name:        input.name.trim(),
      description: input.description?.trim() ?? '',
      category:    input.category,
      Type:        input.Type,
      price:       Math.floor(input.price),
      isAvailable: input.isAvailable,
      imageUrl:    input.imageUrl?.trim() ?? '',
      dimensions:  input.dimensions,
      version:     1,
      createdAt:   now,
      updatedAt:   now,
    };

    await this.componentRepo.save(component);
    return toDto(component);
  }
}
