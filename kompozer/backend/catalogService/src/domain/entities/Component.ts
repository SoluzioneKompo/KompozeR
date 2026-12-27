/**
 * Main domain entity of catalogService.
 * Represents a single physical component in the Kompo system.
 *
 * Price is expressed in euro cents (integer) to avoid floating-point errors.
 * Example: 1990 = EUR 19.90.
 *
 * Compatibility is implied by category: components of the same category fit
 * together, and cadService builds its rules by filtering the catalog by
 * category, then reading Type and dimensions.
 *
 * [DS] version implements optimistic concurrency control.
 */
import { ComponentCategory } from './ComponentCategory';
import { ComponentType }     from './ComponentType';
import { Dimensions }        from './Dimensions';

export interface Component {
  id:          string;
  sku:         string;
  name:        string;
  description: string;
  category:    ComponentCategory;
  Type:        ComponentType;
  price:       number;         // euro cents, integer >= 0
  isAvailable: boolean;        // explicit availability flag (admin-managed)
  imageUrl:    string;
  dimensions:  Dimensions;
  version:     number;         // [DS] optimistic concurrency control, starts at 1
  createdAt:   Date;
  updatedAt:   Date;
}
