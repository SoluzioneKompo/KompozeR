/**
 * Use case for catalog browsing and filtering.
 *
 * Public access: no authentication required (also available to GUEST sessions).
 * Delegates filtering to repository and adds pagination behavior.
 */
import { ComponentRepository }                   from '../domain/ports/ComponentRepository';
import { ComponentFilter }                        from '../domain/ports/ComponentFilter';
import { ListComponentsInput, PaginatedComponentsDto } from './types';
import { toDto }                                  from './toDto';

const DEFAULT_PAGE  = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT     = 100;

export class ListComponents {
  constructor(private readonly componentRepo: ComponentRepository) {}

  async execute(input: ListComponentsInput): Promise<PaginatedComponentsDto> {
    const page  = Math.max(1, input.page  ?? DEFAULT_PAGE);
    const limit = Math.min(MAX_LIMIT, Math.max(1, input.limit ?? DEFAULT_LIMIT));

    const filter: ComponentFilter = {
      category:  input.category,
      minPrice:  input.minPrice,
      maxPrice:  input.maxPrice,
      available: input.available,
      search:    input.search,
      page,
      limit,
    };

    const { items, total } = await this.componentRepo.findAll(filter);

    return {
      items:      items.map(toDto),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }
}
