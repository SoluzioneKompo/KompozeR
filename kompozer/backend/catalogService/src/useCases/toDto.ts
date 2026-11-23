/**
 * Maps a Component domain entity to its public output DTO.
 * Shared by every use case that returns components, so the HTTP contract
 * is defined in exactly one place.
 */
import { Component }    from '../domain/entities/Component';
import { ComponentDto } from './types';

export function toDto(c: Component): ComponentDto {
  return {
    id:          c.id,
    sku:         c.sku,
    name:        c.name,
    description: c.description,
    category:    c.category,
    Type:        c.Type,
    price:       c.price,
    isAvailable: c.isAvailable,
    imageUrl:    c.imageUrl,
    dimensions:  c.dimensions,
    version:     c.version,
    createdAt:   c.createdAt.toISOString(),
    updatedAt:   c.updatedAt.toISOString(),
  };
}
