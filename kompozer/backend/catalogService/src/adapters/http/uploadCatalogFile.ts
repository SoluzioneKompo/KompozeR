/**
 * Multipart upload middleware for the catalog import endpoint.
 *
 * Accepts exactly one file in the `file` field, kept in memory (catalog
 * files are small), up to MAX_CATALOG_FILE_BYTES. Multer failures are mapped
 * to domain errors so errorMiddleware renders them like any other error:
 * - too large             -> FileTooLargeError (413)
 * - missing / wrong type  -> InvalidFileError  (400)
 *
 * On success the detected format is stored in res.locals.catalogFormat.
 */
import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import { FileTooLargeError, InvalidFileError } from '../../domain/entities/errors';
import { CatalogFileFormat } from '../../domain/ports/CatalogFileCodec';

export const MAX_CATALOG_FILE_BYTES = 2 * 1024 * 1024;

const FORMAT_BY_EXTENSION: Record<string, CatalogFileFormat> = {
  '.csv':  'csv',
  '.xlsx': 'xlsx',
};

export function formatFromFilename(filename: string): CatalogFileFormat | undefined {
  return FORMAT_BY_EXTENSION[path.extname(filename).toLowerCase()];
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: MAX_CATALOG_FILE_BYTES, files: 1 },
}).single('file');

export function uploadCatalogFile(req: Request, res: Response, next: NextFunction): void {
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      next(err.code === 'LIMIT_FILE_SIZE'
        ? new FileTooLargeError(MAX_CATALOG_FILE_BYTES)
        : new InvalidFileError(`Upload rejected: ${err.message}`));
      return;
    }
    if (err) {
      next(err);
      return;
    }
    if (!req.file) {
      next(new InvalidFileError('No file uploaded (expected multipart field "file")'));
      return;
    }
    const format = formatFromFilename(req.file.originalname);
    if (!format) {
      next(new InvalidFileError('Unsupported file type: upload a .csv or .xlsx file'));
      return;
    }
    res.locals['catalogFormat'] = format;
    next();
  });
}
