/**
 * Express router for endpoints under /catalog.
 * Roles:
 * - GET /catalog, GET /catalog/:id, GET /catalog/health are public.
 * - POST/PUT/DELETE catalog endpoints require ADMIN.
 * - Bulk import (POST /catalog/import) and export (GET /catalog/export)
 *   require ADMIN.
 *
 * ADMIN enforcement relies on X-User-Role injected by gateway after JWT
 * verification. This router never handles raw JWT tokens.
 */
import { Router, Request, Response, NextFunction } from 'express';
import { logger } from '../../infrastructure/logger';
import { ListComponents }  from '../../useCases/ListComponents';
import { GetComponent }    from '../../useCases/GetComponent';
import { CreateComponent } from '../../useCases/CreateComponent';
import { UpdateComponent } from '../../useCases/UpdateComponent';
import { DeleteComponent } from '../../useCases/DeleteComponent';
import { ReplaceCatalog }  from '../../useCases/ReplaceCatalog';
import { ExportCatalog }   from '../../useCases/ExportCatalog';
import { ComponentCategory } from '../../domain/entities/ComponentCategory';
import { ValidationError }   from '../../domain/entities/errors';
import { CatalogFileFormat } from '../../domain/ports/CatalogFileCodec';
import { validateBody } from './validateBody';
import { createComponentSchema, updateComponentSchema } from './catalogSchemas';
import { uploadCatalogFile } from './uploadCatalogFile';

export interface CatalogRouterDeps {
  listComponents:  ListComponents;
  getComponent:    GetComponent;
  createComponent: CreateComponent;
  updateComponent: UpdateComponent;
  deleteComponent: DeleteComponent;
  replaceCatalog:  ReplaceCatalog;
  exportCatalog:   ExportCatalog;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const role = req.headers['x-user-role'];
  if (role !== 'ADMIN') {
    res.status(403).json({
      error: {
        code: 'FORBIDDEN',
        message: 'Admin role required',
        timestamp: new Date().toISOString(),
      },
    });
    return;
  }
  next();
}

function wrap(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);
}

export function buildCatalogRouter(deps: CatalogRouterDeps) {
  const router = Router();

  // pino-http attaches req.log in the real app; fall back to the base logger
  // when the router is mounted without it (e.g. in HTTP tests).
  const logFor = (req: Request) => req.log ?? logger;

  // GET /catalog/health - health check (must be before /:id).
  router.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok' });
  });

  // GET /catalog/export?format=xlsx|csv - whole catalog as one file (ADMIN, before /:id).
  router.get(
    '/export',
    requireAdmin,
    wrap(async (req, res) => {
      const format = req.query['format'] ?? 'xlsx';
      if (format !== 'xlsx' && format !== 'csv') {
        throw new ValidationError('Invalid export request', [{ field: 'format', reason: 'must be xlsx or csv' }]);
      }
      const result = await deps.exportCatalog.execute({ format });
      logFor(req).info({ event: 'catalog.export.completed', format }, 'Catalog exported');
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.send(result.file);
    }),
  );

  // POST /catalog/import?dryRun=true|false - replace the whole catalog from a
  // .csv/.xlsx file (ADMIN). Defaults to a dry run: actually writing requires
  // an explicit dryRun=false, as the operation is destructive.
  router.post(
    '/import',
    requireAdmin,
    uploadCatalogFile,
    wrap(async (req, res) => {
      const dryRun = req.query['dryRun'] !== 'false';
      const summary = await deps.replaceCatalog.execute({
        file:             req.file!.buffer,
        format:           res.locals['catalogFormat'] as CatalogFileFormat,
        dryRun,
        requestingUserId: req.headers['x-user-id'] as string,
      });
      logFor(req).info(
        {
          event:     dryRun ? 'catalog.import.previewed' : 'catalog.import.completed',
          created:   summary.created.length,
          updated:   summary.updated.length,
          removed:   summary.removed.length,
          unchanged: summary.unchanged,
        },
        dryRun ? 'Catalog import previewed' : 'Catalog replaced from file',
      );
      res.json(summary);
    }),
  );

  // GET /catalog - paginated and filtered list.
  router.get(
    '/',
    wrap(async (req, res) => {
      const { category, minPrice, maxPrice, available, search, page, limit } = req.query;
      const result = await deps.listComponents.execute({
        category:  category ? (category as ComponentCategory) : undefined,
        minPrice:  minPrice  ? Number(minPrice)  : undefined,
        maxPrice:  maxPrice  ? Number(maxPrice)  : undefined,
        available: available !== undefined ? available === 'true' : undefined,
        search:    search    ? String(search)    : undefined,
        page:      page      ? Number(page)      : undefined,
        limit:     limit     ? Number(limit)     : undefined,
      });
      res.json(result);
    }),
  );

  // GET /catalog/:id - single component.
  router.get(
    '/:id',
    wrap(async (req, res) => {
      const dto = await deps.getComponent.execute({ id: req.params['id'] });
      res.json(dto);
    }),
  );

  // POST /catalog - create component (ADMIN).
  router.post(
    '/',
    requireAdmin,
    validateBody(createComponentSchema),
    wrap(async (req, res) => {
      const userId = req.headers['x-user-id'] as string;
      const dto = await deps.createComponent.execute({
        ...req.body,
        requestingUserId: userId,
      });
      logFor(req).info(
        { event: 'catalog.item.created', componentId: dto.id, sku: dto.sku },
        'Catalog item created',
      );
      res.status(201).json(dto);
    }),
  );

  // PUT /catalog/:id - update component (ADMIN).
  router.put(
    '/:id',
    requireAdmin,
    validateBody(updateComponentSchema),
    wrap(async (req, res) => {
      const userId = req.headers['x-user-id'] as string;
      const dto = await deps.updateComponent.execute({
        ...req.body,
        id:               req.params['id'],
        requestingUserId: userId,
      });
      logFor(req).info(
        { event: 'catalog.item.updated', componentId: dto.id, sku: dto.sku, version: dto.version },
        'Catalog item updated',
      );
      res.json(dto);
    }),
  );

  // DELETE /catalog/:id - delete component (ADMIN).
  router.delete(
    '/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const componentId = req.params['id'];
      await deps.deleteComponent.execute({ id: componentId });
      logFor(req).info({ event: 'catalog.item.deleted', componentId }, 'Catalog item deleted');
      res.status(204).send();
    }),
  );

  return router;
}
